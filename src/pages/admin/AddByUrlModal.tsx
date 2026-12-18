/**
 * AddByUrlModal.tsx — Agregar un producto nuevo desde la liga de la tienda del proveedor.
 * La liga es la fuente de verdad: el servidor abre la página (api/sourcing-auto · page-read), toma título,
 * marca, foto, precio de hoy y precio de lista; el precio de venta sale de tus reglas de ganancia y al
 * guardar (page-add) el producto queda en el catálogo, bajo pedido, vigilado y con Automatizar encendido.
 * Lo usan Precios automáticos (botón "Agregar nuevo producto") y Abastecimiento (al pegar una liga).
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Link2, RefreshCw, X, Plus, AlertTriangle } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { callAuto, loadAutoConfig, moneyMx, type AutoConfig, type PageRead } from '../../lib/autoApi';
import { bandPrice, computeMargin, round2 } from '../../lib/sourcing';
import './AdminAuto.css';

type Toast = { kind: 'ok' | 'error'; text: string } | null;
interface CollectionLite { id: string; name: string }

const toNum = (v: string) => {
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const isUrl = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v.trim());

export function AddByUrlModal({ initialUrl = '', notify, onClose, onAdded }: {
  initialUrl?: string;
  notify: (t: Toast) => void;
  onClose: () => void;
  onAdded: (productId: string) => void;
}) {
  const [cfg, setCfg] = useState<AutoConfig | null>(null);
  const [collections, setCollections] = useState<CollectionLite[]>([]);
  const [url, setUrl] = useState(initialUrl);
  const [reading, setReading] = useState(false);
  const [page, setPage] = useState<PageRead | null>(null);
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [compare, setCompare] = useState('');
  const [collection, setCollection] = useState('');
  const [saving, setSaving] = useState(false);
  const urlRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void loadAutoConfig().then(setCfg);
    void supabase.from('collections').select('id,name').order('name').then(({ data }) => setCollections((data ?? []) as CollectionLite[]));
    urlRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, saving]);

  const costNum = toNum(cost);
  const band = useMemo(
    () => (cfg && costNum ? bandPrice({ cost: costNum, prevCost: null, current: null, settings: cfg.margin, rules: cfg.rules, market: null }) : null),
    [cfg, costNum],
  );
  const priceNum = toNum(price);
  const margin = cfg && costNum && priceNum ? computeMargin(priceNum, costNum, cfg.margin, 0) : null;
  const compareNum = toNum(compare);

  const read = async (raw = url) => {
    const u = raw.trim();
    if (!isUrl(u)) { notify({ kind: 'error', text: 'Pega la liga completa del producto (https://…).' }); return; }
    setReading(true);
    setPage(null);
    try {
      const r = await callAuto<{ page: PageRead }>('page-read', { url: u });
      const pg = r.page;
      setPage(pg);
      setUrl(pg.url || u);
      setName(pg.title ?? '');
      setBrand(pg.brand ?? '');
      setCost(pg.price ? String(pg.price) : '');
      setCompare(pg.listPrice ? String(pg.listPrice) : '');
      if (pg.price && cfg) {
        const b = bandPrice({ cost: pg.price, prevCost: null, current: null, settings: cfg.margin, rules: cfg.rules, market: null });
        setPrice(String(b.target));
      } else setPrice('');
    } catch (e) {
      notify({ kind: 'error', text: (e as Error).message });
    } finally {
      setReading(false);
    }
  };

  // Liga traída desde Abastecimiento: se lee sola al abrir
  const autoRead = useRef(false);
  useEffect(() => {
    if (!autoRead.current && initialUrl && cfg) { autoRead.current = true; void read(initialUrl); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg, initialUrl]);

  // Si cambias el costo a mano, la venta sugerida se recalcula con tus reglas
  const useSuggested = () => { if (band) setPrice(String(band.target)); };

  const errs = {
    name: page && !name.trim() ? 'Pon el título.' : '',
    cost: page && !costNum ? 'Pon el costo del proveedor.' : '',
    price: page && !priceNum ? 'Pon el precio de venta.' : '',
    compare: compareNum && priceNum && compareNum <= priceNum ? 'Debe ser mayor que el precio de venta (o déjalo vacío).' : '',
  };
  const canSave = !!page && !saving && !errs.name && !errs.cost && !errs.price && !errs.compare;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSave) return;
    setSaving(true);
    try {
      const r = await callAuto<{ result: { product: { id: string; name: string }; price: number; marginPct: number | null; image: boolean; read: boolean; warning?: string } }>('page-add', {
        url, name: name.trim(), brand: brand.trim(), cost: costNum, price: priceNum,
        comparePrice: compareNum && priceNum && compareNum > priceNum ? compareNum : null,
        collectionId: collection || null, image: page?.image ?? null,
      });
      const x = r.result;
      notify({
        kind: x.warning ? 'error' : 'ok',
        text: x.warning ?? `"${x.product.name}" agregado a ${moneyMx(x.price)}${x.marginPct !== null ? ` (ganancia ${x.marginPct}%)` : ''}${x.image ? '' : ' · sin foto: agrégala en Productos'}. Se revisa en su página.`,
      });
      onAdded(x.product.id);
    } catch (err) {
      notify({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="aut aut-modal-layer" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <div className="aut-modal" role="dialog" aria-modal="true" aria-labelledby="abu-title">
        <header className="aut-modal__head">
          <h2 id="abu-title"><Link2 size={16} aria-hidden="true" /> Agregar producto desde su liga</h2>
          <button type="button" className="aut-page__btn" onClick={onClose} disabled={saving} aria-label="Cerrar"><X size={13} aria-hidden="true" /></button>
        </header>

        <form className="aut-modal__url" onSubmit={(e) => { e.preventDefault(); void read(); }}>
          <div className="aut-field" style={{ flex: 1 }}>
            <label htmlFor="abu-url">Liga del producto en la tienda (Amazon, Mercado Libre, Liverpool…)</label>
            <input
              id="abu-url" ref={urlRef} type="url" inputMode="url" value={url} maxLength={1000}
              placeholder="https://www.amazon.com.mx/…/dp/B0…"
              onChange={(e) => setUrl(e.target.value)}
              onPaste={(e) => { const t = e.clipboardData.getData('text'); if (isUrl(t)) { e.preventDefault(); setUrl(t.trim()); void read(t); } }}
              disabled={reading || saving}
            />
          </div>
          <button type="submit" className="aut-btn aut-btn--primary" disabled={reading || saving || !url.trim()}>
            {reading ? <><RefreshCw size={13} className="aut-spin" aria-hidden="true" /> Leyendo…</> : 'Leer página'}
          </button>
        </form>

        {reading && <div className="aut-modal__body" aria-busy="true"><div className="aut-skel" /><div className="aut-skel" /></div>}

        {!reading && page && (
          <form className="aut-modal__body" onSubmit={save} noValidate>
            {!page.ok && (
              <div className="aut-alert aut-alert--warn" role="alert">
                <AlertTriangle size={16} aria-hidden="true" />
                <div><strong>No se pudo leer la página.</strong> {page.error} Puedes escribir los datos a mano: la liga se guarda y la revisión automática la vuelve a intentar.</div>
              </div>
            )}
            <div className="aut-modal__product">
              <div className="aut-modal__img">
                {page.image ? <img src={page.image} alt="" loading="lazy" /> : <span className="aut-muted">Sin foto</span>}
              </div>
              <div className="aut-modal__facts">
                <span className="aut-tag t-info">{page.shop ?? 'Proveedor'}</span>
                {page.available === false && <span className="aut-tag t-bad">Su página dice no disponible</span>}
                {page.available === true && <span className="aut-tag t-ok">Disponible</span>}
                <a className="aut-link" href={page.url} target="_blank" rel="noopener noreferrer">Abrir la página <ExternalLink size={11} aria-hidden="true" /></a>
                {page.ok && <span className="aut-cell-sub">Precio de hoy en la página: <b>{moneyMx(page.price)}</b>{page.listPrice ? <> · antes {moneyMx(page.listPrice)}</> : null}</span>}
              </div>
            </div>

            <div className="aut-modal__grid">
              <div className="aut-field aut-field--wide">
                <label htmlFor="abu-name">Título en tu tienda</label>
                <input id="abu-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} aria-invalid={!!errs.name} />
                {errs.name && <small className="aut-bad">{errs.name}</small>}
              </div>
              <div className="aut-field">
                <label htmlFor="abu-brand">Marca</label>
                <input id="abu-brand" value={brand} onChange={(e) => setBrand(e.target.value)} maxLength={80} />
              </div>
              <div className="aut-field">
                <label htmlFor="abu-col">Colección</label>
                <select id="abu-col" className="aut-select" value={collection} onChange={(e) => setCollection(e.target.value)}>
                  <option value="">Sin colección</option>
                  {collections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="aut-field">
                <label htmlFor="abu-cost">Costo del proveedor</label>
                <input id="abu-cost" type="number" inputMode="decimal" min={1} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} readOnly={page.ok} aria-invalid={!!errs.cost} />
                <small className={errs.cost ? 'aut-bad' : 'aut-muted'}>{errs.cost || (page.ok ? 'Sale de la página; se revisa ahí mismo.' : 'Escríbelo a mano.')}</small>
              </div>
              <div className="aut-field">
                <label htmlFor="abu-price">Precio de venta</label>
                <input id="abu-price" type="number" inputMode="decimal" min={1} step="1" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={!!errs.price} />
                <small className={errs.price ? 'aut-bad' : 'aut-muted'}>
                  {errs.price || (band && cfg
                    ? <>Tus reglas: {cfg.rules.minMarginPct}–{cfg.rules.maxMarginPct}% = {moneyMx(band.lo)}–{moneyMx(band.hi)}{margin?.marginPct !== null && margin?.marginPct !== undefined ? <> · ganancia {moneyMx(margin.margin)} ({margin.marginPct}%)</> : null}
                      {priceNum !== band.target && <> · <button type="button" className="aut-linkbtn" onClick={useSuggested}>Usar {moneyMx(band.target)}</button></>}</>
                    : 'Pon el costo para calcularlo.')}
                </small>
              </div>
              <div className="aut-field">
                <label htmlFor="abu-cmp">Precio anterior (tachado, opcional)</label>
                <input id="abu-cmp" type="number" inputMode="decimal" min={1} step="1" value={compare} onChange={(e) => setCompare(e.target.value)} aria-invalid={!!errs.compare} />
                {errs.compare && <small className="aut-bad">{errs.compare}</small>}
              </div>
            </div>

            <footer className="aut-modal__foot">
              <span className="aut-muted">Queda bajo pedido, con Automatizar encendido: si el precio de la página cambia (aunque sea $1), tu venta se recalcula.</span>
              <button type="button" className="aut-btn" onClick={onClose} disabled={saving}>Cancelar</button>
              <button type="submit" className="aut-btn aut-btn--primary" disabled={!canSave}>
                {saving ? <><RefreshCw size={13} className="aut-spin" aria-hidden="true" /> Agregando…</> : <><Plus size={13} aria-hidden="true" /> Agregar a mi tienda{priceNum ? ` · ${moneyMx(round2(priceNum))}` : ''}</>}
              </button>
            </footer>
          </form>
        )}

        {!reading && !page && (
          <p className="aut-modal__hint aut-muted">Pega la liga y se lee sola: título, marca, foto, precio de hoy y precio anterior. Tu precio de venta se calcula con tus reglas de ganancia.</p>
        )}
      </div>
    </div>
  );
}
