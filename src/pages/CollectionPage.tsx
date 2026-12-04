import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useParams, Link } from 'react-router-dom';
import { getProductsByCollection, getCollectionBySlug, getStoreConfig } from '../lib/queries';
import { getImageUrl, supabase } from '../lib/supabase';
import { ProductCard } from '../components/ProductCard';
import type { Product, Collection } from '../types';
import { Seo } from '../components/Seo';
import { buildCollectionSemantic } from '../lib/useSemantic';
import { collectionPath } from '../lib/seoRules';
import { NotFoundPage } from './NotFoundPage';
import { pickFeatured } from '../lib/featured';
import './CollectionPage.css';

export const CollectionPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const [products, setProducts] = useState<Product[]>([]);
  const [related, setRelated] = useState<Product[]>([]);
  const [collection, setCollection] = useState<Collection | null>(null);
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<Record<string, string>>({});

  useEffect(() => {
    getStoreConfig().then(setConfig);

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type === 'ADMIN_PREVIEW_UPDATE') {
        const payload = event.data.payload;
        setConfig(prev => ({ ...prev, ...payload }));
        
        if (payload._collections) {
          try {
            const cols = JSON.parse(payload._collections);
            const myCol = cols.find((c: any) => c.slug === slug);
            if (myCol) setCollection(myCol);
          } catch {}
        }
      }
    };
    window.addEventListener('message', handleMessage);

    const channel = supabase.channel('collection_config_changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'store_config' }, () => {
        getStoreConfig().then(setConfig);
      })
      .subscribe();

    return () => {
      window.removeEventListener('message', handleMessage);
      supabase.removeChannel(channel);
    };
  }, [slug]);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    
    const fetchRelatedAndProducts = async () => {
      // Todos los productos del tipo (en venta primero; agotados al final con su etiqueta)
      const [prods, col] = await Promise.all([
        getProductsByCollection(slug, { includeOutOfStock: true }),
        getCollectionBySlug(slug)
      ]);
      
      const finalCol = col || (prods.length > 0 ? prods[0].collection : null);
      
      setProducts(prods);
      setCollection(finalCol);

      // Destacados: los que marcaste en el admin para esta colección (REL_<colección>) y, si faltan, al azar
      // entre los de este tipo que están en venta. Nunca se lleva todos: deja la mayoría en la lista de abajo.
      const pinTags = [...new Set([slug, finalCol?.slug, finalCol?.id].filter(Boolean).map(k => `REL_${k}`))];
      const { data } = await supabase
        .from('products')
        .select('*, collection:collections!category(id,name,slug)')
        .overlaps('tags', pinTags)
        .eq('in_stock', true);
      const pinned = data ?? [];
      const pool = [...pinned, ...prods.filter(p => !pinned.some(x => x.id === p.id))];
      const available = prods.filter(p => p.in_stock).length;
      const limit = Math.min(4, Math.max(pinned.length, Math.floor(available / 2)));
      setRelated(limit > 0 ? pickFeatured(pool, { pinnedTags: pinTags, limit }) : []);
      setLoading(false);
    };

    fetchRelatedAndProducts();

    const productChannel = supabase.channel(`collection_products_${slug}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'products' }, () => {
        fetchRelatedAndProducts();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(productChannel);
    };
  }, [slug]);

  // La misma colección se puede abrir con varias direcciones (por su nombre, p. ej.
  // /coleccion/cremas-faciales, o por su slug real, /coleccion/cremas-serums).
  // El encabezado configurado en el admin debe ser el mismo en todas: se busca
  // bajo qué identificador se guardó y se usa ése.
  const blockId = (() => {
    const nameSlug = (collection?.name || '').toLowerCase().trim().replace(/\s+/g, '-');
    const candidates = [nameSlug, slug, collection?.slug, collection?.id].filter(Boolean) as string[];
    const keys = Object.keys(config);
    return candidates.find(id => keys.some(k => k.startsWith(`col_${id}_hero_`))) ?? slug;
  })();

  if (!loading && !collection) return <NotFoundPage />;
  
  const bgImg = config[`col_${blockId}_hero_img`] 
    ? getImageUrl(config[`col_${blockId}_hero_img`], { width: 1920, quality: 80 }) 
    : collection?.image_url 
      ? getImageUrl(collection.image_url, { width: 1920, quality: 80 }) 
      : undefined;

  const bgX = config[`col_${blockId}_hero_img_x`] || '0';
  const bgY = config[`col_${blockId}_hero_img_y`] || '0';
  const bgScale = config[`col_${blockId}_hero_img_scale`] || '1';
  const cardX = config[`col_${blockId}_hero_card_x`] || '0';
  const cardY = config[`col_${blockId}_hero_card_y`] || '0';
  const cardScale = config[`col_${blockId}_hero_card_scale`] ? parseInt(config[`col_${blockId}_hero_card_scale`]) / 100 : 1;

  const catTitle = config[`col_${blockId}_hero_title`] || collection?.name || (slug?.toUpperCase().replace(/-/g, ' '));
  const catSub = config[`col_${blockId}_hero_subtitle`] || collection?.description;

  const showCard = !(config[`col_${blockId}_hero_title`] === '' && config[`col_${blockId}_hero_subtitle`] === '');
  const semantic = buildCollectionSemantic({
    name: collection?.name || catTitle || 'Colección',
    slug: slug || '',
    description: collection?.description || catSub,
    products,
  });

  return (
    <div className="collection-page" style={{ paddingTop: 'var(--nav-h)' }}>
      <Seo
        title={semantic.title}
        description={semantic.description}
        path={collectionPath(collection ?? { slug })}
        image={collection?.image_url ? getImageUrl(collection.image_url) : semantic.ogImage}
      />
      <Helmet>
        <meta name="keywords" content={semantic.keywords} />
        {semantic.schemas.map((schema, index) => (
          <script key={index} type="application/ld+json">{JSON.stringify(schema)}</script>
        ))}
      </Helmet>
      {/* Sin título visible (oculto desde el admin): la página conserva su H1 para Google */}
      {!(showCard && config[`col_${blockId}_hero_title`] !== '') && (
        <h1 className="sr-only">{collection?.name || catTitle} originales en México</h1>
      )}
      {/* Banner */}
      <div 
        className="collection-page__banner"
      >
        {bgImg && (
          <img 
            src={bgImg} 
            alt="Hero Background" 
            className="collection-page__bg-img"
            style={{ 
              transform: `translate(${bgX}px, ${bgY}px) scale(${bgScale})`
            } as React.CSSProperties} 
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
              {loading ? '...' : `${products.length} PRODUCTOS · ${products.filter(p => p.in_stock).length} DISPONIBLES`}
            </p>
          </div>
        )}
      </div>

      {related.length > 0 && (
        <section className="collection-featured" aria-labelledby="col-featured-title">
          <div className="page-width">
            <header className="collection-featured__head">
              <span className="collection-featured__eyebrow">Selección Divina</span>
              <h2 id="col-featured-title" className="collection-featured__title">Destacados de {collection?.name ?? 'esta colección'}</h2>
            </header>
            <div className="collection-featured__grid">
              {related.map(p => <ProductCard key={p.id} product={p} featured={true} />)}
            </div>
          </div>
        </section>
      )}

      {/* Products */}
      <div className="page-width section" style={{ paddingTop: 10 }}>
        <nav className="collection-page__breadcrumb" aria-label="Breadcrumb">
          <Link to="/">Inicio</Link>
          <span>/</span>
          <span>{collection?.name ?? slug}</span>
        </nav>

        {loading ? (
          <div className="collection-page__grid">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="skeleton" style={{ height: 340, borderRadius: 20 }} />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="collection-page__empty" style={{ padding: '60px 0', borderTop: '1px solid rgba(255,255,255,0.05)' }}>
            <p className="muted-text">Aún no hay productos generales en esta categoría.</p>
            {related.length === 0 && (
              <Link to="/catalogo" className="btn btn-lime" style={{ marginTop: 20 }}>Ver todo el catálogo</Link>
            )}
          </div>
        ) : (
          <div className="collection-page__grid">
            {products
              .filter(p => !related.find(r => r.id === p.id))
              .map(p => <ProductCard key={p.id} product={p} />)
            }
          </div>
        )}
      </div>
    </div>
  );
};
