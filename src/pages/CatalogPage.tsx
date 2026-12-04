import React, { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useSearchParams } from 'react-router-dom';
import { SlidersHorizontal, X } from 'lucide-react';
import { getCatalog, getStoreConfig } from '../lib/queries';
import { getImageUrl, supabase } from '../lib/supabase';
import { ProductCard } from '../components/ProductCard';
import type { Product } from '../types';
import './CatalogPage.css';
import './CollectionPage.css';

const SITE_URL = 'https://www.divinastore.com.mx';

/* ── Filtros del catálogo ── */
type SortKey = 'relevancia' | 'precio-asc' | 'precio-desc' | 'descuento' | 'nombre' | 'nuevos';
const SORTS: Record<SortKey, string> = {
  relevancia: 'Destacados',
  'precio-asc': 'Precio: menor a mayor',
  'precio-desc': 'Precio: mayor a menor',
  descuento: 'Mayor descuento',
  nombre: 'Nombre A–Z',
  nuevos: 'Más nuevos',
};
type PriceKey = 'p300' | 'p600' | 'p1000' | 'p1000plus';
const PRICES: Record<PriceKey, { label: string; min: number; max: number }> = {
  p300: { label: 'Hasta $300', min: 0, max: 300 },
  p600: { label: '$300 – $600', min: 300, max: 600 },
  p1000: { label: '$600 – $1,000', min: 600, max: 1000 },
  p1000plus: { label: 'Más de $1,000', min: 1000, max: Infinity },
};
const inPrice = (price: number, k: PriceKey) => price >= PRICES[k].min && price < PRICES[k].max;
const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const discountPct = (p: Product) => (p.compare_price && p.compare_price > p.price ? Math.round((1 - p.price / p.compare_price) * 100) : 0);
function countBy(list: Product[], key: (p: Product) => string): Array<[string, number]> {
  const m = new Map<string, number>();
  list.forEach(p => { const k = key(p); if (k) m.set(k, (m.get(k) || 0) + 1); });
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es'));
}
/** Disponibles siempre primero; dentro, el orden elegido. */
function sortProducts(list: Product[], k: SortKey): Product[] {
  const cmp: Record<SortKey, (a: Product, b: Product) => number> = {
    relevancia: () => 0,
    'precio-asc': (a, b) => a.price - b.price,
    'precio-desc': (a, b) => b.price - a.price,
    descuento: (a, b) => discountPct(b) - discountPct(a),
    nombre: (a, b) => a.name.localeCompare(b.name, 'es'),
    nuevos: (a, b) => String((b as { created_at?: string }).created_at || '').localeCompare(String((a as { created_at?: string }).created_at || '')),
  };
  return [...list].sort((a, b) => Number(Boolean(b.in_stock)) - Number(Boolean(a.in_stock)) || cmp[k](a, b));
}

