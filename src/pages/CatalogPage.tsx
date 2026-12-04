import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { getCatalog, getStoreConfig } from '../lib/queries';
import { getImageUrl, supabase } from '../lib/supabase';
import { ProductCard } from '../components/ProductCard';
import type { Product } from '../types';
import './CatalogPage.css';
import './CollectionPage.css';

const SITE_URL = 'https://www.divinastore.com.mx';

export const CatalogPage: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState('');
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

  const filtered = products.filter(p =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    (p.brand ?? '').toLowerCase().includes(search.toLowerCase())
  );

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

        <div className="page-width section-sm">
          <div className="catalog-page__search">
            <input
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Buscar por nombre o marca..."
              className="input-dark catalog-page__search-input"
              aria-label="Buscar productos en Divina Store MX"
            />
            <span className="catalog-page__search-count muted-text">
              {filtered.length} productos · {filtered.filter(p => p.in_stock).length} disponibles
            </span>
          </div>

          {loading ? (
            <div className="catalog-page__grid">
              {Array.from({ length: 8 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ height: 340, borderRadius: 20 }} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="catalog-page__empty">
              <p>No se encontraron productos para "{search}"</p>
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
