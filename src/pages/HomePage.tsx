import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { HeroSection, type HeroProductSlide } from '../sections/HeroSection';
import { socialLinks } from '../components/SocialIcons';
import { CategoriesSection } from '../sections/CategoriesSection';
import { ProductListSection } from '../sections/ProductListSection';
import { getCatalog, getCollections, getStoreConfig } from '../lib/queries';
import { pickFeatured, shuffle } from '../lib/featured';
import { supabase } from '../lib/supabase';
import type { Product, Collection } from '../types';
import { Seo } from '../components/Seo';
import { HOME_TITLE, HOME_DESCRIPTION } from '../lib/seoRules';
import { readCachedStoreConfig } from '../lib/storeBoot';

// Orden por defecto si no hay nada guardado en Supabase
const DEFAULT_ORDER = ['home-hero', 'home-best-sellers', 'home-segmentos'];
const HOME_SECTIONS = ['home-hero', 'home-best-sellers', 'home-segmentos'];

/** Lee home_layout_order y devuelve el orden normalizado (o null si no hay). */
function parseOrder(cfg: Record<string, string> | null): string[] | null {
  if (!cfg?.home_layout_order) return null;
  const normalized = cfg.home_layout_order.split(',').filter(Boolean).map(p => {
    if (p === 'hero') return 'home-hero';
    if (p === 'products') return 'home-best-sellers';
    if (p === 'categories') return 'home-segmentos';
    return p;
  }).filter(p => HOME_SECTIONS.includes(p));
  return normalized.length > 0 ? normalized : null;
}