export const CatalogPage: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  // Filtros en la URL (?q=&tipo=&marca=&precio=&orden=&disp=1&oferta=1) para poder compartir o volver atrás
  const [params, setParams] = useSearchParams();
  const search = params.get('q') || '';
  const tipo = params.get('tipo') || '';
  const marca = params.get('marca') || '';
  const precio = (params.get('precio') || '') as PriceKey | '';
  const orden = (params.get('orden') || 'relevancia') as SortKey;
  const soloDisp = params.get('disp') === '1';
  const soloOferta = params.get('oferta') === '1';
  const setParam = (k: string, v: string | null) => setParams(prev => {
    const n = new URLSearchParams(prev);
    if (v) n.set(k, v); else n.delete(k);
    return n;
  }, { replace: true });
  const setSearch = (v: string) => setParam('q', v || null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<Record<string, string>>({});

  useEffect(() => {
    // Todo el catálogo (en venta primero; los agotados al final con su etiqueta)
    getCatalog().then(p => { setProducts(p); setLoading(false); });
  }, []);

  useEffect(() => {
    getStoreConfig().then(setConfig);

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'ADMIN_PREVIEW_UPDATE') {
        const payload = event.data.payload;
        setConfig(prev => ({ ...prev, ...payload }));
      }
    };
    window.addEventListener('message', handleMessage);

    const channel = supabase.channel('catalog_config_changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_config' }, () => {
        getStoreConfig().then(setConfig);
      })
      .subscribe();

    return () => {
      window.removeEventListener('message', handleMessage);
      supabase.removeChannel(channel);
    };
  }, []);

  // Opciones que existen en el catálogo (con conteo)
  const tipos = useMemo(() => countBy(products, p => p.collection?.name || ''), [products]);
  const marcas = useMemo(() => countBy(products, p => (p.brand || '').trim()), [products]);

  const filtered = useMemo(() => {
    const q = norm(search);
    const list = products.filter(p =>
      (!q || norm(p.name).includes(q) || norm(p.brand || '').includes(q)) &&
      (!tipo || (p.collection?.name || '') === tipo) &&
      (!marca || (p.brand || '').trim() === marca) &&
      (!precio || inPrice(p.price, precio)) &&
      (!soloDisp || p.in_stock) &&
      (!soloOferta || discountPct(p) >= 1)
    );
    return sortProducts(list, orden);
  }, [products, search, tipo, marca, precio, soloDisp, soloOferta, orden]);

  const activeFilters = [tipo, marca, precio, soloDisp ? '1' : '', soloOferta ? '1' : ''].filter(Boolean).length;
  const clearFilters = () => setParams(prev => {
    const n = new URLSearchParams(prev);
    ['tipo', 'marca', 'precio', 'disp', 'oferta', 'q'].forEach(k => n.delete(k));
    return n;
  }, { replace: true });

  const catalogSchema = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Catalogo Completo — Divina Store MX',
    description: 'Explora todos los productos de skincare y grooming premium disponibles en Divina Store MX. ISDIN, La Roche-Posay, Avène, CeraVe y más.',
    url: `${SITE_URL}/catalogo`,
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Inicio',
          item: SITE_URL
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Catalogo',
          item: `${SITE_URL}/catalogo`
        }
      ]
    },
    ...(products.length > 0 ? {
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: products.length,
        itemListElement: products.slice(0, 10).map((p, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          item: {
            '@type': 'Product',
            name: p.name,
            url: `${SITE_URL}/producto/${p.slug}`,
            image: p.image_url ? getImageUrl(p.image_url, { width: 600, quality: 80 }) : '',
            brand: { '@type': 'Brand', name: p.brand || 'Divina Store MX' },
            offers: {
              '@type': 'Offer',
              price: p.price,
              priceCurrency: 'MXN',
              availability: p.in_stock
                ? 'https://schema.org/InStock'
                : 'https://schema.org/OutOfStock'
            }
          }
        }))
      }
    } : {})
  };

  const blockId = 'catalogo';
  
  const bgImg = config[`col_${blockId}_hero_img`] 
    ? getImageUrl(config[`col_${blockId}_hero_img`], { width: 1920, quality: 80 }) 
    : undefined;

  const bgX = config[`col_${blockId}_hero_img_x`] || '0';
  const bgY = config[`col_${blockId}_hero_img_y`] || '0';
  const bgScale = config[`col_${blockId}_hero_img_scale`] || '1';
  const cardX = config[`col_${blockId}_hero_card_x`] || '0';
  const cardY = config[`col_${blockId}_hero_card_y`] || '0';
  const cardScale = config[`col_${blockId}_hero_card_scale`] ? parseInt(config[`col_${blockId}_hero_card_scale`]) / 100 : 1;

  const catTitle = config[`col_${blockId}_hero_title`] || 'Catálogo Completo';
  const catSub = config[`col_${blockId}_hero_subtitle`] || 'Explora todos nuestros productos de skincare y grooming';

  const showCard = !(config[`col_${blockId}_hero_title`] === '' && config[`col_${blockId}_hero_subtitle`] === '');

  return (
    <>
      <Helmet>
        <title>Catálogo de skincare original en México | Divina Store</title>
        <meta name="description" content="Todo el skincare 100% original: ISDIN, La Roche-Posay, Avène, CeraVe y más. Pago seguro con tarjeta y envío a todo México, gratis desde $999." />
        <link rel="canonical" href={`${SITE_URL}/catalogo`} />
        <meta property="og:type" content="website" />
        <meta property="og:url" content={`${SITE_URL}/catalogo`} />
        <meta property="og:title" content="Catálogo de skincare original en México | Divina Store" />
        <meta property="og:description" content="Todo el skincare 100% original: ISDIN, La Roche-Posay, Avène, CeraVe y más. Pago seguro con tarjeta y envío a todo México, gratis desde $999." />
        <meta property="og:image" content={`${SITE_URL}/og-image.jpg`} />
        <meta property="og:locale" content="es_MX" />
        <meta property="og:site_name" content="Divina Store MX" />
        <script type="application/ld+json">{JSON.stringify(catalogSchema)}</script>
      </Helmet>

      <div className="collection-page catalog-page" style={{ paddingTop: 'var(--nav-h)' }}>
        {!showCard && (
          <h1 style={{ position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clip: 'rect(0, 0, 0, 0)', whiteSpace: 'nowrap', border: 0 }}>
            Catálogo de skincare y grooming premium
          </h1>
        )}
        {/* Banner */}
        {/* Mismo encabezado que las colecciones: la imagen cubre de orilla a orilla */}
        <div className="collection-page__banner">
          {bgImg && (
            <img
              src={bgImg}
              alt=""
              className="collection-page__bg-img"
              style={{ transform: `translate(${bgX}px, ${bgY}px) scale(${bgScale})` }}
            />
          )}
          <div className="collection-page__banner-overlay" style={{ zIndex: 2 }} />
          {showCard && (
            <div 
              className="page-width collection-page__banner-content glass"
              style={{
                '--card-x': `${cardX}px`,
                '--card-y': `${cardY}px`,
                '--card-scale': cardScale
              } as React.CSSProperties}
            >
              <div className="divider" style={{ marginBottom: 16 }} />
              {config[`col_${blockId}_hero_title`] !== '' && (
                <h1 className="collection-page__title">
                  {catTitle}
                </h1>
              )}
              {config[`col_${blockId}_hero_subtitle`] !== '' && catSub && (
                <p className="collection-page__desc muted-text">{catSub}</p>
              )}
              <p className="collection-page__count muted-text" style={{ marginTop: 12, fontSize: 11, letterSpacing: '0.1em' }}>
                {loading ? '...' : `${filtered.length} PRODUCTOS · ${filtered.filter(p => p.in_stock).length} DISPONIBLES`}
              </p>
            </div>
          )}
        </div>

        <div className="page-width section-sm catalog-page__body">
          {/* Barra de filtros */}
          <div className="catalog-filters" role="search">
            <div className="catalog-filters__top">
              <input
                type="search"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Buscar por nombre o marca..."
                className="input-dark catalog-page__search-input"
                aria-label="Buscar productos en Divina Store MX"
              />
              <button type="button" className={`catalog-filters__toggle ${filtersOpen ? 'is-on' : ''}`} onClick={() => setFiltersOpen(v => !v)} aria-expanded={filtersOpen} aria-controls="catalog-filters-panel">
                <SlidersHorizontal size={14} aria-hidden="true" /> Filtros{activeFilters ? <em>{activeFilters}</em> : null}
              </button>
              <label className="catalog-filters__sort">
                <span>Ordenar</span>
                <select value={orden} onChange={e => setParam('orden', e.target.value === 'relevancia' ? null : e.target.value)} aria-label="Ordenar productos">
                  {(Object.keys(SORTS) as SortKey[]).map(k => <option key={k} value={k}>{SORTS[k]}</option>)}
                </select>
              </label>
            </div>

            <div id="catalog-filters-panel" className={`catalog-filters__panel ${filtersOpen ? 'is-open' : ''}`}>
              {tipos.length > 0 && (
                <div className="catalog-filters__group" role="group" aria-label="Tipo de producto">
                  <span className="catalog-filters__label">Tipo</span>
                  <div className="catalog-filters__chips">
                    <button type="button" className={`catalog-chip ${!tipo ? 'is-on' : ''}`} aria-pressed={!tipo} onClick={() => setParam('tipo', null)}>Todos <em>{products.length}</em></button>
                    {tipos.map(([name, n]) => (
                      <button key={name} type="button" className={`catalog-chip ${tipo === name ? 'is-on' : ''}`} aria-pressed={tipo === name} onClick={() => setParam('tipo', tipo === name ? null : name)}>
                        {name} <em>{n}</em>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div className="catalog-filters__group" role="group" aria-label="Precio">
                <span className="catalog-filters__label">Precio</span>
                <div className="catalog-filters__chips">
                  {(Object.keys(PRICES) as PriceKey[]).map(k => (
                    <button key={k} type="button" className={`catalog-chip ${precio === k ? 'is-on' : ''}`} aria-pressed={precio === k} onClick={() => setParam('precio', precio === k ? null : k)}>
                      {PRICES[k].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="catalog-filters__row">
                {marcas.length > 1 && (
                  <label className="catalog-filters__select">
                    <span className="catalog-filters__label">Marca</span>
                    <select value={marca} onChange={e => setParam('marca', e.target.value || null)}>
                      <option value="">Todas las marcas</option>
                      {marcas.map(([name, n]) => <option key={name} value={name}>{name} ({n})</option>)}
                    </select>
                  </label>
                )}
                <label className="catalog-switch">
                  <input type="checkbox" checked={soloDisp} onChange={e => setParam('disp', e.target.checked ? '1' : null)} />
                  <span aria-hidden="true" /> Solo disponibles
                </label>
                <label className="catalog-switch">
                  <input type="checkbox" checked={soloOferta} onChange={e => setParam('oferta', e.target.checked ? '1' : null)} />
                  <span aria-hidden="true" /> En oferta
                </label>
              </div>
            </div>

            <div className="catalog-filters__status">
              <span className="catalog-page__search-count muted-text">
                {filtered.length} productos · {filtered.filter(p => p.in_stock).length} disponibles
              </span>
              {(activeFilters > 0 || search) && (
                <div className="catalog-filters__active">
                  {tipo && <button type="button" className="catalog-tag" onClick={() => setParam('tipo', null)}>{tipo} <X size={11} aria-hidden="true" /></button>}
                  {marca && <button type="button" className="catalog-tag" onClick={() => setParam('marca', null)}>{marca} <X size={11} aria-hidden="true" /></button>}
                  {precio && <button type="button" className="catalog-tag" onClick={() => setParam('precio', null)}>{PRICES[precio].label} <X size={11} aria-hidden="true" /></button>}
                  {soloDisp && <button type="button" className="catalog-tag" onClick={() => setParam('disp', null)}>Disponibles <X size={11} aria-hidden="true" /></button>}
                  {soloOferta && <button type="button" className="catalog-tag" onClick={() => setParam('oferta', null)}>En oferta <X size={11} aria-hidden="true" /></button>}
                  <button type="button" className="catalog-filters__clear" onClick={clearFilters}>Limpiar todo</button>
                </div>
              )}
            </div>
          </div>

          {loading ? (
            <div className="catalog-page__grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ height: 340, borderRadius: 20 }} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="catalog-page__empty">
              <p>{search ? `No se encontraron productos para "${search}"` : 'Ningún producto coincide con estos filtros.'}</p>
              <button type="button" className="btn btn-outline" onClick={clearFilters} style={{ marginTop: 16 }}>Limpiar filtros</button>
            </div>
          ) : (
            <div className="catalog-page__grid">
              {filtered.map(p => <ProductCard key={p.id} product={p} />)}
            </div>
          )}
        </div>
      </div>
    </>
  );
};
