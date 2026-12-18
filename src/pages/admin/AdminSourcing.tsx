/**
 * AdminSourcing.tsx — Abastecimiento bajo pedido
 * Busca un producto (nombre, marca, EAN o escaneo) en tiendas de México vía
 * Google Shopping, clasifica coincidencias exactas, calcula costo y margen,
 * aprende un directorio de tiendas y manda el producto elegido a "mi stock".
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { supabase, uploadProductImage } from '../../lib/supabase';
import { BarcodeScanner } from '../../components/BarcodeScanner';
import {
  buildSpec, computeMargin, evaluateOffers, evaluateAll, bandPrice, DEFAULT_RULES, isBarcode, directProductUrl, shopKey, compactQuery, money, slugify, timeAgo, detectBrand, round2, norm, verifyUrl, domainOf,
  DEFAULT_MARGIN, MATCH_RANK,
  type EvaluatedOffer, type MarginSettings, type MatchLevel, type PriceRules, type SourcingMerchant, type SourcingOffer, type Trust,
} from '../../lib/sourcing';
import { loadAutoConfig } from '../../lib/autoApi';
import { AddByUrlModal } from './AddByUrlModal';
import './AdminSourcing.css';

// ─── Tipos locales ────────────────────────────────────────────
interface CatalogProduct {
  id: string;
  name: string;
  slug: string;
  brand: string | null;
  price: number | null;
  ean: string | null;
  cost_price: number | null;
  fulfillment: string | null;
  in_stock: boolean | null;
}
interface CollectionLite { id: string; name: string }
interface SourceInfo { sponsored: number; shopping: number; sponsoredError: string | null; shoppingError: string | null }
interface SearchMeta { searchId: string; fetchedAt: string; cached: boolean; nextStart: number | null; query: string; sources?: SourceInfo | null }
interface HistoryRow { id: string; query: string; page: number; results: number; duration_ms: number | null; status: string; error: string | null; created_at: string; product_id: string | null }
type Tab = 'buscar' | 'tiendas' | 'historial';
type MatchFilter = 'exactas' | 'probables' | 'todas';
type SortKey = 'margin' | 'cost' | 'trust' | 'relevance';
type Toast = { kind: 'ok' | 'error'; text: string } | null;

const SETTINGS_KEYS: Record<keyof MarginSettings, string> = {
  clipFeePct: 'sourcing_clip_fee_pct',
  clipFeeFixed: 'sourcing_clip_fee_fixed',
  ivaOnFee: 'sourcing_iva_on_fee',
  supplierShipping: 'sourcing_supplier_shipping',
  customerShipping: 'sourcing_customer_shipping',
};

const MATCH_LABEL: Record<MatchLevel, string> = { exacta: 'Exacta', probable: 'Probable', no_confirmada: 'No confirmada' };
const TRUST_LABEL: Record<Trust, string> = { nuevo: 'Nueva', confiable: 'Confiable', descartado: 'Descartada' };

const toNum = (v: string): number | null => {
  const n = Number(String(v).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && v.trim() !== '' ? n : null;
};

// ═══════════════════════════════════════════════════════════════
export function AdminSourcing() {
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>('buscar');

  // Datos base
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [collections, setCollections] = useState<CollectionLite[]>([]);
  const [settings, setSettings] = useState<MarginSettings>(DEFAULT_MARGIN);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Búsqueda
  const [linked, setLinked] = useState<CatalogProduct | null>(null);
  const [catalogText, setCatalogText] = useState('');
  const [changingLink, setChangingLink] = useState(false);
  const [addMode, setAddMode] = useState<'ask' | 'form' | 'no'>('ask');
  const [addName, setAddName] = useState('');
  const [addBrand, setAddBrand] = useState('');
  const [addEan, setAddEan] = useState('');
  const [adding, setAdding] = useState(false);
  const [addPhotos, setAddPhotos] = useState<boolean[]>([true, true]);
  const [savingField, setSavingField] = useState<'price' | 'ean' | null>(null);
  const [query, setQuery] = useState(params.get('q') ?? '');
  // Liga pegada en el buscador: se guarda como página del proveedor (revisión directa) si eliges una oferta de esa tienda
  const [pastedUrl, setPastedUrl] = useState<{ url: string; shop: string } | null>(null);
  // Liga pegada → alta directa desde la página del producto (AddByUrlModal)
  const [urlModal, setUrlModal] = useState<string | null>(null);
  const pageFor = (o: { shop: string; link: string | null } | null): string | null => {
    if (!o) return null;
    if (pastedUrl && shopKey(o.shop) === shopKey(pastedUrl.shop)) return directProductUrl(pastedUrl.url) ?? pastedUrl.url;
    return directProductUrl(o.link);
  };
  const [salePrice, setSalePrice] = useState('');
  const [offers, setOffers] = useState<SourcingOffer[]>([]);
  const [merchants, setMerchants] = useState<Record<string, SourcingMerchant>>({});
  const [meta, setMeta] = useState<SearchMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  // Filtros
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('todas');
  const [brandFilter, setBrandFilter] = useState<string>('');
  const [shopFilter, setShopFilter] = useState<string>('');
  const [hideDiscarded, setHideDiscarded] = useState(true);
  const [onlyTrusted, setOnlyTrusted] = useState(false);
  const [hideSuspicious, setHideSuspicious] = useState(false);
  const [sort, setSort] = useState<SortKey>('cost');
  const [rules, setRules] = useState<PriceRules>(DEFAULT_RULES);
  useEffect(() => { void loadAutoConfig().then((c) => setRules(c.rules)).catch(() => undefined); }, []);

  // UI
  const [scanOpen, setScanOpen] = useState(false);
  const [stockOffer, setStockOffer] = useState<EvaluatedOffer | null>(null);
  const [toast, setToast] = useState<Toast>(null);
  const queryRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((t: Toast) => {
    setToast(t);
    if (t) window.setTimeout(() => setToast(null), 4200);
  }, []);

  // ── Carga inicial ──────────────────────────────────────────
  useEffect(() => {
    void (async () => {
      const [{ data: prods, error: prodErr }, { data: cols }, { data: cfg }] = await Promise.all([
        supabase.from('products').select('id,name,slug,brand,price,ean,cost_price,fulfillment,in_stock').order('name').limit(1000),
        supabase.from('collections').select('id,name').order('name'),
        supabase.from('store_config').select('key,value').in('key', Object.values(SETTINGS_KEYS)),
      ]);
      if (prodErr) setError(`No pude leer tu catálogo: ${prodErr.message}`);
      const list = (prods ?? []) as CatalogProduct[];
      setCatalog(list);
      setCollections((cols ?? []) as CollectionLite[]);
      if (cfg?.length) {
        const map = Object.fromEntries(cfg.map((r) => [r.key, r.value]));
        setSettings({
          clipFeePct: Number(map[SETTINGS_KEYS.clipFeePct] ?? DEFAULT_MARGIN.clipFeePct),
          clipFeeFixed: Number(map[SETTINGS_KEYS.clipFeeFixed] ?? DEFAULT_MARGIN.clipFeeFixed),
          ivaOnFee: String(map[SETTINGS_KEYS.ivaOnFee] ?? 'true') === 'true',
          supplierShipping: Number(map[SETTINGS_KEYS.supplierShipping] ?? 0),
          customerShipping: Number(map[SETTINGS_KEYS.customerShipping] ?? 0),
        });
      }
      const pid = params.get('product');
      if (pid) {
        const p = list.find((x) => x.id === pid);
        if (p) linkProduct(p, !params.get('q'));
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Producto vinculado de Divina ───────────────────────────
  const fullName = (p: CatalogProduct) =>
    p.brand && !p.name.toLowerCase().includes(p.brand.toLowerCase()) ? `${p.brand} ${p.name}` : p.name;
  /** Vincula un producto del catálogo. `setSearch` reemplaza la búsqueda por su nombre. */
  const linkProduct = (p: CatalogProduct, setSearch = false) => {
    setLinked(p);
    setChangingLink(false);
    setCatalogText('');
    // Respeta el precio que ya escribiste; si no hay, usa el del catálogo.
    if (p.price) setSalePrice((prev) => (toNum(prev) ? prev : String(p.price)));
    if (setSearch) setQuery(fullName(p));
  };

  const unlinkProduct = () => {
    setLinked(null);
    setChangingLink(false);
  };

  /** Coincidencias en mi catálogo: por código de barras exacto o por palabras del nombre/marca. */
  const catalogMatches = useMemo(() => {
    const source = (catalogText.trim() || query.trim());
    if (source.length < 2) return [] as CatalogProduct[];
    const code = source.replace(/\s/g, '');
    if (isBarcode(code)) return catalog.filter((p) => p.ean === code).slice(0, 5);
    const tokens = norm(source).split(' ').filter((t) => t.length > 1 && !['ml', 'g', 'gr', 'spf', 'de', 'con', 'para'].includes(t));
    if (!tokens.length) return [];
    return catalog
      .map((p) => {
        const hay = ` ${norm(`${p.brand ?? ''} ${p.name}`)} `;
        const hits = tokens.filter((t) => hay.includes(` ${t} `) || (t.length > 3 && hay.includes(t))).length;
        return { p, score: hits / tokens.length, hits };
      })
      .filter((x) => x.hits >= Math.min(2, tokens.length) && x.score >= 0.4)
      .sort((a, b) => b.score - a.score || a.p.name.length - b.p.name.length)
      .slice(0, 5)
      .map((x) => x.p);
  }, [catalog, catalogText, query]);

  /** Guarda un campo del producto vinculado directo en el catálogo. */
  const saveLinkedField = async (field: 'price' | 'ean') => {
    if (!linked) return;
    const value = field === 'price' ? toNum(salePrice) : query.replace(/\s/g, '');
    if (field === 'price' && (!value || (value as number) <= 0)) { notify({ kind: 'error', text: 'Pon un precio válido.' }); return; }
    setSavingField(field);
    const { data, error: err } = await supabase.from('products').update({ [field]: value }).eq('id', linked.id)
      .select('id,name,slug,brand,price,ean,cost_price,fulfillment,in_stock').single();
    setSavingField(null);
    if (err || !data) { notify({ kind: 'error', text: `No se guardó: ${err?.message ?? 'sin respuesta'}` }); return; }
    const updated = data as CatalogProduct;
    setLinked(updated);
    setCatalog((c) => c.map((x) => (x.id === updated.id ? updated : x)));
    notify({ kind: 'ok', text: field === 'price' ? `Precio de "${updated.name}" actualizado a ${money(updated.price)}.` : `Código de barras guardado en "${updated.name}".` });
  };

  // ── Buscar ─────────────────────────────────────────────────
  const runSearch = useCallback(async (q: string, opts: { start?: number; refresh?: boolean; append?: boolean } = {}) => {
    const clean = q.replace(/\s+/g, ' ').trim();
    if (clean.length < 2) { setError('Escribe al menos 2 caracteres.'); return; }
    setError('');
    if (opts.append) setLoadingMore(true); else setLoading(true);

    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error('Tu sesión venció. Vuelve a entrar al admin.');
      const r = await fetch('/api/sourcing-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ query: clean, start: opts.start ?? 0, refresh: !!opts.refresh, productId: linked?.id ?? null }),
      });
      const data = await r.json().catch(() => ({ ok: false, error: `El servidor respondió ${r.status}` }));
      if (!r.ok || !data.ok) throw new Error(data.error || `Error ${r.status}`);

      setOffers((prev) => (opts.append ? [...prev, ...data.offers] : data.offers));
      setMerchants((prev) => (opts.append ? { ...prev, ...data.merchants } : data.merchants));
      setMeta((prev) => ({ searchId: data.searchId, fetchedAt: data.fetchedAt, cached: data.cached, nextStart: data.nextStart, query: clean, sources: opts.append ? prev?.sources ?? null : data.sources ?? null }));
      if (!opts.append) {
        setAddMode('ask');
        setChangingLink(false);
        setBrandFilter('');
        setShopFilter('');
        setParams((p) => { const n = new URLSearchParams(p); n.set('q', clean); if (linked) n.set('product', linked.id); else n.delete('product'); return n; }, { replace: true });
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [linked, setParams]);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    let q = query.trim();
    // Pegaste un enlace de tienda: se lee ESA página (precio, título, foto), no la búsqueda de Google
    if (/^https?:\/\//i.test(q)) {
      setUrlModal(q);
      return;
    }
    setPastedUrl(null);
    if (isBarcode(q) && !linked) {
      const p = catalog.find((x) => x.ean === q.replace(/\s/g, ''));
      if (p) linkProduct(p);
    }
    void runSearch(q);
  };

  const onScanned = useCallback((code: string) => {
    setScanOpen(false);
    setQuery(code);
    const p = catalog.find((x) => x.ean === code);
    if (p) linkProduct(p);
    void runSearch(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog, runSearch]);

  const closeScanner = useCallback(() => setScanOpen(false), []);

  // ── Evaluación (instantánea al cambiar precio, filtros o ficha) ──
  /** Producto contra el que se comparan las ofertas: lo que buscaste; si fue un código, el nombre del catálogo o de la primera oferta. */
  const specSource = isBarcode(query)
    ? (linked ? fullName(linked) : offers[0]?.title ?? '')
    : query;
  const effectiveSpec = useMemo(() => buildSpec(specSource, linked?.brand ?? null), [specSource, linked]);

  // Precio sugerido (si no escribes uno): costo de la oferta exacta más barata con ganancia a media banda (30–38 % → 34 %);
  // si las otras tiendas lo venden más caro que el tope de la banda, se sugiere un poco abajo del precio de mercado.
  const suggested = useMemo(() => {
    const pre = evaluateAll(offers, effectiveSpec, null, settings, merchants, rules.maxDeliveryDays);
    const base = pre.offers
      .filter((o) => o.match === 'exacta' && o.unit_price_mxn !== null && !o.installment && !o.own)
      .sort((a, b) => ((a.unit_price_mxn as number) + a.shipping) - ((b.unit_price_mxn as number) + b.shipping))[0];
    if (!base || base.unit_price_mxn === null) return null;
    const band = bandPrice({ cost: round2(base.unit_price_mxn + base.shipping), settings, rules, market: pre.marketRef });
    return { price: band.target, lo: band.lo, hi: band.hi, top: band.top, market: pre.marketRef, shops: pre.shops, byMarket: band.top > band.hi, shop: base.shop, cost: round2(base.unit_price_mxn + base.shipping) };
  }, [offers, effectiveSpec, settings, merchants, rules]);
  const typedSale = toNum(salePrice);
  const sale = typedSale ?? suggested?.price ?? null;
  const evaluated = useMemo(
    () => evaluateOffers(offers, effectiveSpec, sale, settings, merchants, rules.maxDeliveryDays),
    [offers, effectiveSpec, sale, settings, merchants, rules.maxDeliveryDays],
  );

  const brands = useMemo(() => {
    const c = new Map<string, number>();
    evaluated.forEach((o) => c.set(o.brand, (c.get(o.brand) ?? 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [evaluated]);

  const shops = useMemo(() => {
    const c = new Map<string, number>();
    evaluated.forEach((o) => c.set(o.shop, (c.get(o.shop) ?? 0) + 1));
    return [...c.entries()].sort((a, b) => b[1] - a[1]);
  }, [evaluated]);

  const visible = useMemo(() => {
    const trustOf = (o: EvaluatedOffer): Trust => (o.merchant_id && merchants[o.merchant_id]?.trust) || 'nuevo';
    const list = evaluated.filter((o) => {
      if (matchFilter === 'exactas' && o.match !== 'exacta') return false;
      if (matchFilter === 'probables' && o.match === 'no_confirmada') return false;
      if (brandFilter && o.brand !== brandFilter) return false;
      if (shopFilter && o.shop !== shopFilter) return false;
      if (hideDiscarded && trustOf(o) === 'descartado') return false;
      if (onlyTrusted && trustOf(o) !== 'confiable') return false;
      if (hideSuspicious && o.priceFlag === 'sospechoso') return false;
      return true;
    });
    const trustRank: Record<Trust, number> = { confiable: 0, nuevo: 1, descartado: 2 };
    return list.sort((a, b) => {
      if (sort === 'relevance') return a.position - b.position;
      if (sort === 'trust') return trustRank[trustOf(a)] - trustRank[trustOf(b)] || MATCH_RANK[a.match] - MATCH_RANK[b.match] || (a.costTotal ?? 9e9) - (b.costTotal ?? 9e9);
      // Primero tu mismo producto (exactas y probables) por precio actual con la oferta aplicada;
      // abajo, atenuados, otros tamaños/productos (se muestran, no se ocultan)
      const other = Number(a.match === 'no_confirmada') - Number(b.match === 'no_confirmada');
      if (sort === 'cost') return other || (a.costTotal ?? 9e9) - (b.costTotal ?? 9e9);
      return other || (b.margin ?? -9e9) - (a.margin ?? -9e9) || (a.costTotal ?? 9e9) - (b.costTotal ?? 9e9);
    });
  }, [evaluated, merchants, matchFilter, brandFilter, shopFilter, hideDiscarded, onlyTrusted, hideSuspicious, sort]);

  const best = useMemo(() => {
    const trusted = (o: EvaluatedOffer) => !(o.merchant_id && merchants[o.merchant_id]?.trust === 'descartado');
    const pool = evaluated.filter((o) => o.match === 'exacta' && o.costTotal !== null && o.priceFlag !== 'sospechoso' && !o.installment && !o.own && trusted(o));
    const byCost = (a: EvaluatedOffer, b: EvaluatedOffer) => (a.costTotal as number) - (b.costTotal as number);
    return pool.filter((o) => o.eligible).sort(byCost)[0] ?? pool.sort(byCost)[0] ?? null;
  }, [evaluated, merchants]);

  // ── Agregar a mi configuración de productos ────────────────
  /** Hasta 2 fotos distintas tomadas de las ofertas que sí coinciden con el producto. */
  const photoChoices = useMemo(() => {
    const seen = new Set<string>();
    return [...evaluated]
      .filter((o) => o.match !== 'no_confirmada' && o.thumbnail)
      .sort((a, b) => MATCH_RANK[a.match] - MATCH_RANK[b.match] || a.position - b.position)
      .filter((o) => (seen.has(o.thumbnail as string) ? false : (seen.add(o.thumbnail as string), true)))
      .slice(0, 2)
      .map((o) => ({ src: o.thumbnail as string, shop: o.shop }));
  }, [evaluated]);

  const openAddForm = () => {
    const firstTitle = best?.title ?? evaluated.find((o) => o.match !== 'no_confirmada')?.title ?? evaluated[0]?.title ?? '';
    const typed = isBarcode(query) ? '' : query.trim();
    setAddName(typed || firstTitle);
    setAddBrand(effectiveSpec.brand ?? detectBrand(firstTitle) ?? '');
    setAddEan(isBarcode(query) ? query.replace(/\s/g, '') : '');
    setAddPhotos([true, true]);
    setAddMode('form');
  };

  const addToCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    const price = sale;
    if (!addName.trim()) { notify({ kind: 'error', text: 'Pon el título del producto.' }); return; }
    if (!price || price <= 0) { notify({ kind: 'error', text: 'Pon el precio de venta.' }); return; }
    if (addEan && !/^\d{8,14}$/.test(addEan)) { notify({ kind: 'error', text: 'El código de barras debe tener de 8 a 14 dígitos.' }); return; }
    setAdding(true);
    try {
      const base = slugify(addName) || `producto-${Date.now()}`;
      const { data: taken } = await supabase.from('products').select('slug').like('slug', `${base}%`);
      const used = new Set((taken ?? []).map((r) => r.slug));
      let slug = base;
      for (let i = 2; used.has(slug); i += 1) slug = `${base}-${i}`;

      // Sube las fotos elegidas a tu almacenamiento y guarda su dirección en el producto
      const stamp = Date.now();
      const paths: string[] = [];
      for (const [i, ph] of photoChoices.entries()) {
        if (!addPhotos[i]) continue;
        try {
          const blob = await (await fetch(ph.src)).blob();
          const ext = (blob.type.split('/')[1] || 'webp').replace('jpeg', 'jpg');
          const path = await uploadProductImage(new File([blob], `foto.${ext}`, { type: blob.type || 'image/webp' }), `${slug}-${i + 1}-${stamp}`);
          if (path) paths.push(path);
        } catch { /* si una foto falla, el producto se agrega igual */ }
      }

      const { data, error: err } = await supabase.from('products').insert({
        name: addName.trim(),
        slug,
        brand: addBrand.trim() || null,
        price,
        cost_price: best?.costTotal ?? null,
        ean: addEan || null,
        fulfillment: 'bajo_pedido',
        in_stock: true,
        tags: ['bajo-pedido'],
        image_url: paths[0] ?? null,
        images: paths,
        image_status: paths.length ? 'done' : 'pending',
      }).select('id,name,slug,brand,price,ean,cost_price,fulfillment,in_stock').single();
      if (err || !data) throw err ?? new Error('Sin respuesta');
      const product = data as CatalogProduct;

      if (best && best.unit_price_mxn !== null) {
        // La revisión automática repite esta misma búsqueda y sigue esta misma oferta
        await supabase.from('products').update({ search_query: (meta?.query && !isBarcode(meta.query) ? meta.query : compactQuery(best.title)) })
          .eq('id', product.id).then(() => undefined, () => undefined);
        const m = computeMargin(price, best.unit_price_mxn, settings, best.shipping);
        const { data: srcRow } = await supabase.from('product_sources').insert({
          product_id: product.id, merchant_id: best.merchant_id, offer_id: best.id, shop: best.shop, offer_title: best.title,
          link: best.link, unit_cost_mxn: best.unit_price_mxn, shipping_mxn: best.shipping, sale_price_mxn: price,
          margin_mxn: m.margin ?? 0, match_level: best.match, is_primary: true,
        }).select('id').single();
        const bestPage = pageFor(best);
        if (srcRow?.id && bestPage) await supabase.from('product_sources').update({ page_url: bestPage }).eq('id', srcRow.id).then(() => undefined, () => undefined);
      }
      setCatalog((c) => [...c, product]);
      linkProduct(product);
      setAddMode('ask');
      notify({ kind: 'ok', text: `"${product.name}" agregado a tus productos${paths.length ? ` con ${paths.length} foto${paths.length > 1 ? 's' : ''}` : ' (sin foto)'}.` });
    } catch (e2) {
      notify({ kind: 'error', text: `No se pudo agregar: ${(e2 as { message?: string })?.message ?? 'error'}` });
    } finally {
      setAdding(false);
    }
  };

  const marginNote = best && sale
    ? (
      <span className={`src-cat__margin ${best.margin !== null && best.margin < 0 ? 'is-neg' : 'is-pos'}`}>
        Tu margen: <b>{money(best.margin)}</b>{best.marginPct !== null ? ` (${best.marginPct}%)` : ''} comprando en {best.shop} a {money(best.costTotal)}
      </span>
    )
    : <span className="src-step__hint">{sale ? 'Aún no hay oferta exacta para calcular tu margen; revisa las probables.' : 'Escribe tu precio y verás cuánto ganas en cada oferta.'}</span>;
  const midPct = round2((rules.minMarginPct + rules.maxMarginPct) / 2);
  const suggestNote = !typedSale && suggested
    ? (suggested.byMarket
      ? <span className="src-step__hint">Precio sugerido <b>{money(suggested.price)}</b>: las otras tiendas lo venden en ~{money(suggested.market)} ({suggested.shops} tiendas), así que conviene quedarte un poco abajo del mercado aunque ganes más de {rules.maxMarginPct}%. Costo en {suggested.shop}: {money(suggested.cost)}. Escribe otro si quieres.</span>
      : <span className="src-step__hint">Precio sugerido <b>{money(suggested.price)}</b> = {midPct}% de ganancia comprando en {suggested.shop} a {money(suggested.cost)}. Para ganar {rules.minMarginPct}–{rules.maxMarginPct}% véndelo entre {money(suggested.lo)} y {money(suggested.hi)}. Escribe otro si quieres.</span>)
    : null;

  const counts = useMemo(() => {
    const c: Record<MatchLevel, number> = { exacta: 0, probable: 0, no_confirmada: 0 };
    evaluated.forEach((o) => { c[o.match] += 1; });
    return c;
  }, [evaluated]);

  // ── Confianza de tiendas ───────────────────────────────────
  const setTrust = async (merchantId: string | null, trust: Trust) => {
    if (!merchantId) return;
    const prev = merchants[merchantId];
    setMerchants((m) => ({ ...m, [merchantId]: { ...m[merchantId], trust } }));
    const { error: err } = await supabase.from('sourcing_merchants').update({ trust }).eq('id', merchantId);
    if (err) {
      setMerchants((m) => ({ ...m, [merchantId]: prev }));
      notify({ kind: 'error', text: `No se guardó la tienda: ${err.message}` });
    }
  };

  // ── Abrir búsqueda del historial (sin gastar consultas) ────
  const openHistory = async (row: HistoryRow) => {
    setTab('buscar');
    setLoading(true);
    setError('');
    const { data: list, error: err } = await supabase
      .from('sourcing_offers').select('*').eq('search_id', row.id).order('position');
    if (err) { setError(err.message); setLoading(false); return; }
    const ids = [...new Set((list ?? []).map((o) => o.merchant_id).filter(Boolean))] as string[];
    const { data: ms } = ids.length
      ? await supabase.from('sourcing_merchants').select('*').in('id', ids)
      : { data: [] as SourcingMerchant[] };
    setOffers((list ?? []) as SourcingOffer[]);
    setMerchants(Object.fromEntries((ms ?? []).map((m) => [m.id, m])));
    setMeta({ searchId: row.id, fetchedAt: row.created_at, cached: true, nextStart: null, query: row.query });
    setQuery(row.query);
    const p = row.product_id ? catalog.find((x) => x.id === row.product_id) : null;
    if (p) linkProduct(p);
    setLoading(false);
  };

  // ── Render ─────────────────────────────────────────────────
  return (
    <div className="src">
      <header className="src-head">
        <div>
          <h1 className="admin-page-title">Abastecimiento</h1>
          <p className="admin-page-subtitle">Encuentra dónde comprar cada producto en México, compara costo y margen, y súbelo a tu stock.</p>
        </div>
        <button type="button" className="src-btn src-btn--ghost" onClick={() => setSettingsOpen(true)} aria-haspopup="dialog">
          ⚙ Márgenes
        </button>
      </header>

      <nav className="src-tabs" role="tablist" aria-label="Secciones de abastecimiento">
        {(['buscar', 'tiendas', 'historial'] as Tab[]).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`src-tab ${tab === t ? 'is-active' : ''}`} onClick={() => setTab(t)}>
            {t === 'buscar' ? '🔎 Buscar' : t === 'tiendas' ? '🏪 Tiendas' : '🕘 Historial'}
          </button>
        ))}
      </nav>

      {tab === 'buscar' && (
        <>
          {/* ── Barra de búsqueda ─────────────────────────── */}
          <form className="src-card src-search" onSubmit={onSubmit}>
            <label className="src-step__label" htmlFor="src-q">Buscar producto, marca o código de barras</label>
            <div className="src-input-group">
              <input
                id="src-q"
                ref={queryRef}
                className="src-input src-input--lg"
                placeholder="Nombre, código de barras o pega el enlace de Amazon / Mercado Libre"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoComplete="off"
                enterKeyHint="search"
              />
              <button type="button" className="src-btn src-btn--ghost" onClick={() => setScanOpen(true)} aria-label="Escanear código de barras con la cámara">
                ▥ Escanear
              </button>
              <button type="submit" className="src-btn src-btn--lime" disabled={loading || query.trim().length < 2}>
                {loading ? <><span className="src-spinner src-spinner--dark" /> Buscando</> : 'Buscar ofertas'}
              </button>
            </div>
            <span className="src-step__hint">Entre más completo el nombre (línea, tamaño, SPF, variante), más exactas las ofertas. Reviso también si ya lo tienes en tu catálogo.</span>
            <SpecChips spec={effectiveSpec} />
          </form>

          {error && <div className="src-alert src-alert--error" role="alert">{error}</div>}

          {/* ── Resumen ───────────────────────────────────── */}
          {meta && !loading && (
            <section className="src-summary" aria-live="polite">
              <div className="src-stat">
                <span className="src-stat__k">Ofertas</span>
                <span className="src-stat__v">{evaluated.length}</span>
                <span className="src-stat__s">{shops.length} tiendas</span>
              </div>
              <div className="src-stat">
                <span className="src-stat__k">Coincidencia</span>
                <span className="src-stat__v">{counts.exacta}<small> exactas</small></span>
                <span className="src-stat__s">{counts.probable} probables · {counts.no_confirmada} otras</span>
              </div>
              <div className={`src-stat ${best ? 'src-stat--hl' : ''}`}>
                <span className="src-stat__k">{best && !best.eligible ? 'Mejor exacta (no elegible)' : 'Mejor proveedor'}</span>
                <span className="src-stat__v">{best ? money(best.costTotal) : '—'}</span>
                <span className="src-stat__s">{best ? (best.eligible ? best.shop : `${best.shop} · ${best.eligibility}`) : 'Sin coincidencia exacta'}</span>
              </div>
              <div className={`src-stat ${best?.margin !== null && best?.margin !== undefined ? (best.margin >= 0 ? 'src-stat--ok' : 'src-stat--bad') : ''}`}>
                <span className="src-stat__k">Tu margen</span>
                <span className="src-stat__v">{best && best.margin !== null ? money(best.margin) : '—'}</span>
                <span className="src-stat__s">{best && best.marginPct !== null ? `${best.marginPct}% de la venta` : sale ? '' : 'Pon tu precio abajo'}</span>
              </div>
              <div className="src-summary__meta">
                {meta.cached ? 'Guardado ' : 'Consultado '}{timeAgo(meta.fetchedAt)}
                {meta.sources && (
                  <span className={meta.sources.sponsoredError ? 'src-warn-text' : ''} title={meta.sources.sponsoredError || meta.sources.shoppingError || undefined}>
                    {' · '}Google: {meta.sources.sponsoredError ? 'patrocinados no disponibles' : `${meta.sources.sponsored} patrocinados`} + {meta.sources.shoppingError ? 'Shopping no disponible' : `${meta.sources.shopping} de Shopping`}
                  </span>
                )}
                <button type="button" className="src-link-btn" onClick={() => void runSearch(meta.query, { refresh: true })} disabled={loading}>
                  Actualizar precios
                </button>
              </div>
            </section>
          )}

          {/* ── Mi catálogo: ¿ya lo tengo? / ¿lo agrego? ───── */}
          {meta && !loading && offers.length > 0 && (
            <section className="src-cat" aria-label="Mi configuración de productos">
              {linked && !changingLink ? (
                <>
                  <header className="src-cat__head">
                    <span className="src-linked__check" aria-hidden="true">✓</span>
                    <div>
                      <strong>Ya lo tienes en tu catálogo</strong>
                      <span>
                        {linked.name}{linked.brand ? ` · ${linked.brand}` : ''} · Precio actual {money(linked.price)}
                        {linked.cost_price ? ` · Costo ${money(linked.cost_price)}` : ''}
                        {linked.ean ? ` · EAN ${linked.ean}` : ' · Sin código de barras'}
                      </span>
                    </div>
                  </header>
                  <div className="src-cat__actions">
                    <div className="src-field">
                      <label htmlFor="cat-price">Precio de venta</label>
                      <div className="src-money"><span>$</span><input id="cat-price" className="src-input" inputMode="decimal" value={salePrice} onChange={(e) => setSalePrice(e.target.value)} /></div>
                    </div>
                    <button type="button" className="src-btn src-btn--lime" disabled={savingField === 'price' || !sale || sale === Number(linked.price)} onClick={() => void saveLinkedField('price')}>
                      {savingField === 'price' ? 'Guardando…' : sale && sale !== Number(linked.price) ? 'Guardar precio en catálogo' : 'Precio sin cambios'}
                    </button>
                    {isBarcode(query) && linked.ean !== query.replace(/\s/g, '') && (
                      <button type="button" className="src-btn src-btn--ghost" disabled={savingField === 'ean'} onClick={() => void saveLinkedField('ean')}>
                        {savingField === 'ean' ? 'Guardando…' : 'Guardar este código de barras'}
                      </button>
                    )}
                    <button type="button" className="src-btn src-btn--ghost" onClick={() => { unlinkProduct(); setChangingLink(true); }}>No es este</button>
                  </div>
                  {marginNote}
                  <p className="src-step__hint">Para guardar también el proveedor y el costo, usa <b>+ Mi stock</b> en la oferta que elijas.</p>
                </>
              ) : catalogMatches.length > 0 && addMode !== 'form' ? (
                <>
                  <header className="src-cat__head">
                    <span className="src-cat__q" aria-hidden="true">?</span>
                    <div>
                      <strong>Encontré {catalogMatches.length === 1 ? 'un producto parecido' : `${catalogMatches.length} productos parecidos`} en tu catálogo</strong>
                      <span>¿Es alguno de estos? Así actualizo su precio en lugar de duplicarlo.</span>
                    </div>
                  </header>
                  <ul className="src-matches">
                    {catalogMatches.map((p) => (
                      <li key={p.id}>
                        <div className="src-matches__txt">
                          <strong>{p.name}</strong>
                          <span>{p.brand ? `${p.brand} · ` : ''}{money(p.price)}{p.ean ? ` · EAN ${p.ean}` : ''}</span>
                        </div>
                        <button type="button" className="src-btn src-btn--sm src-btn--lime" onClick={() => linkProduct(p)}>Es este</button>
                      </li>
                    ))}
                  </ul>
                  <div className="src-cat__actions">
                    <button type="button" className="src-btn src-btn--ghost" onClick={openAddForm}>Ninguno, agregar como nuevo</button>
                  </div>
                </>
              ) : addMode === 'form' ? (
                <form onSubmit={addToCatalog} className="src-cat__form">
                  <header className="src-cat__head">
                    <span className="src-cat__q" aria-hidden="true">+</span>
                    <div>
                      <strong>Agregar a tu configuración de productos</strong>
                      <span>{best ? `Proveedor: ${best.shop} · costo ${money(best.costTotal)} (mejor oferta exacta)` : 'Sin oferta exacta todavía: se agrega sin proveedor; elígelo después con + Mi stock.'}</span>
                    </div>
                  </header>
                  <div className="src-grid src-grid--4">
                    <div className="src-field src-field--span2">
                      <label htmlFor="add-name">Título</label>
                      <input id="add-name" className="src-input" value={addName} onChange={(e) => setAddName(e.target.value)} required />
                    </div>
                    <div className="src-field">
                      <label htmlFor="add-price">Precio de venta</label>
                      <div className="src-money"><span>$</span><input id="add-price" className="src-input" inputMode="decimal" placeholder={suggested ? String(suggested.price) : '0.00'} value={salePrice} onChange={(e) => setSalePrice(e.target.value)} /></div>
                    </div>
                    <div className="src-field">
                      <label htmlFor="add-brand">Marca</label>
                      <input id="add-brand" className="src-input" value={addBrand} onChange={(e) => setAddBrand(e.target.value)} />
                    </div>
                    <div className="src-field">
                      <label htmlFor="add-ean">Código de barras</label>
                      <input id="add-ean" className="src-input" inputMode="numeric" placeholder="Opcional" value={addEan} onChange={(e) => setAddEan(e.target.value.replace(/\D/g, ''))} />
                      {!addEan && <span className="src-field__note">Código no encontrado. Puedes agregarlo después.</span>}
                    </div>
                  </div>
                  {photoChoices.length > 0 ? (
                    <div className="src-photos">
                      <span className="src-photos__k">Fotos para tu catálogo</span>
                      {photoChoices.map((ph, i) => (
                        <label key={ph.src.slice(-40)} className={`src-photo ${addPhotos[i] ? 'is-on' : ''}`}>
                          <img src={ph.src} alt={`Foto ${i + 1}, de ${ph.shop}`} width={64} height={64} />
                          <span className="src-check"><input type="checkbox" checked={!!addPhotos[i]} onChange={(e) => setAddPhotos((v) => v.map((x, j) => (j === i ? e.target.checked : x)))} /> Usar</span>
                        </label>
                      ))}
                      <span className="src-field__note">Son miniaturas de las ofertas (aprox. 300 px): sirven para listar el producto ya; para la ficha grande sube después una foto en alta desde Imágenes de productos.</span>
                    </div>
                  ) : (
                    <span className="src-field__note">Estas ofertas no traen foto. Súbela después desde Imágenes de productos.</span>
                  )}
                  <div className="src-cat__actions">
                    <button type="submit" className="src-btn src-btn--lime" disabled={adding}>
                      {adding ? <><span className="src-spinner src-spinner--dark" /> Agregando</> : 'Agregar a mis productos'}
                    </button>
                    <button type="button" className="src-btn src-btn--ghost" disabled={adding} onClick={() => setAddMode('ask')}>Cancelar</button>
                    {marginNote}
                  </div>
                </form>
              ) : addMode === 'no' ? (
                <div className="src-cat__row">
                  <span className="src-step__hint">No se agregó a tus productos.</span>
                  <button type="button" className="src-link-btn src-link-btn--flat" onClick={() => setAddMode('ask')}>Cambiar de opinión</button>
                </div>
              ) : (
                <div className="src-cat__row">
                  <header className="src-cat__head">
                    <span className="src-cat__q" aria-hidden="true">?</span>
                    <div>
                      <strong>¿Deseas agregar este producto a tu configuración de productos?</strong>
                      <span>Revisé tu catálogo y no lo tienes.</span>
                    </div>
                  </header>
                  <div className="src-cat__actions">
                    <button type="button" className="src-btn src-btn--lime" onClick={openAddForm}>Sí, agregar</button>
                    <button type="button" className="src-btn src-btn--ghost" onClick={() => setAddMode('no')}>No</button>
                  </div>
                </div>
              )}
              {!(linked && !changingLink) && addMode !== 'form' && (
                <div className="src-cat__actions src-cat__price">
                  <div className="src-field">
                    <label htmlFor="cat-sale">Mi precio de venta</label>
                    <div className="src-money"><span>$</span><input id="cat-sale" className="src-input" inputMode="decimal" placeholder={suggested ? String(suggested.price) : '0.00'} value={salePrice} onChange={(e) => setSalePrice(e.target.value)} /></div>
                  </div>
                  {marginNote}
                  {suggestNote}
                </div>
              )}
            </section>
          )}

          {/* ── Filtros ───────────────────────────────────── */}
          {offers.length > 0 && !loading && (
            <section className="src-filters" aria-label="Filtros">
              <div className="src-seg" role="radiogroup" aria-label="Coincidencia">
                {([['exactas', `Exactas ${counts.exacta}`], ['probables', `+ Probables ${counts.exacta + counts.probable}`], ['todas', `Todas ${evaluated.length}`]] as [MatchFilter, string][]).map(([k, l]) => (
                  <button key={k} type="button" role="radio" aria-checked={matchFilter === k} className={matchFilter === k ? 'is-on' : ''} onClick={() => setMatchFilter(k)}>{l}</button>
                ))}
              </div>

              <select className="src-select" value={brandFilter} onChange={(e) => setBrandFilter(e.target.value)} aria-label="Marca">
                <option value="">Todas las marcas</option>
                {brands.map(([b, n]) => <option key={b} value={b}>{b} ({n})</option>)}
              </select>

              <select className="src-select" value={shopFilter} onChange={(e) => setShopFilter(e.target.value)} aria-label="Tienda">
                <option value="">Todas las tiendas</option>
                {shops.map(([s, n]) => <option key={s} value={s}>{s} ({n})</option>)}
              </select>

              <select className="src-select" value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Ordenar">
                <option value="cost">Menor precio</option>
                <option value="margin">Mayor ganancia</option>
                <option value="trust">Tiendas confiables primero</option>
                <option value="relevance">Orden de Google</option>
              </select>

              <label className="src-check"><input type="checkbox" checked={hideDiscarded} onChange={(e) => setHideDiscarded(e.target.checked)} /> Ocultar descartadas</label>
              <label className="src-check"><input type="checkbox" checked={onlyTrusted} onChange={(e) => setOnlyTrusted(e.target.checked)} /> Solo confiables</label>
              <label className="src-check"><input type="checkbox" checked={hideSuspicious} onChange={(e) => setHideSuspicious(e.target.checked)} /> Ocultar precios sospechosos</label>
            </section>
          )}

          {/* ── Resultados ────────────────────────────────── */}
          {loading && <ResultsSkeleton />}

          {!loading && meta && visible.length === 0 && (
            <div className="src-empty">
              <strong>{offers.length ? 'Ningún resultado con estos filtros.' : 'No se encontró una fuente verificable para este producto.'}</strong>
              <span>{offers.length ? 'Prueba con "Todas" o quita filtros.' : 'Prueba con el nombre completo o sin el tamaño.'}</span>
            </div>
          )}

          {!loading && !meta && (
            <div className="src-empty">
              <strong>Busca un producto para ver dónde conseguirlo.</strong>
              <span>Escribe nombre o marca, pega el código de barras o escanéalo con la cámara.</span>
            </div>
          )}

          {!loading && visible.length > 0 && (
            <div className="src-table" role="table" aria-label="Ofertas encontradas">
              <div className="src-row src-row--head" role="row">
                <span role="columnheader">Producto</span>
                <span role="columnheader">Tienda</span>
                <span role="columnheader" className="num">Precio</span>
                <span role="columnheader" className="num">Costo</span>
                <span role="columnheader" className="num">Ganancia</span>
                <span role="columnheader">Acciones</span>
              </div>
              {visible.map((o) => (
                <React.Fragment key={o.id}>
                  <OfferRow
                    o={o}
                    merchant={o.merchant_id ? merchants[o.merchant_id] : undefined}
                    onTrust={setTrust}
                    onStock={() => setStockOffer(o)}
                    rules={rules}
                  />
                </React.Fragment>
              ))}
            </div>
          )}

          {!loading && meta?.nextStart !== null && meta?.nextStart !== undefined && visible.length > 0 && (
            <div className="src-more">
              <button type="button" className="src-btn src-btn--ghost" disabled={loadingMore} onClick={() => void runSearch(meta.query, { start: meta.nextStart as number, append: true })}>
                {loadingMore ? <><span className="src-spinner" /> Cargando</> : 'Ver más tiendas'}
              </button>
            </div>
          )}
        </>
      )}

      {tab === 'tiendas' && <MerchantsTab notify={notify} />}
      {tab === 'historial' && <HistoryTab onOpen={openHistory} onRepeat={(q) => { setTab('buscar'); setQuery(q); void runSearch(q, { refresh: true }); }} />}

      {scanOpen && <BarcodeScanner onDetected={onScanned} onClose={closeScanner} />}

      {settingsOpen && (
        <SettingsModal
          value={settings}
          onClose={() => setSettingsOpen(false)}
          onSaved={(s) => { setSettings(s); setSettingsOpen(false); notify({ kind: 'ok', text: 'Márgenes guardados.' }); }}
        />
      )}

      {stockOffer && (
        <StockModal
          offer={stockOffer}
          linked={linked}
          spec={query}
          searchQuery={meta?.query ?? query}
          pageUrl={pageFor(stockOffer)}
          salePrice={typedSale}
          market={suggested?.market ?? null}
          rules={rules}
          barcode={isBarcode(query) ? query.replace(/\s/g, '') : linked?.ean ?? ''}
          collections={collections}
          settings={settings}
          onClose={() => setStockOffer(null)}
          onSaved={(product, created) => {
            setStockOffer(null);
            setCatalog((c) => (created ? [...c, product] : c.map((x) => (x.id === product.id ? product : x))));
            setLinked(product);
            notify({ kind: 'ok', text: created ? `"${product.name}" agregado a tu stock bajo pedido.` : `"${product.name}" actualizado con el nuevo proveedor.` });
          }}
        />
      )}

      {urlModal !== null && (
        <AddByUrlModal
          initialUrl={urlModal}
          notify={notify}
          onClose={() => setUrlModal(null)}
          onAdded={() => { setUrlModal(null); setQuery(''); }}
        />
      )}
      {toast && (
        <div className={`src-toast src-toast--${toast.kind}`} role="status">
          {toast.text}
          {toast.kind === 'ok' && <Link to="/admin/productos" className="src-toast__link">Ver catálogo</Link>}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════
// Subcomponentes
// ═══════════════════════════════════════════════════════════════

function SpecChips({ spec }: { spec: ReturnType<typeof buildSpec> }) {
  const chips: string[] = [];
  if (spec.brand) chips.push(spec.brand);
  chips.push(...spec.core);
  if (spec.sizeValue) chips.push(`${spec.sizeValue} ${spec.sizeUnit}`);
  if (spec.spf) chips.push(`SPF ${spec.spf}`);
  chips.push(...spec.forms, ...spec.strong, ...spec.soft);
  if (!chips.length) return null;
  return (
    <div className="src-spec" aria-label="Así entiendo tu producto">
      <span className="src-spec__k">Comparo contra:</span>
      {chips.map((c, i) => <span key={`${c}-${i}`} className="src-chip">{c}</span>)}
    </div>
  );
}

function OfferRow({ o, merchant, onTrust, onStock, rules }: {
  rules: PriceRules;
  o: EvaluatedOffer;
  merchant?: SourcingMerchant;
  onTrust: (id: string | null, t: Trust) => void;
  onStock: () => void;
}) {
  const trust: Trust = merchant?.trust ?? 'nuevo';
  const canStock = o.unit_price_mxn !== null;
  return (
    <div className={`src-row src-row--${o.match} ${trust === 'descartado' ? 'is-discarded' : ''}`} role="row">
      <div className="src-cell src-prod" role="cell">
        {o.thumbnail && <img src={o.thumbnail} alt="" loading="lazy" width={44} height={44} />}
        <div className="src-prod__txt">
          <span className="src-prod__title" title={o.title}>{o.title}</span>
          <span className="src-prod__meta">
            <span className={`src-badge src-badge--${o.match}`}>{MATCH_LABEL[o.match]}</span>
            {o.priceFlag === 'sospechoso' && <span className="src-badge src-badge--warn">Precio sospechoso</span>}
            {o.priceFlag === 'caro' && <span className="src-badge src-badge--muted">Muy caro</span>}
            {o.installment && <span className="src-badge src-badge--warn">Mensualidad</span>}
            <span className={`src-badge ${o.eligible ? 'src-badge--exacta' : 'src-badge--muted'}`} title={o.eligibility}>{o.eligible ? 'Proveedor válido' : o.eligibility}</span>
            <span className="src-reasons">{o.reasons.join(' · ')}</span>
          </span>
        </div>
      </div>

      <div className="src-cell src-shop" role="cell">
        <span className={`src-dot src-dot--${trust}`} aria-hidden="true" />
        <span className="src-shop__name">{o.shop}</span>
        {o.seller && <span className="src-shop__trust">Vendedor: {o.seller}</span>}
        <span className="src-shop__trust">{TRUST_LABEL[trust]}{o.rating ? ` · ★ ${o.rating}` : ''}</span>
        {o.shippingDays && <span className="src-shop__ship">Llega en {o.shippingDays}</span>}
      </div>

      <div className="src-cell num" role="cell">
        <span className="src-price">{money(o.price_mxn)}</span>
        {o.discountPct ? (
          <span className="src-sub" title={`Precio de oferta (antes ${money(o.old_price_mxn)}). Puede terminar: se vuelve a revisar cada ${rules.checkHours} h y tu precio se ajusta solo.`}>
            <b className="src-badge src-badge--warn">−{o.discountPct}%</b> <s className="src-old">{money(o.old_price_mxn)}</s>
          </span>
        ) : null}
        {o.pack_qty > 1 && <span className="src-sub">{money(o.unit_price_mxn)} c/u · {o.pack_qty} pzs</span>}
      </div>

      <div className="src-cell num" role="cell">
        <span className="src-price">{money(o.costTotal)}</span>
        {o.shippingKnown && <span className="src-sub">{o.shipping > 0 ? `incluye envío ${money(o.shipping)}` : 'envío gratis'}</span>}
      </div>

      <div className="src-cell num" role="cell">
        <span className={`src-margin ${o.margin === null ? '' : o.margin >= 0 ? 'is-pos' : 'is-neg'}`}>{money(o.margin)}</span>
        {o.marginPct !== null && <span className="src-sub">{o.marginPct}%</span>}
      </div>

      <div className="src-cell src-actions" role="cell">
        {o.link && <a className="src-btn src-btn--sm src-btn--ghost" href={o.link} target="_blank" rel="noopener noreferrer" title="Ver esta oferta en Google Shopping">Oferta ↗</a>}
        {verifyUrl(merchant?.website, o.title)
          ? <a className="src-btn src-btn--sm src-btn--ghost" href={verifyUrl(merchant?.website, o.title) as string} target="_blank" rel="noopener noreferrer" title={`Buscar este producto dentro de ${domainOf(merchant?.website)}`}>Verificar ↗</a>
          : <span className="src-btn src-btn--sm src-btn--ghost is-disabled" aria-disabled="true" title="Agrega el sitio de esta tienda en la pestaña Tiendas">Sin sitio</span>}
        <button type="button" className={`src-icon-btn ${trust === 'confiable' ? 'is-on' : ''}`} disabled={!o.merchant_id}
          onClick={() => onTrust(o.merchant_id, trust === 'confiable' ? 'nuevo' : 'confiable')}
          aria-pressed={trust === 'confiable'} title={trust === 'confiable' ? 'Quitar de confiables' : 'Marcar tienda como confiable'}>★</button>
        <button type="button" className={`src-icon-btn src-icon-btn--bad ${trust === 'descartado' ? 'is-on' : ''}`} disabled={!o.merchant_id}
          onClick={() => onTrust(o.merchant_id, trust === 'descartado' ? 'nuevo' : 'descartado')}
          aria-pressed={trust === 'descartado'} title={trust === 'descartado' ? 'Volver a mostrar tienda' : 'Descartar tienda'}>⊘</button>
        <button type="button" className="src-btn src-btn--sm src-btn--lime" disabled={!canStock} onClick={onStock}
          title={canStock ? 'Usar esta oferta: se vigila su precio y el tuyo se ajusta solo' : 'Esta oferta no trae precio'}>
          + Mi stock
        </button>
      </div>
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="src-table" aria-busy="true" aria-label="Buscando en tiendas">
      {Array.from({ length: 6 }).map((_, i) => <div key={i} className="src-row src-skel" />)}
    </div>
  );
}

// ─── Modal: subir a mi stock ─────────────────────────────────
function StockModal({ offer, linked, spec, searchQuery, pageUrl, salePrice, market, rules, barcode, collections, settings, onClose, onSaved }: {
  offer: EvaluatedOffer;
  pageUrl: string | null;
  linked: CatalogProduct | null;
  spec: string;
  searchQuery: string;
  salePrice: number | null;
  /** Precio típico del mercado (mediana de ≥ 2 tiendas con el mismo producto), si lo hay. */
  market: number | null;
  rules: PriceRules;
  barcode: string;
  collections: CollectionLite[];
  settings: MarginSettings;
  onClose: () => void;
  onSaved: (p: CatalogProduct, created: boolean) => void;
}) {
  const [mode, setMode] = useState<'update' | 'create'>(linked ? 'update' : 'create');
  const [name, setName] = useState(linked?.name ?? (spec && !isBarcode(spec) ? spec : offer.title));
  const [brand, setBrand] = useState(linked?.brand ?? detectBrand(offer.title) ?? '');
  const [ean, setEan] = useState(linked?.ean ?? barcode);
  const band = offer.unit_price_mxn !== null ? bandPrice({ cost: round2(offer.unit_price_mxn + offer.shipping), settings, rules, market }) : null;
  // Precio inicial: el de la banda (34 %) o, si el mercado vende más caro, un poco abajo del mercado.
  // Un precio escrito en la búsqueda solo se respeta si queda dentro de lo permitido.
  const typedOk = salePrice !== null && band !== null && salePrice >= band.lo && salePrice <= band.top;
  const [price, setPrice] = useState(String((typedOk ? salePrice : null) ?? band?.target ?? salePrice ?? linked?.price ?? ''));
  const [compare, setCompare] = useState('');
  const [collection, setCollection] = useState('');
  const [unitCost, setUnitCost] = useState(String(offer.unit_price_mxn ?? ''));
  const [shipping, setShipping] = useState(String(offer.shipping));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const p = toNum(price);
  const c = toNum(unitCost);
  const s = toNum(shipping) ?? 0;
  const m = computeMargin(p, c, settings, s);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!name.trim()) return setErr('El nombre es obligatorio.');
    if (!p || p <= 0) return setErr('Pon tu precio de venta.');
    if (c === null || c <= 0) return setErr('Pon el costo unitario.');
    if (ean && !/^\d{8,14}$/.test(ean.trim())) return setErr('El código de barras debe tener de 8 a 14 dígitos.');
    setSaving(true);

    try {
      const unitCostTotal = round2(c + s);
      const common = {
        price: p,
        cost_price: unitCostTotal,
        ean: ean.trim() || null,
        fulfillment: 'bajo_pedido',
        in_stock: true,
        auto_price: true,
        auto_hidden: false,
        sourcing_status: null,
        sourcing_note: null,
        sourcing_checked_at: null,
        // La revisión automática repite esta misma búsqueda y sigue esta misma oferta
        search_query: (searchQuery && !isBarcode(searchQuery) ? searchQuery : compactQuery(offer.title)).slice(0, 160),
      };
      let product: CatalogProduct;
      let created = false;

      if (mode === 'update' && linked) {
        const { data, error } = await supabase.from('products').update(common).eq('id', linked.id)
          .select('id,name,slug,brand,price,ean,cost_price,fulfillment,in_stock').single();
        if (error) throw error;
        product = data as CatalogProduct;
      } else {
        // Slug único
        const base = slugify(name) || `producto-${Date.now()}`;
        const { data: taken } = await supabase.from('products').select('slug').like('slug', `${base}%`);
        const used = new Set((taken ?? []).map((r) => r.slug));
        let slug = base;
        for (let i = 2; used.has(slug); i += 1) slug = `${base}-${i}`;

        const cmp = toNum(compare);
        const { data, error } = await supabase.from('products').insert({
          ...common,
          name: name.trim(),
          slug,
          brand: brand.trim() || null,
          compare_price: cmp && cmp > p ? cmp : null,
          category: collection || null,
          tags: ['bajo-pedido'],
          image_status: 'pending',
        }).select('id,name,slug,brand,price,ean,cost_price,fulfillment,in_stock').single();
        if (error) throw error;
        product = data as CatalogProduct;
        created = true;
      }

      await supabase.from('product_sources').update({ is_primary: false }).eq('product_id', product.id);
      const { data: srcRow, error: srcErr } = await supabase.from('product_sources').insert({
        product_id: product.id,
        merchant_id: offer.merchant_id,
        offer_id: offer.id,
        shop: offer.shop,
        offer_title: offer.title,
        link: offer.link,
        unit_cost_mxn: c,
        shipping_mxn: s,
        sale_price_mxn: p,
        margin_mxn: m.margin ?? 0,
        match_level: offer.match,
        is_primary: true,
      }).select('id').single();
      if (srcErr) throw srcErr;
      // Página directa del proveedor para la revisión automática (aparte: no frena el alta si falta la migración)
      if (srcRow?.id && pageUrl) await supabase.from('product_sources').update({ page_url: pageUrl }).eq('id', srcRow.id).then(() => undefined, () => undefined);

      onSaved(product, created);
    } catch (e2) {
      setErr((e2 as { message?: string }).message || 'No se pudo guardar.');
      setSaving(false);
    }
  };

  return (
    <div className="src-modal" role="dialog" aria-modal="true" aria-labelledby="stock-title" onClick={() => !saving && onClose()}>
      <form className="src-modal__panel src-stock" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <header className="src-modal__head">
          <h2 id="stock-title">Subir a mi stock</h2>
          <button type="button" className="src-icon-btn" onClick={onClose} disabled={saving} aria-label="Cerrar">✕</button>
        </header>

        <div className="src-stock__source">
          <span className={`src-badge src-badge--${offer.match}`}>{MATCH_LABEL[offer.match]}</span>
          <div>
            <strong>{offer.shop}</strong>
            <span>{offer.title}</span>
          </div>
        </div>

        {linked && (
          <div className="src-seg src-seg--full" role="radiogroup" aria-label="Qué hacer">
            <button type="button" role="radio" aria-checked={mode === 'update'} className={mode === 'update' ? 'is-on' : ''} onClick={() => setMode('update')}>Actualizar “{linked.name}”</button>
            <button type="button" role="radio" aria-checked={mode === 'create'} className={mode === 'create' ? 'is-on' : ''} onClick={() => setMode('create')}>Crear producto nuevo</button>
          </div>
        )}

        <div className="src-grid">
          {mode === 'create' && (
            <>
              <div className="src-field src-field--span2">
                <label htmlFor="st-name">Nombre en tu tienda</label>
                <input id="st-name" className="src-input" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="src-field">
                <label htmlFor="st-brand">Marca</label>
                <input id="st-brand" className="src-input" value={brand} onChange={(e) => setBrand(e.target.value)} />
              </div>
              <div className="src-field">
                <label htmlFor="st-col">Colección</label>
                <select id="st-col" className="src-select src-select--block" value={collection} onChange={(e) => setCollection(e.target.value)}>
                  <option value="">Sin colección</option>
                  {collections.map((col) => <option key={col.id} value={col.id}>{col.name}</option>)}
                </select>
              </div>
            </>
          )}
          <div className="src-field">
            <label htmlFor="st-ean">Código de barras (EAN)</label>
            <input id="st-ean" className="src-input" inputMode="numeric" value={ean} onChange={(e) => setEan(e.target.value.replace(/\D/g, ''))} placeholder="Opcional" />
          </div>
          <div className="src-field">
            <label htmlFor="st-price">Precio de venta</label>
            <div className="src-money"><span>$</span><input id="st-price" className="src-input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} required /></div>
          </div>
          {mode === 'create' && (
            <div className="src-field">
              <label htmlFor="st-cmp">Precio antes (tachado)</label>
              <div className="src-money"><span>$</span><input id="st-cmp" className="src-input" inputMode="decimal" value={compare} onChange={(e) => setCompare(e.target.value)} placeholder="Opcional" /></div>
            </div>
          )}
          <div className="src-field">
            <label htmlFor="st-cost">Costo unitario proveedor</label>
            <div className="src-money"><span>$</span><input id="st-cost" className="src-input" inputMode="decimal" value={unitCost} onChange={(e) => setUnitCost(e.target.value)} required /></div>
          </div>
          <div className="src-field">
            <label htmlFor="st-ship">Envío del proveedor</label>
            <div className="src-money"><span>$</span><input id="st-ship" className="src-input" inputMode="decimal" value={shipping} onChange={(e) => setShipping(e.target.value)} /></div>
          </div>
        </div>

        <dl className="src-calc">
          <div><dt>Costo total</dt><dd>{money(m.costTotal)}</dd></div>
          <div><dt>Comisión Stripe</dt><dd>{money(m.fee)}</dd></div>
          <div><dt>Envío al cliente</dt><dd>{money(settings.customerShipping)}</dd></div>
          <div className={m.margin !== null && m.margin < 0 ? 'is-neg' : 'is-pos'}><dt>Margen</dt><dd>{money(m.margin)}{m.marginPct !== null ? ` · ${m.marginPct}%` : ''}</dd></div>
        </dl>

        {band && (
          <p className="src-note">
            Precio de venta para ganar <b>{rules.minMarginPct}–{rules.maxMarginPct}%</b>: de <b>{money(band.lo)}</b> a <b>{money(band.hi)}</b>.
            {band.top > band.hi && market
              ? <> Las otras tiendas lo venden en ~<b>{money(market)}</b>, así que puedes llegar hasta <b>{money(band.top)}</b>.</>
              : null}
            {' '}Queda vigilado: si el costo sube o baja, tu precio se mueve igual sin salir de ese rango.
          </p>
        )}
        {band && p !== null && p > 0 && p > band.top && (
          <div className="src-alert src-alert--warn">
            {money(p)} está arriba de {band.top > band.hi ? 'lo que cobra el mercado' : `tu ganancia máxima (${rules.maxMarginPct}%)`}. La revisión automática lo bajará a {money(band.top)}.
            <button type="button" className="src-link" onClick={() => setPrice(String(band.target))}>Usar {money(band.target)}</button>
          </div>
        )}
        {band && p !== null && p > 0 && p < band.lo && m.margin !== null && m.margin >= 0 && (
          <div className="src-alert src-alert--warn">
            {money(p)} deja menos de {rules.minMarginPct}% de ganancia. <button type="button" className="src-link" onClick={() => setPrice(String(band.target))}>Usar {money(band.target)}</button>
          </div>
        )}
        {m.margin !== null && m.margin < 0 && <div className="src-alert src-alert--warn">Con este precio pierdes dinero en cada venta.</div>}
        {mode === 'create' && <p className="src-note">Se crea como <b>bajo pedido</b> y queda en la fila de “Imágenes de productos” para que le subas foto.</p>}
        {err && <div className="src-alert src-alert--error" role="alert">{err}</div>}

        <footer className="src-modal__foot">
          <button type="button" className="src-btn src-btn--ghost" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="submit" className="src-btn src-btn--lime" disabled={saving}>
            {saving ? <><span className="src-spinner src-spinner--dark" /> Guardando</> : mode === 'update' ? 'Actualizar producto' : 'Crear en mi stock'}
          </button>
        </footer>
      </form>
    </div>
  );
}

// ─── Modal: márgenes ─────────────────────────────────────────
function SettingsModal({ value, onClose, onSaved }: { value: MarginSettings; onClose: () => void; onSaved: (s: MarginSettings) => void }) {
  const [v, setV] = useState({
    clipFeePct: String(value.clipFeePct),
    clipFeeFixed: String(value.clipFeeFixed),
    ivaOnFee: value.ivaOnFee,
    supplierShipping: String(value.supplierShipping),
    customerShipping: String(value.customerShipping),
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const next: MarginSettings = {
      clipFeePct: toNum(v.clipFeePct) ?? 0,
      clipFeeFixed: toNum(v.clipFeeFixed) ?? 0,
      ivaOnFee: v.ivaOnFee,
      supplierShipping: toNum(v.supplierShipping) ?? 0,
      customerShipping: toNum(v.customerShipping) ?? 0,
    };
    if (next.clipFeePct > 20) return setErr('La comisión parece muy alta. Revisa el porcentaje.');
    setSaving(true);
    const rows = (Object.keys(SETTINGS_KEYS) as Array<keyof MarginSettings>).map((k) => ({ key: SETTINGS_KEYS[k], value: String(next[k]) }));
    const { error } = await supabase.from('store_config').upsert(rows, { onConflict: 'key' });
    setSaving(false);
    if (error) return setErr(error.message);
    onSaved(next);
  };

  return (
    <div className="src-modal" role="dialog" aria-modal="true" aria-labelledby="set-title" onClick={onClose}>
      <form className="src-modal__panel" onClick={(e) => e.stopPropagation()} onSubmit={save}>
        <header className="src-modal__head">
          <h2 id="set-title">Cálculo de margen</h2>
          <button type="button" className="src-icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
        </header>
        <div className="src-grid">
          <div className="src-field">
            <label htmlFor="cf-pct">Comisión Stripe (%)</label>
            <input id="cf-pct" className="src-input" inputMode="decimal" value={v.clipFeePct} onChange={(e) => setV({ ...v, clipFeePct: e.target.value })} />
          </div>
          <div className="src-field">
            <label htmlFor="cf-fix">Comisión fija por cobro</label>
            <div className="src-money"><span>$</span><input id="cf-fix" className="src-input" inputMode="decimal" value={v.clipFeeFixed} onChange={(e) => setV({ ...v, clipFeeFixed: e.target.value })} /></div>
          </div>
          <label className="src-check src-field--span2"><input type="checkbox" checked={v.ivaOnFee} onChange={(e) => setV({ ...v, ivaOnFee: e.target.checked })} /> Cobrar IVA (16%) sobre la comisión</label>
          <div className="src-field">
            <label htmlFor="cf-sup">Envío del proveedor (estimado)</label>
            <div className="src-money"><span>$</span><input id="cf-sup" className="src-input" inputMode="decimal" value={v.supplierShipping} onChange={(e) => setV({ ...v, supplierShipping: e.target.value })} /></div>
          </div>
          <div className="src-field">
            <label htmlFor="cf-cus">Envío al cliente que absorbes</label>
            <div className="src-money"><span>$</span><input id="cf-cus" className="src-input" inputMode="decimal" value={v.customerShipping} onChange={(e) => setV({ ...v, customerShipping: e.target.value })} /></div>
          </div>
        </div>
        <p className="src-note">Verifica tu tasa real en tu panel de Stripe (Configuración → Tarifas); cambia según el tipo de tarjeta.</p>
        {err && <div className="src-alert src-alert--error" role="alert">{err}</div>}
        <footer className="src-modal__foot">
          <button type="button" className="src-btn src-btn--ghost" onClick={onClose}>Cancelar</button>
          <button type="submit" className="src-btn src-btn--lime" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
        </footer>
      </form>
    </div>
  );
}

// ─── Pestaña: directorio de tiendas ──────────────────────────
type MerchantDraft = {
  website: string; daysMin: string; daysMax: string; cost: string; freeFrom: string; notes: string; invoice: boolean;
  authorized: boolean; marketplace: boolean; conditions: string;
};

const draftOf = (r: SourcingMerchant): MerchantDraft => ({
  website: r.website ?? '',
  daysMin: r.shipping_days_min?.toString() ?? '',
  daysMax: r.shipping_days_max?.toString() ?? '',
  cost: r.shipping_cost_mxn?.toString() ?? '',
  freeFrom: r.free_shipping_from_mxn?.toString() ?? '',
  notes: r.notes ?? '',
  invoice: !!r.gives_invoice,
  authorized: !!r.authorized,
  marketplace: !!r.is_marketplace,
  conditions: r.conditions ?? '',
});

function MerchantsTab({ notify }: { notify: (t: Toast) => void }) {
  const [rows, setRows] = useState<SourcingMerchant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'todas' | Trust | 'sin_datos' | 'autorizadas'>('autorizadas');
  const [text, setText] = useState('');
  const [drafts, setDrafts] = useState<Record<string, MerchantDraft>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const { data, error: err } = await supabase.from('sourcing_merchants').select('*').order('times_seen', { ascending: false }).limit(1000);
      if (err) setError(err.message); else setRows((data ?? []) as SourcingMerchant[]);
      setLoading(false);
    })();
  }, []);

  const complete = (r: SourcingMerchant) => !!r.website && r.shipping_days_max != null && r.shipping_cost_mxn != null;
  const shown = rows.filter((r) =>
    (filter === 'todas'
      || (filter === 'sin_datos' ? !complete(r) : filter === 'autorizadas' ? !!r.authorized : r.trust === filter))
    && r.name.toLowerCase().includes(text.toLowerCase()));

  const edit = (r: SourcingMerchant, patch: Partial<MerchantDraft>) =>
    setDrafts((d) => ({ ...d, [r.id]: { ...(d[r.id] ?? draftOf(r)), ...patch } }));

  const setTrust = async (r: SourcingMerchant, trust: Trust) => {
    if (r.trust === trust) return;
    setRows((list) => list.map((x) => (x.id === r.id ? { ...x, trust } : x)));
    const { error: err } = await supabase.from('sourcing_merchants').update({ trust }).eq('id', r.id);
    if (err) {
      setRows((list) => list.map((x) => (x.id === r.id ? { ...x, trust: r.trust } : x)));
      notify({ kind: 'error', text: `No se guardó: ${err.message}` });
    }
  };

  const save = async (r: SourcingMerchant) => {
    const d = drafts[r.id];
    if (!d) return;
    const site = d.website.trim();
    if (site && !/^https?:\/\/[^\s]+\.[^\s]+/.test(site)) { notify({ kind: 'error', text: 'El sitio debe empezar con https://' }); return; }
    const int = (v: string) => (v.trim() === '' ? null : Math.max(0, Math.round(Number(v))));
    const num = (v: string) => (v.trim() === '' ? null : toNum(v));
    const dMin = int(d.daysMin); const dMax = int(d.daysMax);
    if ((dMin !== null && Number.isNaN(dMin)) || (dMax !== null && Number.isNaN(dMax))) { notify({ kind: 'error', text: 'Los días deben ser números.' }); return; }
    if (dMin !== null && dMax !== null && dMax < dMin) { notify({ kind: 'error', text: 'El máximo de días no puede ser menor que el mínimo.' }); return; }
    const patch = {
      website: site || null,
      shipping_days_min: dMin ?? (dMax !== null ? dMax : null),
      shipping_days_max: dMax ?? (dMin !== null ? dMin : null),
      shipping_cost_mxn: num(d.cost),
      free_shipping_from_mxn: num(d.freeFrom),
      notes: d.notes.trim() || null,
      gives_invoice: d.invoice,
      authorized: d.authorized,
      is_marketplace: d.marketplace,
      conditions: d.conditions.trim() || null,
    };
    setSavingId(r.id);
    const { error: err } = await supabase.from('sourcing_merchants').update(patch).eq('id', r.id);
    setSavingId(null);
    if (err) { notify({ kind: 'error', text: err.message }); return; }
    setRows((list) => list.map((x) => (x.id === r.id ? { ...x, ...patch } : x)));
    setDrafts((all) => { const n = { ...all }; delete n[r.id]; return n; });
    notify({ kind: 'ok', text: `Datos de ${r.name} guardados. Ya se usan en las ofertas.` });
  };

  const counts = { todas: rows.length, confiable: 0, nuevo: 0, descartado: 0, sin_datos: 0, autorizadas: 0 } as Record<'todas' | Trust | 'sin_datos' | 'autorizadas', number>;
  rows.forEach((r) => { counts[r.trust] += 1; if (!complete(r)) counts.sin_datos += 1; if (r.authorized) counts.autorizadas += 1; });
  const missingDays = rows.filter((r) => r.authorized && r.shipping_days_max == null).length;

  if (loading) return <ResultsSkeleton />;
  if (error) return <div className="src-alert src-alert--error">{error}</div>;
  if (!rows.length) return <div className="src-empty"><strong>Aún no hay tiendas.</strong><span>Cada búsqueda agrega aquí las tiendas que encuentra.</span></div>;

  return (
    <section>
      <p className="src-note">
        Solo se compra a <b>proveedores autorizados</b> (empresas grandes) que <b>entreguen al día siguiente</b>. Google no da los días ni el costo de envío: captúralos una vez por tienda y se usan en todas las ofertas y en la revisión automática.
      </p>
      {missingDays > 0 && (
        <div className="src-alert src-alert--warn" role="status">
          {missingDays} proveedor{missingDays === 1 ? '' : 'es'} autorizado{missingDays === 1 ? '' : 's'} sin días de entrega: mientras no los captures, la revisión automática no los usa.
        </div>
      )}
      <div className="src-filters">
        <div className="src-seg" role="radiogroup" aria-label="Filtrar tiendas">
          {(['autorizadas', 'todas', 'confiable', 'nuevo', 'descartado', 'sin_datos'] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={filter === k} className={filter === k ? 'is-on' : ''} onClick={() => setFilter(k)}>
              {k === 'todas' ? 'Todas' : k === 'sin_datos' ? 'Faltan datos' : k === 'autorizadas' ? 'Autorizadas' : `${TRUST_LABEL[k]}s`} {counts[k]}
            </button>
          ))}
        </div>
        <input className="src-input src-input--sm src-input--search" placeholder="Buscar tienda" value={text} onChange={(e) => setText(e.target.value)} aria-label="Buscar tienda" />
      </div>

      {shown.length === 0 && <div className="src-empty"><strong>Ninguna tienda con este filtro.</strong></div>}

      <div className="src-stores">
        {shown.map((r) => {
          const d = drafts[r.id] ?? draftOf(r);
          const dirty = !!drafts[r.id];
          const domain = domainOf(r.website);
          return (
            <article key={r.id} className={`src-store src-store--${r.trust}`}>
              <header className="src-store__head">
                <div className="src-store__id">
                  <span className={`src-dot src-dot--${r.trust}`} aria-hidden="true" />
                  <div>
                    <strong>{r.name}{r.authorized && <span className="src-badge src-badge--exacta" style={{ marginLeft: 6 }}>Autorizada</span>}{r.is_marketplace && <span className="src-badge src-badge--muted" style={{ marginLeft: 4 }}>Marketplace</span>}</strong>
                    <span>
                      Vista {r.times_seen}×{r.last_seen_at ? ` · ${timeAgo(r.last_seen_at)}` : ''}{r.last_price ? ` · último precio ${money(r.last_price)}` : ''}
                    </span>
                  </div>
                </div>
                <div className="src-seg" role="radiogroup" aria-label={`Confianza de ${r.name}`}>
                  {(['nuevo', 'confiable', 'descartado'] as Trust[]).map((t) => (
                    <button key={t} type="button" role="radio" aria-checked={r.trust === t} className={r.trust === t ? `is-on is-on--${t}` : ''} onClick={() => void setTrust(r, t)}>
                      {TRUST_LABEL[t]}
                    </button>
                  ))}
                </div>
                {domain
                  ? <a className="src-btn src-btn--sm src-btn--ghost" href={r.website as string} target="_blank" rel="noopener noreferrer">Abrir {domain} ↗</a>
                  : <span className="src-btn src-btn--sm src-btn--ghost is-disabled" aria-disabled="true">Sin sitio</span>}
              </header>

              <div className="src-store__grid">
                <div className="src-field src-store__site">
                  <label htmlFor={`w-${r.id}`}>Sitio web</label>
                  <input id={`w-${r.id}`} className="src-input src-input--sm" placeholder="https://" value={d.website} onChange={(e) => edit(r, { website: e.target.value })} />
                </div>
                <div className="src-field">
                  <label htmlFor={`a-${r.id}`}>Envío en días</label>
                  <div className="src-range">
                    <input id={`a-${r.id}`} className="src-input src-input--sm" inputMode="numeric" placeholder="mín" value={d.daysMin} onChange={(e) => edit(r, { daysMin: e.target.value.replace(/\D/g, '') })} aria-label="Días mínimos" />
                    <span aria-hidden="true">a</span>
                    <input className="src-input src-input--sm" inputMode="numeric" placeholder="máx" value={d.daysMax} onChange={(e) => edit(r, { daysMax: e.target.value.replace(/\D/g, '') })} aria-label="Días máximos" />
                  </div>
                </div>
                <div className="src-field">
                  <label htmlFor={`c-${r.id}`}>Costo de envío</label>
                  <div className="src-money"><span>$</span><input id={`c-${r.id}`} className="src-input src-input--sm" inputMode="decimal" placeholder="sin dato" value={d.cost} onChange={(e) => edit(r, { cost: e.target.value })} /></div>
                </div>
                <div className="src-field">
                  <label htmlFor={`f-${r.id}`}>Gratis desde</label>
                  <div className="src-money"><span>$</span><input id={`f-${r.id}`} className="src-input src-input--sm" inputMode="decimal" placeholder="no aplica" value={d.freeFrom} onChange={(e) => edit(r, { freeFrom: e.target.value })} /></div>
                </div>
                <div className="src-field src-store__notes">
                  <label htmlFor={`n-${r.id}`}>Notas</label>
                  <input id={`n-${r.id}`} className="src-input src-input--sm" placeholder="Ej: recoger en sucursal, pide factura al comprar" value={d.notes} onChange={(e) => edit(r, { notes: e.target.value })} />
                </div>
                <div className="src-field src-store__notes">
                  <label htmlFor={`k-${r.id}`}>Condiciones</label>
                  <input id={`k-${r.id}`} className="src-input src-input--sm" placeholder="Ej: mínimo de compra, solo Prime/Full, horario de corte" value={d.conditions} onChange={(e) => edit(r, { conditions: e.target.value })} />
                </div>
                <label className="src-check"><input type="checkbox" checked={d.authorized} onChange={(e) => edit(r, { authorized: e.target.checked })} /> Proveedor autorizado</label>
                <label className="src-check"><input type="checkbox" checked={d.marketplace} onChange={(e) => edit(r, { marketplace: e.target.checked })} /> Es marketplace (revisar vendedor)</label>
                <label className="src-check src-store__inv"><input type="checkbox" checked={d.invoice} onChange={(e) => edit(r, { invoice: e.target.checked })} /> Da factura</label>
                <button type="button" className="src-btn src-btn--sm src-btn--lime src-store__save" disabled={!dirty || savingId === r.id} onClick={() => void save(r)}>
                  {savingId === r.id ? 'Guardando…' : dirty ? 'Guardar' : 'Guardado'}
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

// ─── Pestaña: historial ──────────────────────────────────────
function HistoryTab({ onOpen, onRepeat }: { onOpen: (r: HistoryRow) => void; onRepeat: (q: string) => void }) {
  const [rows, setRows] = useState<HistoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    void (async () => {
      const { data, error: err } = await supabase.from('sourcing_searches').select('*').order('created_at', { ascending: false }).limit(80);
      if (err) setError(err.message); else setRows((data ?? []) as HistoryRow[]);
      setLoading(false);
    })();
  }, []);

  if (loading) return <ResultsSkeleton />;
  if (error) return <div className="src-alert src-alert--error">{error}</div>;
  if (!rows.length) return <div className="src-empty"><strong>Sin búsquedas todavía.</strong><span>Aquí verás cada consulta con su fecha y resultados.</span></div>;

  const used = rows.filter((r) => new Date(r.created_at).getMonth() === new Date().getMonth()).length;

  return (
    <section>
      <p className="src-note">{used} consultas este mes. Abrir una búsqueda guardada no gasta consultas; "Repetir" sí.</p>
      <div className="src-table src-table--history" role="table" aria-label="Historial de búsquedas">
        <div className="src-row src-row--head" role="row">
          <span role="columnheader">Búsqueda</span>
          <span role="columnheader">Fecha</span>
          <span role="columnheader" className="num">Resultados</span>
          <span role="columnheader" />
        </div>
        {rows.map((r) => (
          <div key={r.id} className="src-row" role="row">
            <div className="src-cell" role="cell">
              <span className="src-prod__title">{r.query}</span>
              {r.status === 'error' && <span className="src-sub is-neg">{r.error}</span>}
            </div>
            <div className="src-cell" role="cell">
              <span>{new Date(r.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</span>
              <span className="src-sub">{r.duration_ms ? `${(r.duration_ms / 1000).toFixed(1)} s` : ''}{r.page ? ` · página ${r.page}` : ''}</span>
            </div>
            <div className="src-cell num" role="cell">{r.results}</div>
            <div className="src-cell src-actions" role="cell">
              <button type="button" className="src-btn src-btn--sm src-btn--ghost" disabled={r.status !== 'ok' || !r.results} onClick={() => onOpen(r)}>Abrir</button>
              <button type="button" className="src-btn src-btn--sm src-btn--ghost" onClick={() => onRepeat(r.query)}>Repetir</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