export const HomePage: React.FC = () => {
  const [products, setProducts] = useState<Product[]>([]);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  // Arranca con la copia local para que el hero y el orden no cambien al llegar la red.
  const [config, setConfig] = useState<Record<string, string>>(() => readCachedStoreConfig() ?? {});
  const [sectionOrder, setSectionOrder] = useState<string[]>(() => parseOrder(readCachedStoreConfig()) ?? DEFAULT_ORDER);

  useEffect(() => {
    // Destacados: los que marcaste con "Home" (TOP_HOME) primero; si faltan, al azar uno por tipo de producto
    getCatalog().then(all => {
      setCatalog(all);
      setProducts(pickFeatured(all, { pinnedTags: ['TOP_HOME'], limit: 8 }));
    });
    getCollections().then(setCollections);
    getStoreConfig().then(cfg => {
      if (!Object.keys(cfg).length) return; // sin red: conserva la copia local
      setConfig(cfg);
      applyOrder(cfg);
    });

    // postMessage desde AdminConfig (preview en tiempo real)
    const handler = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === 'ADMIN_PREVIEW_UPDATE') {
        const payload = e.data.payload as Record<string, string>;
        if (!payload || typeof payload !== 'object') return;
        setConfig(prev => {
          const next = { ...prev, ...payload };
          if (payload.home_layout_order) applyOrder(next);
          return next;
        });
      }
    };
    window.addEventListener('message', handler);

    // Supabase realtime — cualquier cambio en store_config
    const channel = supabase
      .channel('home-config-live')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'store_config' },
        async () => {
          const fresh = await getStoreConfig();
          setConfig(fresh);
          applyOrder(fresh);
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener('message', handler);
      void supabase.removeChannel(channel);
    };
  }, []);

  const applyOrder = (cfg: Record<string, string>) => {
    const order = parseOrder(cfg);
    if (order) setSectionOrder(order);
  };

  // ── Carrusel de la tarjeta del hero (Admin → Inicio → Hero → Carrusel de la tarjeta) ──
  // Recién llegados: los 4 que elijas; si no eliges, los últimos 4 agregados (en venta y con foto).
  // Recomendaciones: las 4 que elijas; si no, los destacados del Home (TOP_HOME) y al azar por tipo.
  // Al azar una sola vez por visita (no cambia mientras navegas o editas en el admin)
  const autoReco = useMemo(
    () => pickFeatured(shuffle(catalog.filter(p => p.in_stock && p.image_url)), { pinnedTags: ['TOP_HOME'], limit: 8 }),
    [catalog],
  );
  const heroSlides = useMemo<HeroProductSlide[]>(() => {
    if (config.hero_carousel === '0' || !catalog.length) return [];
    const ok = catalog.filter(p => p.in_stock && p.image_url);
    const byIds = (raw?: string) => (raw || '').split(',').map(x => x.trim()).filter(Boolean)
      .map(id => ok.find(p => p.id === id)).filter((p): p is Product => Boolean(p));
    const fill = (picked: Product[], pool: Product[]) => {
      const out = [...picked];
      for (const p of pool) { if (out.length >= 4) break; if (!out.some(x => x.id === p.id)) out.push(p); }
      return out.slice(0, 4);
    };
    const latest = [...ok].sort((a, b) => String((b as { created_at?: string }).created_at || '').localeCompare(String((a as { created_at?: string }).created_at || '')));
    const out: HeroProductSlide[] = [];
    if (config.hero_new_on !== '0') {
      const items = fill(byIds(config.hero_new_ids), latest);
      if (items.length >= 2) out.push({
        key: 'new', eyebrow: config.hero_new_eyebrow || 'RECIÉN LLEGADOS',
        title: config.hero_new_title || 'Nuevos productos',
        text: config.hero_new_text ?? 'Lo último que llegó a Divina, 100% original.',
        link: { to: '/catalogo?orden=nuevos', label: 'Ver novedades' }, products: items,
      });
    }
    if (config.hero_reco_on !== '0') {
      const auto = autoReco;
      const items = fill(byIds(config.hero_reco_ids), auto.filter(p => !out[0]?.products.some(x => x.id === p.id)).concat(auto));
      if (items.length >= 2) out.push({
        key: 'reco', eyebrow: config.hero_reco_eyebrow || 'TE RECOMENDAMOS',
        title: config.hero_reco_title || 'Recomendaciones Divina',
        text: config.hero_reco_text ?? 'Favoritos para armar tu rutina.',
        link: { to: '/catalogo', label: 'Ver catálogo' }, products: items,
      });
    }
    return out;
  }, [catalog, config, autoReco]);

  const catConfigs: Record<string, string> = {};
  Object.keys(config).forEach(k => {
    if (k.startsWith('cat_subtitle_')) catConfigs[k] = config[k];
  });

  // Mapa de sección → componente
  const sectionMap: Record<string, React.ReactNode> = {
    'home-hero': (
      <HeroSection
        key="hero"
        imageUrl={config.hero_image_url || undefined}
        title={config.hero_title || undefined}
        subtitle={config.hero_subtitle || undefined}
        btn1={config.hero_btn1 || undefined}
        btn2={config.hero_btn2 || undefined}
        socials={socialLinks(config)}
        slides={heroSlides}
        interval={Number(config.hero_carousel_interval) || 6}
      />
    ),
    'home-segmentos': (
      <CategoriesSection
        key="categories"
        collections={collections}
        catConfigs={catConfigs}
      />
    ),
    'home-best-sellers': (
      <ProductListSection
        key="products"
        products={products}
        featured={true}
        title={
          <div className="product-list-section__header">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <h2 className="product-list-section__title">
                Nuestros Productos <span className="lime-text">más Vendidos.</span>
              </h2>
              <p className="muted-text" style={{ fontSize: '14px', letterSpacing: '0.05em' }}>
                Selección exclusiva de los artículos más recomendados por nuestros expertos.
              </p>
            </div>
            <Link to="/catalogo" className="btn btn-outline product-list-section__cta" style={{ borderRadius: '100px', fontSize: '11px', padding: '10px 24px', letterSpacing: '0.1em' }}>
              VER TODO EL CATÁLOGO
            </Link>
          </div>
        }
      />
    ),
  };

  return (
    <>
      <Seo
        title={HOME_TITLE}
        description={HOME_DESCRIPTION}
        path="/"
      />
      {sectionOrder.map(id => sectionMap[id] ?? null)}
    </>
  );
};
