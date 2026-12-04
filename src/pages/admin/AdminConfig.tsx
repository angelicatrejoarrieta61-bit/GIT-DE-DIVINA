import React, { useEffect, useMemo, useState, useRef } from 'react';
import { FOOTER_DEFAULTS } from '../../components/Footer';
import { buildPageBackground, hexLuminance, isHexColor, type PageBgMode } from '../../lib/storeBoot';
// AdminConfig v1.5 - Optimized Master Product Logic
import { Navigate, useSearchParams } from 'react-router-dom';
import { AssetUploader } from '../../components/AssetUploader';
import { ImageUploaderModal } from '../../components/ImageUploaderModal';
import { getStoreConfig, getCollections, getProducts, getAdminProducts, updateProduct, createProduct, deleteProduct } from '../../lib/queries';
import { supabase, getImageUrl } from '../../lib/supabase';
import type { Collection, Product } from '../../types';
import type { SectionBlock } from '../../sections/DynamicSections';
import { ADMIN_PATCH_EVENT, type AdminPatchDetail, type CustomSection } from './AdminLayout';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Image as ImageIcon, LayoutGrid, PanelBottom, Star, type LucideIcon } from 'lucide-react';

/** Bloques del Inicio (orden en store_config.home_layout_order). Panel y pestañas en esta misma pantalla. */
const HOME_PARTS = ['home-hero', 'home-best-sellers', 'home-segmentos', 'home-footer'] as const;
const HOME_INFO: Record<string, { label: string; hint: string; icon: LucideIcon }> = {
  'home-hero': { label: 'Hero', hint: 'Imagen principal y tarjeta de cristal', icon: ImageIcon },
  'home-segmentos': { label: 'Segmentos', hint: 'Categorías con foto', icon: LayoutGrid },
  'home-best-sellers': { label: 'Productos', hint: 'Más vendidos (etiqueta TOP_HOME)', icon: Star },
  'home-footer': { label: 'Footer', hint: 'Newsletter, enlaces y redes', icon: PanelBottom },
};
const LEGACY_HOME: Record<string, string> = { hero: 'home-hero', products: 'home-best-sellers', categories: 'home-segmentos', footer: 'home-footer' };
function homeOrderOf(value?: string): string[] {
  const list = String(value || '').split(',').filter(Boolean).map((p) => LEGACY_HOME[p] ?? p).filter((p) => (HOME_PARTS as readonly string[]).includes(p));
  HOME_PARTS.forEach((d) => { if (!list.includes(d)) list.push(d); });
  return [...new Set(list)];
}
import './AdminConfig.css';

const DEFAULT_FROST = {
  title: 'Nuestro <span class="lime-text">Catálogo</span> de Productos',
  subtitle: 'Explora artículos seleccionados que harán visibles mejoras en tu rostro y belleza.',
  promoText: '🏷️ AHORRA 25% · DESCUENTO AUTOMÁTICO EN COMPRAS MAYORES DE $2,500 MXN',
  cards: [
    { id: 1, emoji: '✨', badge: 'NUEVO', title: 'Línea ISDIN Fusion Magic', txt: 'Color y sin color' },
    { id: 2, emoji: '💧', badge: 'TOP VENTAS', title: 'Ácido Hialurónico', txt: 'Hidratación profunda' },
    { id: 3, emoji: '☀️', badge: 'ESENCIAL', title: 'Fotoprotectores Solares', txt: 'Protección total FPS 50+' },
    { id: 4, emoji: '✂️', badge: 'EXCLUSIVO', title: 'Grooming Premium', txt: 'Cuidado masculino profesional' },
  ],
};

const FONTS = [
  'Francois One', 'Barlow Semi Condensed', 'Catamaran', 'Inter', 'Montserrat',
  'Playfair Display', 'Cinzel', 'Roboto', 'Lora', 'Oswald',
  'Poppins', 'Raleway', 'Outfit', 'Space Grotesk', 'Bebas Neue',
  'Nunito', 'Merriweather', 'Work Sans', 'Rubik', 'Noto Sans',
  'DM Sans', 'Syne', 'Manrope', 'Lato', 'Cormorant Garamond'
].sort();

interface HeaderLink {
  label: string;
  path: string;
}

const DEFAULT_HEADER_LINKS: HeaderLink[] = [
  { label: 'INICIO', path: '/' },
  { label: 'CREMAS FACIALES', path: '/coleccion/cremas-faciales' },
  { label: 'LIMPIADORES', path: '/coleccion/limpiadores' },
  { label: 'FOTOPROTECTORES', path: '/coleccion/fotoprotectores' },
  { label: 'GROOMING', path: '/coleccion/grooming' },
  { label: 'CATÁLOGO', path: '/catalogo' },
  { label: 'QUIÉNES SOMOS', path: '/quienes-somos' },
  { label: 'CONTACTO', path: '/contacto' }
];

const DEFAULT_HOME_BLOCKS: SectionBlock[] = [
  {
    id: 'home-block-1',
    type: 'text_center',
    title: 'Belleza con <span class="lime-text">resultados reales</span>',
    content: 'Edita este bloque desde Admin > Editor Visual.',
    buttonText: 'Ver catálogo',
    buttonLink: '/catalogo',
    showButton: true,
    paddingY: 40,
    borderRadius: 0,
  },
];

const SectionProductsConfig = ({ products, collections, onSave }: { products: Product[], collections: Collection[], onSave: (items: Product[]) => void }) => {
  const [items, setItems] = useState<Product[]>([]);
  const [savingItem, setSavingItem] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [editingImages, setEditingImages] = useState<Product | null>(null);

  useEffect(() => {
    setItems([...products]);
  }, [products]);

  const updateItem = (id: string, key: keyof Product, val: any) => {
    setItems(prev => prev.map(p => p.id === id ? { ...p, [key]: val } : p));
  };

  const updateItemAndSave = async (id: string, key: keyof Product, val: any) => {
    let finalVal = val;
    let updates: Partial<Product> = {};

    if (key === 'stock') {
      finalVal = Number(val);
      updates = { stock: finalVal, in_stock: finalVal > 0 };
    } else if (key === 'price' || key === 'compare_price') {
      finalVal = val ? Number(val) : null;
      updates = { [key]: finalVal };
    } else if (key === 'category') {
      finalVal = val === '' ? null : val;
      updates = { [key]: finalVal };
    } else {
      updates = { [key]: finalVal };
    }

    setItems(prev => prev.map(p => p.id === id ? { ...p, ...updates } : p));
    setSavingItem(id);
    await updateProduct(id, updates);
    setSavingItem(null);
  };

  const handleAddProduct = async () => {
    const name = window.prompt('Nombre del nuevo producto:');
    if (!name) return;
    const slug = name.toLowerCase().replace(/ /g, '-').replace(/[^\w-]+/g, '');
    const newProd: Partial<Product> = {
      name,
      slug,
      price: 0,
      stock: 2,
      in_stock: true,
      brand: 'DIVINA',
      image_status: 'pending'
    };
    const created = await createProduct(newProd);
    if (created) {
      setItems(prev => [created, ...prev]);
      alert('Producto creado. Ahora puedes editar sus detalles.');
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`¿Seguro que deseas eliminar "${name}"? Esta acción no se puede deshacer.`)) return;
    const ok = await deleteProduct(id);
    if (ok) {
      setItems(prev => prev.filter(p => p.id !== id));
      alert('Producto eliminado.');
    }
  };

  const handleSave = async () => {
    setSavingItem('all');
    try {
      for (const item of items) {
        const original = products.find(p => p.id === item.id);
        const currentStock = item.stock ?? (item.in_stock ? 2 : 0);
        const stockNum = Number(currentStock);
        const inStock = stockNum > 0;
        const cat = item.category === '' ? null : item.category;

        const hasChanged = 
          item.name !== original?.name ||
          item.brand !== original?.brand ||
          Number(item.price) !== original?.price ||
          (item.compare_price ? Number(item.compare_price) : null) !== original?.compare_price ||
          item.sku !== original?.sku ||
          inStock !== original?.in_stock ||
          stockNum !== original?.stock ||
          cat !== original?.category ||
          item.description !== original?.description ||
          JSON.stringify(item.tags) !== JSON.stringify(original?.tags);

        if (hasChanged) {
          console.log(`Saving changes for ${item.name}...`);
          await updateProduct(item.id, {
            name: item.name,
            brand: item.brand,
            price: Number(item.price) || 0,
            compare_price: item.compare_price ? Number(item.compare_price) : null,
            sku: item.sku,
            stock: stockNum,
            in_stock: inStock,
            category: cat,
            description: item.description,
            tags: Array.isArray(item.tags) ? item.tags : (typeof item.tags === 'string' ? (item.tags as string).split(',').map(t => t.trim()).filter(Boolean) : [])
          });
        }
      }
      onSave(items.map(item => {
        const st = Number(item.stock ?? (item.in_stock ? 2 : 0));
        return {...item, stock: st, in_stock: st > 0, category: item.category === '' ? null : item.category};
      }));
      alert('¡Todos los cambios han sido guardados!');
    } catch (err) {
      console.error(err);
      alert('Ocurrió un error al guardar.');
    } finally {
      setSavingItem(null);
    }
  };

  const filtered = items.filter(p => 
    p.name.toLowerCase().includes(search.toLowerCase()) || 
    (p.brand || '').toLowerCase().includes(search.toLowerCase()) ||
    (p.sku || '').toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="products-config-table">
      <div style={{ marginBottom: 20, display: 'flex', gap: 12, alignItems: 'center' }}>
        <input 
          type="text" 
          className="input-dark" 
          placeholder="🔍 Filtrar por SKU, nombre, marca..." 
          value={search} 
          onChange={e => setSearch(e.target.value)}
          style={{ flex: 1, height: '40px' }}
        />
        <button onClick={handleAddProduct} className="btn btn-outline" style={{ padding: '0 20px', height: '40px', fontSize: '12px' }}>
          + AÑADIR PRODUCTO
        </button>
        <button onClick={handleSave} className="btn btn--primary" disabled={savingItem === 'all'} style={{ padding: '0 32px', height: '40px', fontSize: '12px', fontWeight: 'bold' }}>
          {savingItem === 'all' ? 'GUARDANDO...' : 'FORZAR GUARDADO TOTAL'}
        </button>
      </div>

      <div style={{ overflowX: 'auto', background: 'rgba(255,255,255,0.01)', borderRadius: 16, border: '1px solid rgba(255,255,255,0.06)', maxHeight: '75vh', overflowY: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
          <thead style={{ position: 'sticky', top: 0, zIndex: 10 }}>
            <tr style={{ background: '#080808', textAlign: 'left' }}>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>IMG</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>ID / SKU</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>STOCK</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>MARCA</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>NOMBRE / TÍTULO</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>DESCRIPCIÓN</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>COLECCIÓN</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)', textAlign: 'center' }}>⭐</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>PRECIO</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>OFERTA</th>
              <th style={{ padding: '12px', borderBottom: '1px solid rgba(255,255,255,0.1)' }}>ACCIONES</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map(p => (
              <tr key={p.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: p.in_stock ? 'transparent' : 'rgba(255,0,0,0.03)', opacity: savingItem === p.id ? 0.5 : 1 }}>
                <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                  <button 
                    onClick={() => setEditingImages(p)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4, position: 'relative' }}
                    title="Gestionar imágenes"
                  >
                    <div style={{ width: 32, height: 32, borderRadius: 6, overflow: 'hidden', background: '#111', border: '1px solid rgba(255,255,255,0.1)' }}>
                      {p.image_url ? <img src={getImageUrl(p.image_url)} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span style={{ fontSize: 14 }}>📷</span>}
                    </div>
                  </button>
                </td>
                <td style={{ padding: '4px 8px', width: '120px' }}>
                  <p style={{ fontSize: 9, color: '#666', margin: 0 }}>ID: {p.id.slice(0,8)}</p>
                  <input type="text" value={p.sku || ''} onChange={e => updateItem(p.id, 'sku', e.target.value)} onBlur={e => updateItemAndSave(p.id, 'sku', e.target.value)} className="td-input" placeholder="SKU" style={{ marginTop: 2 }} />
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                  <input type="number" min="0" value={p.stock ?? (p.in_stock ? 2 : 0)} 
                    onChange={e => updateItem(p.id, 'stock', e.target.value)} 
                    onBlur={e => updateItemAndSave(p.id, 'stock', e.target.value)} 
                    className="td-input" style={{ width: 44, textAlign: 'center' }} title="Al guardar, si es > 0 se mostrará en la tienda" />
                </td>
                <td style={{ padding: '4px 8px', width: '90px' }}>
                  <input type="text" value={p.brand || ''} onChange={e => updateItem(p.id, 'brand', e.target.value)} onBlur={e => updateItemAndSave(p.id, 'brand', e.target.value)} className="td-input" />
                </td>
                <td style={{ padding: '4px 8px' }}>
                  <input type="text" value={p.name} onChange={e => updateItem(p.id, 'name', e.target.value)} onBlur={e => updateItemAndSave(p.id, 'name', e.target.value)} className="td-input" style={{ fontWeight: '600' }} />
                </td>
                <td style={{ padding: '4px 8px', width: '200px' }}>
                  <textarea value={p.description || ''} onChange={e => updateItem(p.id, 'description', e.target.value)} onBlur={e => updateItemAndSave(p.id, 'description', e.target.value)} className="td-input" style={{ height: '32px', resize: 'vertical', fontSize: '10px' }} placeholder="Descripción..." />
                </td>
                <td style={{ padding: '4px 8px', width: '130px' }}>
                  <select value={p.category || ''} onChange={e => updateItemAndSave(p.id, 'category', e.target.value)} className="td-input" style={{ background: '#111' }}>
                    <option value="">Sin colección</option>
                    {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                  <input 
                    type="checkbox" 
                    title="Destacado en inicio (TOP_HOME)"
                    checked={p.tags?.includes('TOP_HOME') ?? false} 
                    onChange={async () => {
                      const on = p.tags?.includes('TOP_HOME');
                      const newTags = on ? (p.tags || []).filter(x => x !== 'TOP_HOME') : [...(p.tags || []), 'TOP_HOME'];
                      setSavingItem(p.id);
                      await updateProduct(p.id, { tags: newTags });
                      setItems(prev => prev.map(x => x.id === p.id ? { ...x, tags: newTags } : x));
                      setSavingItem(null);
                    }} 
                    style={{ cursor: 'pointer', accentColor: 'var(--c-lime)' }}
                  />
                </td>
                <td style={{ padding: '4px 8px', width: '80px' }}>
                  <input type="number" value={p.price} onChange={e => updateItem(p.id, 'price', e.target.value)} onBlur={e => updateItemAndSave(p.id, 'price', e.target.value)} className="td-input" style={{ color: 'var(--c-lime)', fontWeight: 'bold' }} />
                </td>
                <td style={{ padding: '4px 8px', width: '80px' }}>
                  <input type="number" value={p.compare_price || ''} onChange={e => updateItem(p.id, 'compare_price', e.target.value)} onBlur={e => updateItemAndSave(p.id, 'compare_price', e.target.value)} className="td-input" style={{ color: '#888', textDecoration: 'line-through' }} />
                </td>
                <td style={{ padding: '4px 8px', textAlign: 'center' }}>
                  <button onClick={() => handleDelete(p.id, p.name)} style={{ background: 'none', border: 'none', color: '#ff6b6b', cursor: 'pointer', fontSize: 16 }} title="Eliminar producto">🗑️</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editingImages && (
        <ImageUploaderModal 
          product={editingImages} 
          onClose={() => setEditingImages(null)} 
          onSuccess={async (urls) => {
            const main = urls[0] || null;
            await updateProduct(editingImages.id, { images: urls, image_url: main || undefined });
            setItems(prev => prev.map(p => p.id === editingImages.id ? { ...p, images: urls, image_url: main || p.image_url } : p));
            setEditingImages(null);
            alert('Galería actualizada correctamente.');
          }}
        />
      )}
    </div>
  );
};

const Sl = ({ label, cfg, min, max, step, configs, updateConfig }: any) => (
  <div>
    <label style={{ fontSize: 12, fontWeight: 700, display: 'block', marginBottom: 6 }}>{label}: {configs[cfg] || 0}</label>
    <input type="range" min={min} max={max} step={step || 1} value={configs[cfg] || 0}
      onChange={e => updateConfig(cfg, e.target.value)} style={{ width: '100%', accentColor: 'var(--c-lime)' }} />
  </div>
);

/** Fondos listos con la paleta de marca (verde profundo, salvia, carbón). */
const PAGE_BG_PRESETS: { name: string; mode: PageBgMode; c1: string; c2?: string; c3?: string }[] = [
  { name: 'Negro original', mode: 'default', c1: '#000000' },
  { name: 'Verde profundo', mode: 'solid', c1: '#12261f' },
  { name: 'Carbón', mode: 'solid', c1: '#1c1e20' },
  { name: 'Verde → negro', mode: 'gradient', c1: '#1c352d', c2: '#000000' },
  { name: 'Carbón → negro', mode: 'gradient', c1: '#2b2d30', c2: '#000000' },
  { name: 'Verde · carbón · negro', mode: 'gradient', c1: '#1c352d', c2: '#1c1e20', c3: '#000000' },
];

export const AdminConfig: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [configs, setConfigs] = useState<Record<string, string>>({});
  const [collections, setCollections] = useState<Collection[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [adminProducts, setAdminProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<'global' | 'hero' | 'secciones' | 'editor' | 'cols' | 'pages'>('global');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  const [frost, setFrost] = useState(DEFAULT_FROST);
  const [homeBlocks, setHomeBlocks] = useState<SectionBlock[]>(DEFAULT_HOME_BLOCKS);
  const [customSections, setCustomSections] = useState<CustomSection[]>([]);
  const [headerLinks, setHeaderLinks] = useState<HeaderLink[]>(DEFAULT_HEADER_LINKS);
  const [previewDevice, setPreviewDevice] = useState<'mobile' | 'tablet' | 'desktop'>('desktop');
  const [showPreview, setShowPreview] = useState(false);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stateRef = useRef({ configs, frost, homeBlocks, headerLinks, collections });

  useEffect(() => { loadData(); }, []);

  // ── Guardado seguro ───────────────────────────────────────────────
  // baselineRef = lo que hay en la base según esta pantalla. Solo se guardan
  // las llaves que el usuario cambió AQUÍ. Antes se reescribía toda la
  // configuración, y una pestaña vieja del admin (o un guardado antes de terminar
  // de cargar) regresaba imágenes y textos a valores anteriores.
  const baselineRef = useRef<Record<string, string> | null>(null);
  const JSON_KEYS = ['frost_cards_data', 'home_sections', 'header_links'];

  const buildUpdates = (cfg: Record<string, string>, frst: any, hBlocks: any, hLinks: any) => {
    const base = baselineRef.current;
    if (!base) return []; // aún no termina de cargar: no se guarda nada
    const updates = Object.entries(cfg)
      .filter(([k, v]) =>
        v !== undefined &&
        v !== null &&
        String(v) !== 'undefined' &&
        !JSON_KEYS.includes(k) &&
        !String(v).startsWith('data:') &&
        String(v) !== base[k]
      )
      .map(([key, value]) => ({ key, value: String(value) }));
    const json: Record<string, string> = {
      frost_cards_data: JSON.stringify(frst),
      home_sections: JSON.stringify(hBlocks),
      header_links: JSON.stringify(hLinks),
    };
    for (const key of JSON_KEYS) if (json[key] !== base[key]) updates.push({ key, value: json[key] });
    return updates;
  };

  // Los guardados van en fila, uno tras otro: así una petición lenta nunca
  // llega después de una más nueva y la pisa.
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  const saveConfigBulk = (cfg: Record<string, string>, frst: any, hBlocks: any, hLinks: any): Promise<string | null> => {
    const run = async (): Promise<string | null> => {
      const updates = buildUpdates(cfg, frst, hBlocks, hLinks);
      if (updates.length === 0) return null;
      const { error } = await supabase.from('store_config').upsert(updates, { onConflict: 'key' });
      if (error) { console.error('Save error:', error); return error.message; }
      if (baselineRef.current) for (const u of updates) baselineRef.current[u.key] = u.value;
      return null;
    };
    const next = saveQueueRef.current.then(run, run);
    saveQueueRef.current = next;
    return next;
  };

  const syncTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    stateRef.current = { configs, frost, homeBlocks, headerLinks, collections };
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({
        type: 'ADMIN_PREVIEW_UPDATE',
        payload: {
          ...configs,
          frost_cards_data: JSON.stringify(frost),
          home_sections: JSON.stringify(homeBlocks),
          header_links: JSON.stringify(headerLinks),
          _collections: JSON.stringify(collections)
        }
      }, '*');
    }

    if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    syncTimeoutRef.current = setTimeout(() => {
      void saveConfigBulk(configs, frost, homeBlocks, headerLinks);
    }, 1000);
  }, [configs, frost, homeBlocks, headerLinks, collections]);

  useEffect(() => {
    const handleManualSave = async () => {
      const { configs, frost, homeBlocks, headerLinks } = stateRef.current;
      const error = await saveConfigBulk(configs, frost, homeBlocks, headerLinks);
      if (error) alert('No se pudo guardar: ' + error);
      // Reload iframe once saved fully
      setPreviewRefreshKey(k => k + 1);
    };

    window.addEventListener('admin-manual-save', handleManualSave);
    return () => window.removeEventListener('admin-manual-save', handleManualSave);
  }, []);

  // Al volver a esta pestaña: trae lo que se haya guardado desde otra pestaña o
  // dispositivo. Lo que se esté editando aquí (sin guardar) no se toca.
  useEffect(() => {
    const refresh = async () => {
      if (document.visibilityState !== 'visible' || !baselineRef.current) return;
      await saveQueueRef.current; // primero termina lo que se esté guardando
      const fresh = await getStoreConfig();
      const base = baselineRef.current;
      if (!base || Object.keys(fresh).length === 0) return;
      // Se calcula fuera de setConfigs (sin efectos dentro del actualizador).
      const current = stateRef.current.configs;
      const adopted: Record<string, string> = {};
      for (const [k, v] of Object.entries(fresh)) {
        if (JSON_KEYS.includes(k)) continue;
        const untouched = current[k] === undefined || String(current[k]) === base[k];
        if (untouched && String(current[k]) !== v) adopted[k] = v;
        if (untouched) base[k] = v;
      }
      if (Object.keys(adopted).length) setConfigs((prev) => ({ ...prev, ...adopted }));
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  // Cambios hechos fuera de esta pantalla (menú lateral): se integran al estado
  // para que el guardado automático no los sobrescriba con datos viejos.
  useEffect(() => {
    const onPatch = (e: Event) => {
      const d = (e as CustomEvent<AdminPatchDetail>).detail;
      if (!d) return;
      if (baselineRef.current) {
        Object.assign(baselineRef.current, d.configs ?? {});
        (d.removeKeys ?? []).forEach((k) => { delete baselineRef.current![k]; });
        if (d.headerLinks) baselineRef.current.header_links = JSON.stringify(d.headerLinks);
      }
      if (d.configs || d.removeKeys) {
        setConfigs((prev) => {
          const next = { ...prev, ...(d.configs ?? {}) };
          (d.removeKeys ?? []).forEach((k) => { delete next[k]; });
          return next;
        });
      }
      if (d.headerLinks) setHeaderLinks(d.headerLinks);
      if (d.customSections) setCustomSections(d.customSections);
      if (d.reloadCollections) void getCollections().then(setCollections);
    };
    window.addEventListener(ADMIN_PATCH_EVENT, onPatch);
    return () => window.removeEventListener(ADMIN_PATCH_EVENT, onPatch);
  }, []);

  const loadData = async () => {
    try {
      const [c, col, prods, aProds] = await Promise.all([
        getStoreConfig(), 
        getCollections(), 
        getProducts(300), 
        getAdminProducts()
      ]);
      setConfigs(c);
      // ── Apply saved fonts to Admin document immediately on load ──
      {
        const heading = c.font_heading || 'Francois One';
        const sub     = c.font_sub     || 'Barlow Semi Condensed';
        const body    = c.font_body    || 'Catamaran';
        const fontUrl = `https://fonts.googleapis.com/css2?family=${heading.replace(/ /g,'+')}:wght@400;600;700;800&family=${sub.replace(/ /g,'+')}:wght@300;400;500;600;700&family=${body.replace(/ /g,'+')}:wght@300;400;500;600;700;800&display=swap`;
        let lnk = document.getElementById('admin-dynamic-fonts') as HTMLLinkElement | null;
        if (!lnk) { lnk = document.createElement('link'); lnk.id = 'admin-dynamic-fonts'; lnk.rel = 'stylesheet'; document.head.appendChild(lnk); }
        lnk.href = fontUrl;
        const root = document.documentElement;
        root.style.setProperty('--f-heading', `"${heading}", sans-serif`);
        root.style.setProperty('--f-sub',     `"${sub}", sans-serif`);
        root.style.setProperty('--f-body',    `"${body}", sans-serif`);
      }
      setCollections(col);
      setProducts(prods);
      setAdminProducts(aProds);
      // Valores normalizados; también son la línea base del guardado seguro.
      let nextFrost = stateRef.current.frost;
      let nextBlocks: SectionBlock[] = DEFAULT_HOME_BLOCKS;
      let nextLinks: HeaderLink[] = DEFAULT_HEADER_LINKS;
      if (c.frost_cards_data) {
        try { const p = JSON.parse(c.frost_cards_data); if (p?.cards) nextFrost = { ...DEFAULT_FROST, ...p }; } catch { }
      }
      if (c.home_sections) {
        try {
          const parsed = JSON.parse(c.home_sections);
          if (Array.isArray(parsed)) nextBlocks = parsed;
        } catch { }
      }
      if (c.header_links) {
        try {
          const hl = JSON.parse(c.header_links);
          if (Array.isArray(hl)) nextLinks = hl;
        } catch { }
      }
      setFrost(nextFrost);
      setHomeBlocks(nextBlocks);
      setHeaderLinks(nextLinks);
      // Si la base no tenía estas llaves, no se crean solas con valores por defecto.
      baselineRef.current = {
        ...c,
        frost_cards_data: JSON.stringify(nextFrost),
        home_sections: JSON.stringify(nextBlocks),
        header_links: JSON.stringify(nextLinks),
      };
      if (c.admin_custom_sections) {
        try {
          const parsed = JSON.parse(c.admin_custom_sections);
          if (Array.isArray(parsed)) setCustomSections(parsed);
        } catch { }
      }
      
      if (aProds.length === 0) {
        const { error } = await supabase.from('products').select('*, collection:collections!category(id,name,slug)').limit(1);
        if (error) setLoadError(`Supabase error: ${error.message} - ${error.details || ''}`);
      }

    } catch (err: any) {
      console.error('Error loading admin config data:', err);
      setLoadError(err.message || String(err));
    } finally {
      setLoading(false);
    }
  };

  const updateConfig = async (key: string, value: string) => {
    setConfigs(prev => {
      const next = { ...prev, [key]: value };

      // ── Apply font CSS vars immediately to THIS document (Admin panel) ──
      if (key === 'font_heading' || key === 'font_sub' || key === 'font_body') {
        const heading  = key === 'font_heading' ? value : (next.font_heading  || 'Francois One');
        const sub      = key === 'font_sub'     ? value : (next.font_sub      || 'Barlow Semi Condensed');
        const body     = key === 'font_body'    ? value : (next.font_body     || 'Catamaran');

        // Load fonts into admin document
        const fontUrl = `https://fonts.googleapis.com/css2?family=${heading.replace(/ /g,'+')}:wght@400;600;700;800&family=${sub.replace(/ /g,'+')}:wght@300;400;500;600;700&family=${body.replace(/ /g,'+')}:wght@300;400;500;600;700;800&display=swap`;
        let link = document.getElementById('admin-dynamic-fonts') as HTMLLinkElement | null;
        if (!link) {
          link = document.createElement('link');
          link.id  = 'admin-dynamic-fonts';
          link.rel = 'stylesheet';
          document.head.appendChild(link);
        }
        link.href = fontUrl;

        // Apply CSS variables on admin document root
        const root = document.documentElement;
        root.style.setProperty('--f-heading', `"${heading}", sans-serif`);
        root.style.setProperty('--f-sub',     `"${sub}", sans-serif`);
        root.style.setProperty('--f-body',    `"${body}", sans-serif`);
      }

      return next;
    });
  };

  const saveFrost = async (data: typeof DEFAULT_FROST) => {
    setFrost(data);
  };

  const toggleTop = async (p: Product) => {
    const has = p.tags?.includes('TOP_HOME');
    const newTags = has ? (p.tags || []).filter(t => t !== 'TOP_HOME') : [...(p.tags || []), 'TOP_HOME'];
    setSaving(p.id);
    await supabase.from('products').update({ tags: newTags }).eq('id', p.id);
    setProducts(prev => prev.map(x => x.id === p.id ? { ...x, tags: newTags } : x));
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({ type: 'ADMIN_PREVIEW_RELOAD_PRODUCTS' }, '*');
    }
    setSaving(null);
  };

  const updateColImg = async (id: string, path: string) => {
    if (path.startsWith('data:')) {
      // Just update local state for preview
      setCollections(prev => prev.map(c => c.id === id ? { ...c, image_url: path } : c));
      return;
    }
    await supabase.from('collections').update({ image_url: path }).eq('id', id);
    await loadData();
  };

  const updateColName = async (id: string, name: string) => {
    await supabase.from('collections').update({ name }).eq('id', id);
    await loadData();
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage({ type: 'ADMIN_PREVIEW_RELOAD_PRODUCTS' }, '*');
    }
  };

  const saveHeaderLinks = async (nextLinks: HeaderLink[]) => {
    setHeaderLinks(nextLinks);
  };

  const saveHomeBlocks = async (nextBlocks: SectionBlock[]) => {
    setHomeBlocks(nextBlocks);
  };

  const updateHomeBlock = (id: string, patch: Partial<SectionBlock>) => {
    const next = homeBlocks.map((b) => (b.id === id ? { ...b, ...patch } : b));
    void saveHomeBlocks(next);
  };

  const addHomeBlock = (type: SectionBlock['type']) => {
    const next: SectionBlock[] = [
      ...homeBlocks,
      {
        id: `home-${Date.now()}`,
        type,
        title: type === 'text_center' ? 'Nuevo bloque' : 'Nuevo bloque con imagen',
        content: 'Edita este texto desde el admin.',
        imagePosition: 'left',
        buttonText: 'Botón',
        buttonLink: '/catalogo',
        showButton: true,
        paddingY: 40,
        borderRadius: 0,
      },
    ];
    void saveHomeBlocks(next);
  };

  const removeHomeBlock = (id: string) => {
    const next = homeBlocks.filter((b) => b.id !== id);
    void saveHomeBlocks(next.length ? next : DEFAULT_HOME_BLOCKS);
  };

  const moveHomeBlock = (id: string, direction: -1 | 1) => {
    const idx = homeBlocks.findIndex((b) => b.id === id);
    const target = idx + direction;
    if (idx < 0 || target < 0 || target >= homeBlocks.length) return;
    const next = [...homeBlocks];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    void saveHomeBlocks(next);
  };

  const previewViewport = useMemo(() => {
    if (previewDevice === 'mobile') return { w: 390, h: 844 };
    if (previewDevice === 'tablet') return { w: 820, h: 1024 };
    return { w: 1366, h: 900 };
  }, [previewDevice]);

  if (loading) return <p style={{ padding: 48 }}>Cargando...</p>;
  if (loadError) return <div style={{ padding: 48, color: 'red' }}><h2>Error cargando productos:</h2><p>{loadError}</p></div>;

  const sc = configs.hero_card_scale || '1';
  const featured = products.filter(p => p.tags?.includes('TOP_HOME'));
  const filtered = products.filter(p =>
    p.name.toLowerCase().includes(search.toLowerCase()) ||
    (p.brand || '').toLowerCase().includes(search.toLowerCase())
  );

  const section = searchParams.get('section');
  const part = searchParams.get('part');

  const box = { padding: 10, background: 'rgba(255,255,255,0.03)', borderRadius: 8, border: '1px solid rgba(255,255,255,0.06)' };
  const lbl = { fontSize: 10, fontWeight: 700 as const, display: 'block' as const, marginBottom: 4 };

  const Sl = ({ label, cfg, min, max }: { label: string; cfg: string; min: number; max: number }) => (
    <div>
      <label style={lbl}>{label}: {configs[cfg] || '0'}px</label>
      <input type="range" min={min} max={max} value={configs[cfg] || '0'} onChange={e => updateConfig(cfg, e.target.value)} style={{ width: '100%', accentColor: 'var(--c-lime)' }} />
    </div>
  );

  const renderLivePreview = (title = 'Vista del Sitio (Live)') => (
    <div className="admin-live-preview" style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div className="admin-live-preview__top" style={{ flexShrink: 0 }}>
        <p className="admin-live-preview__label">{title}</p>
        <div className="admin-live-preview__devices">
          <button className={`admin-mini-btn ${previewDevice === 'mobile' ? 'active' : ''}`} onClick={() => setPreviewDevice('mobile')}>Celular</button>
          <button className={`admin-mini-btn ${previewDevice === 'tablet' ? 'active' : ''}`} onClick={() => setPreviewDevice('tablet')}>Tableta</button>
          <button className={`admin-mini-btn ${previewDevice === 'desktop' ? 'active' : ''}`} onClick={() => setPreviewDevice('desktop')}>Escritorio</button>
          <button className="admin-mini-btn" onClick={() => setPreviewRefreshKey((k) => k + 1)}>Recargar</button>
        </div>
      </div>
      <div className="admin-live-preview__frame" style={{ flex: 1, display: 'flex', justifyContent: 'center', alignItems: 'center', background: '#050505', padding: 12, overflow: 'hidden', position: 'relative' }}>
        <div
          style={{
            width: previewDevice === 'desktop' ? '100%' : `${previewViewport.w}px`,
            height: '100%',
            transform: 'none',
            transition: 'all 0.3s ease',
            position: 'relative',
            borderRadius: previewDevice === 'desktop' ? 12 : 32,
            border: previewDevice === 'desktop' ? '1px solid rgba(255,255,255,0.1)' : '10px solid #222',
            boxShadow: '0 20px 40px rgba(0,0,0,0.5)',
            overflow: 'hidden'
          }}
        >
          <iframe
            ref={iframeRef}
            key={`${previewDevice}-${previewRefreshKey}`}
            title="Vista previa tienda"
            src={(() => {
              const sec = searchParams.get('section');
              if (!sec || sec === 'home' || sec === 'site-general' || sec === 'footer') return `/?preview=1&r=${previewRefreshKey}`;
              if (sec === 'checkout') return `/?preview=1&admin_path=/checkout&r=${previewRefreshKey}`;
              if (sec === 'catalogo') return `/?preview=1&admin_path=/catalogo&r=${previewRefreshKey}`;
              if (sec === 'quienes-somos') return `/?preview=1&admin_path=/quienes-somos&r=${previewRefreshKey}`;
              if (sec === 'contacto') return `/?preview=1&admin_path=/contacto&r=${previewRefreshKey}`;
              if (customSections.some(s => s.type === 'page' && s.key === sec)) return `/?preview=1&admin_path=/info/${sec}&r=${previewRefreshKey}`;
              return `/?preview=1&admin_path=/coleccion/${sec}&r=${previewRefreshKey}`;
            })()}
            style={{ width: '100%', height: '100%', border: 0, background: '#000' }}
            onLoad={() => {
              if (iframeRef.current?.contentWindow) {
                iframeRef.current.contentWindow.postMessage({
                  type: 'ADMIN_PREVIEW_UPDATE',
                  payload: {
                    ...stateRef.current.configs,
                    frost_cards_data: JSON.stringify(stateRef.current.frost),
                    home_sections: JSON.stringify(stateRef.current.homeBlocks),
                    header_links: JSON.stringify(stateRef.current.headerLinks),
                    _collections: JSON.stringify(stateRef.current.collections)
                  }
                }, '*');
              }
            }}
          />
        </div>
      </div>
    </div>
  );

  // Pagos Clip ahora vive en Pedidos (modal con verificación directa en Clip)
  if (section === 'clip-payments') return <Navigate to="/admin/reportes?pagos=clip" replace />;

  return (
    <div style={{ 
      height: '100vh', 
      display: 'grid', 
      gridTemplateColumns: section === 'products-config' ? '1fr' : 'minmax(350px, 450px) 1fr', 
      overflow: 'hidden' 
    }}>

      {/* LEFT COLUMN: Controls */}
      <div style={{ 
        height: '100%', 
        overflowY: 'auto', 
        padding: '24px 20px', 
        borderRight: '1px solid rgba(255,255,255,0.05)', 
        background: '#0a0a0a', 
        display: 'flex', 
        flexDirection: 'column',
        minHeight: 0
      }}>

        <div style={{ marginBottom: 24, paddingBottom: 16, borderBottom: '1px solid rgba(255,255,255,0.08)' }}>
          <p style={{ color: '#aaa', fontSize: 13, margin: 0 }}>Gestiona identidad visual y secciones.</p>
        </div>

        <div style={{ flex: 1, minHeight: 0, paddingBottom: 60 }}>

          {/* ── PRODUCTS CONFIG ── */}
          {section === 'products-config' && (
            <section style={{ maxWidth: '1200px', margin: '0 auto', width: '100%' }}>
              <h2 style={{ fontSize: 18, marginBottom: 8, color: 'var(--c-lime)' }}>📦 Configuración Maestra de Productos</h2>
              <p className="muted-text" style={{ marginBottom: 24 }}>Edita SKU, Marca, Título y Precios de forma masiva. Los cambios se aplicarán al guardar.</p>
              <SectionProductsConfig 
                products={adminProducts} 
                collections={collections}
                onSave={(next) => {
                  setAdminProducts(next);
                  setProducts(next.filter(p => p.in_stock));
                }} 
              />
            </section>
          )}

          {/* ── GLOBAL ── */}
          {(section === 'site-general' || part === 'global' || part === 'header' || part === 'imagen') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
              <section>
                <h2 style={{ fontSize: 18, marginBottom: 20, color: 'var(--c-lime)' }}>🌐 Secciones del Header</h2>
                <p className="muted-text" style={{ marginBottom: 16 }}>Agrega o quita secciones del menú de navegación principal de la tienda.</p>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  {headerLinks.map((link, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: 4, alignItems: 'center', background: 'rgba(255,255,255,0.02)', padding: '2px 6px', borderRadius: 4, border: '1px solid rgba(255,255,255,0.05)' }}>
                      <button style={{ background: 'transparent', border: 'none', color: idx === 0 ? '#333' : '#aaa', cursor: idx === 0 ? 'default' : 'pointer', padding: '0 4px', fontSize: 10 }} disabled={idx === 0} onClick={() => {
                        const next = [...headerLinks];
                        [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
                        void saveHeaderLinks(next);
                      }}>▲</button>
                      <button style={{ background: 'transparent', border: 'none', color: idx === headerLinks.length - 1 ? '#333' : '#aaa', cursor: idx === headerLinks.length - 1 ? 'default' : 'pointer', padding: '0 4px', fontSize: 10 }} disabled={idx === headerLinks.length - 1} onClick={() => {
                        const next = [...headerLinks];
                        [next[idx + 1], next[idx]] = [next[idx], next[idx + 1]];
                        void saveHeaderLinks(next);
                      }}>▼</button>
                      <input type="text" placeholder="MENÚ" value={link.label} onChange={(e) => {
                        const next = [...headerLinks];
                        next[idx].label = e.target.value.toUpperCase();
                        void saveHeaderLinks(next);
                      }} style={{ flex: 1, minWidth: 80, fontSize: 11, padding: '2px', height: '20px', background: 'transparent', border: 'none', color: '#fff', outline: 'none' }} />
                      <input type="text" placeholder="/ruta" value={link.path} onChange={(e) => {
                        const next = [...headerLinks];
                        next[idx].path = e.target.value;
                        void saveHeaderLinks(next);
                      }} style={{ flex: 1.5, minWidth: 100, fontSize: 11, padding: '2px', height: '20px', background: 'transparent', border: 'none', color: '#aaa', outline: 'none' }} />
                      <button onClick={() => {
                        const next = headerLinks.filter((_, i) => i !== idx);
                        void saveHeaderLinks(next);
                      }} style={{ background: 'transparent', border: 'none', color: '#ffb3b3', cursor: 'pointer', padding: '0 4px', fontSize: 11 }}>✕</button>
                    </div>
                  ))}
                </div>
                <button className="btn btn-outline admin-mini-btn" style={{ marginTop: 8, padding: '4px 10px', fontSize: 11 }} onClick={() => saveHeaderLinks([...headerLinks, { label: 'NUEVA SECCIÓN', path: '/' }])}>+ Agregar</button>
              </section>

              <section>
                <h2 style={{ fontSize: 18, marginBottom: 20, color: 'var(--c-lime)' }}>🖼️ Header y Logo</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <AssetUploader label="Logo del Sitio" configKey="logo_url" currentValue={configs.logo_url} onUpdate={v => updateConfig('logo_url', v)} />
                  <AssetUploader label="Ícono para Menú INICIO (opcional)" configKey="header_home_icon" currentValue={configs.header_home_icon} onUpdate={v => updateConfig('header_home_icon', v)} />
                  <AssetUploader label="Logotipos de Pasarela (Checkout)" configKey="checkout_payment_logos" currentValue={configs.checkout_payment_logos} onUpdate={v => updateConfig('checkout_payment_logos', v)} />
                </div>
                <div style={{ marginTop: 16, display: 'flex', gap: 24, flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <label style={{ fontSize: 12, fontWeight: 700, display: 'block', marginBottom: 6 }}>Altura del Logo: {configs.logo_height || '40'}px</label>
                    <input type="range" min="20" max="120" value={configs.logo_height || '40'}
                      onChange={e => updateConfig('logo_height', e.target.value)} style={{ width: '100%', accentColor: 'var(--c-lime)' }} />
                  </div>
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <label style={{ fontSize: 12, fontWeight: 700, display: 'block', marginBottom: 6 }}>Tamaño texto menú: {configs.header_menu_size || '12'}px</label>
                    <input type="range" min="10" max="24" value={configs.header_menu_size || '12'}
                      onChange={e => updateConfig('header_menu_size', e.target.value)} style={{ width: '100%', accentColor: 'var(--c-lime)' }} />
                  </div>
                </div>
              </section>
              <section>
                <h2 style={{ fontSize: 18, marginBottom: 6, color: 'var(--c-lime)' }}>🎨 Fondo de la página</h2>
                <p className="muted-text" style={{ fontSize: 12, marginBottom: 14 }}>Color liso o degradado de 2 o 3 colores para toda la tienda. Se ve al instante en la vista previa.</p>
                {(() => {
                  const mode = (configs.page_bg_mode || 'default') as PageBgMode;
                  const c1 = isHexColor(configs.page_bg_c1) ? configs.page_bg_c1 : '#000000';
                  const c2 = isHexColor(configs.page_bg_c2) ? configs.page_bg_c2 : '#12261f';
                  const c3 = isHexColor(configs.page_bg_c3) ? configs.page_bg_c3 : '';
                  const angle = configs.page_bg_angle || '180';
                  const used = mode === 'solid' ? [c1] : mode === 'gradient' ? [c1, c2, ...(c3 ? [c3] : [])] : [];
                  const tooLight = used.some(c => hexLuminance(c) > 0.3);
                  const preview = buildPageBackground({ page_bg_mode: mode, page_bg_c1: c1, page_bg_c2: c2, page_bg_c3: c3, page_bg_angle: angle }).css;
                  const applyPreset = (p: typeof PAGE_BG_PRESETS[number]) => {
                    updateConfig('page_bg_mode', p.mode);
                    updateConfig('page_bg_c1', p.c1);
                    updateConfig('page_bg_c2', p.c2 ?? '');
                    updateConfig('page_bg_c3', p.c3 ?? '');
                  };
                  const colorField = (key: string, label: string, value: string) => (
                    <div key={key}>
                      <label style={lbl} htmlFor={`bg-${key}`}>{label}</label>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <input id={`bg-${key}`} type="color" value={value || '#000000'} onChange={e => updateConfig(key, e.target.value)} style={{ width: 38, height: 34, padding: 0, border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }} />
                        <input type="text" className="input-dark" value={value} maxLength={7} placeholder="#000000" aria-label={`${label} en hexadecimal`}
                          onChange={e => { const v = e.target.value.trim(); if (v === '' || /^#[0-9a-fA-F]{0,6}$/.test(v)) updateConfig(key, v); }}
                          style={{ height: 34, padding: '0 8px', fontSize: 12, fontFamily: 'monospace', borderColor: value && !isHexColor(value) ? '#e5484d' : undefined }} />
                      </div>
                    </div>
                  );
                  return (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} role="radiogroup" aria-label="Tipo de fondo">
                        {([['default', 'Negro original'], ['solid', 'Color liso'], ['gradient', 'Degradado']] as const).map(([v, l]) => (
                          <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => { updateConfig('page_bg_mode', v); if (v !== 'default' && !isHexColor(configs.page_bg_c1)) updateConfig('page_bg_c1', c1); if (v === 'gradient' && !isHexColor(configs.page_bg_c2)) updateConfig('page_bg_c2', c2); }}
                            style={{ padding: '7px 14px', borderRadius: 100, fontSize: 12, fontWeight: 700, cursor: 'pointer', border: `1px solid ${mode === v ? 'var(--c-lime)' : 'rgba(255,255,255,0.15)'}`, background: mode === v ? 'var(--c-lime)' : 'transparent', color: mode === v ? '#000' : '#fff' }}>
                            {l}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label style={lbl}>Colores de la marca</label>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          {PAGE_BG_PRESETS.map(p => (
                            <button key={p.name} type="button" onClick={() => applyPreset(p)} title={p.name}
                              style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '4px 10px 4px 4px', borderRadius: 100, border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.03)', color: '#fff', fontSize: 11, cursor: 'pointer' }}>
                              <span aria-hidden="true" style={{ width: 22, height: 22, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.25)', background: buildPageBackground({ page_bg_mode: p.mode, page_bg_c1: p.c1, page_bg_c2: p.c2, page_bg_c3: p.c3, page_bg_angle: '135' }).css }} />
                              {p.name}
                            </button>
                          ))}
                        </div>
                      </div>

                      {mode !== 'default' && (
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                          {colorField('page_bg_c1', mode === 'solid' ? 'Color' : 'Color 1 (inicio)', c1)}
                          {mode === 'gradient' && colorField('page_bg_c2', 'Color 2', c2)}
                          {mode === 'gradient' && (
                            <div>
                              {c3 ? colorField('page_bg_c3', 'Color 3 (final)', c3) : (
                                <>
                                  <label style={lbl}>Color 3 (opcional)</label>
                                  <button type="button" className="btn btn-outline" style={{ height: 34, padding: '0 12px', fontSize: 11 }} onClick={() => updateConfig('page_bg_c3', '#000000')}>+ Añadir tercer color</button>
                                </>
                              )}
                              {c3 && <button type="button" onClick={() => updateConfig('page_bg_c3', '')} style={{ marginTop: 4, fontSize: 11, color: '#ff8a8a', cursor: 'pointer', background: 'none', border: 'none', padding: 0 }}>Quitar tercer color</button>}
                            </div>
                          )}
                        </div>
                      )}

                      {mode === 'gradient' && (
                        <div>
                          <label style={lbl} htmlFor="bg-angle">Dirección del degradado: {angle}°</label>
                          <input id="bg-angle" type="range" min={0} max={360} step={5} value={angle} onChange={e => updateConfig('page_bg_angle', e.target.value)} style={{ width: '100%' }} />
                        </div>
                      )}

                      <div aria-hidden="true" style={{ height: 44, borderRadius: 8, border: '1px solid rgba(255,255,255,0.12)', background: preview, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 12, fontWeight: 700, letterSpacing: '0.08em' }}>
                        ASÍ SE VE EL TEXTO BLANCO
                      </div>
                      {tooLight && (
                        <p role="alert" style={{ margin: 0, fontSize: 12, color: '#ffb224', lineHeight: 1.4 }}>
                          ⚠ Ese color es claro y los textos de la tienda son blancos: se leerán mal. Usa tonos oscuros (verde profundo, carbón, negro).
                        </p>
                      )}
                    </div>
                  );
                })()}
              </section>
              <section>
                <h2 style={{ fontSize: 18, marginBottom: 20, color: 'var(--c-lime)' }}>🔤 Tipografías</h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 16 }}>
                  {([['font_heading', 'Títulos', 'Francois One'], ['font_sub', 'Subtítulos', 'Barlow Semi Condensed'], ['font_body', 'Cuerpo', 'Catamaran']] as const).map(([k, l, d]) => (
                    <div key={k}>
                      <label style={lbl}>{l}</label>
                      <select className="input-dark" value={configs[k] || d} onChange={e => updateConfig(k, e.target.value)} style={{ backgroundColor: '#111', color: '#fff' }}>
                        {FONTS.map(f => <option key={f} value={f} style={{ backgroundColor: '#111', color: '#fff' }}>{f}</option>)}
                      </select>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* ── INICIO: bloques (orden + acceso) y pestañas entre bloques ── */}
          {section === 'home' && (() => {
            const order = homeOrderOf(configs.home_layout_order);
            const go = (p: string) => setSearchParams({ section: 'home', part: p });
            const move = (i: number, d: number) => {
              const j = i + d;
              if (j < 0 || j >= order.length) return;
              const next = [...order];
              [next[i], next[j]] = [next[j], next[i]];
              updateConfig('home_layout_order', next.join(','));
            };
            if (!part || part === 'home-order') {
              return (
                <section className="hm-panel" aria-labelledby="hm-title">
                  <h2 id="hm-title" className="hm-title">Inicio</h2>
                  <ol className="hm-list">
                    {order.map((k, i) => {
                      const info = HOME_INFO[k];
                      const Icon = info.icon;
                      return (
                        <li key={k} className="hm-item">
                          <span className="hm-arrows">
                            <button type="button" onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Subir ${info.label}`}><ArrowUp size={12} /></button>
                            <button type="button" onClick={() => move(i, 1)} disabled={i === order.length - 1} aria-label={`Bajar ${info.label}`}><ArrowDown size={12} /></button>
                          </span>
                          <button type="button" className="hm-open" onClick={() => go(k)}>
                            <span className="hm-num">{i + 1}</span>
                            <span className="hm-ico"><Icon size={15} aria-hidden="true" /></span>
                            <span className="hm-text"><strong>{info.label}</strong><small>{info.hint}</small></span>
                            <ChevronRight size={15} className="hm-chev" aria-hidden="true" />
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                </section>
              );
            }
            if (!(HOME_PARTS as readonly string[]).includes(part)) return null;
            return (
              <nav className="hm-tabs" aria-label="Bloques del Inicio">
                <button type="button" className="hm-back" onClick={() => go('home-order')}><ChevronLeft size={14} aria-hidden="true" /> Inicio</button>
                <div className="hm-tabs__row" role="tablist">
                  {order.map((k) => (
                    <button key={k} type="button" role="tab" aria-selected={part === k} className={part === k ? 'is-on' : ''} onClick={() => go(k)}>{HOME_INFO[k].label}</button>
                  ))}
                </div>
              </nav>
            );
          })()}

          {/* ── HERO + FROST CARDS ── */}
          {part === 'home-hero' && (
            <section>
              <h2 style={{ fontSize: 18, marginBottom: 20, color: 'var(--c-lime)' }}>🖼️ Hero Principal</h2>
              <div style={{ display: 'grid', gridTemplateColumns: showPreview ? 'minmax(340px, 36%) minmax(680px, 64%)' : '1fr', gap: 24, alignItems: 'start' }}>
                <div className="admin-compact-controls" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <AssetUploader label="Imagen de Fondo del Hero" configKey="hero_image_url" currentValue={configs.hero_image_url} onUpdate={v => updateConfig('hero_image_url', v)} />

                  <div style={box}>
                    <h3 style={{ fontSize: 14, marginBottom: 16 }}>Ajuste de Imagen (fondo hero)</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
                      <div>
                        <label style={lbl}>Modo de ajuste</label>
                        <select
                          className="input-dark"
                          value={configs.hero_image_fit || 'cover'}
                          onChange={(e) => updateConfig('hero_image_fit', e.target.value)}
                        >
                          <option value="cover">Cover (llena y puede cortar)</option>
                          <option value="contain">Contain (completa sin cortar)</option>
                        </select>
                      </div>
                      <div>
                        <label style={lbl}>Escala: {configs.hero_image_scale || '1'}</label>
                        <input
                          type="range"
                          min={0.6}
                          max={1.6}
                          step={0.05}
                          value={configs.hero_image_scale || '1'}
                          onChange={(e) => updateConfig('hero_image_scale', e.target.value)}
                          style={{ width: '100%', accentColor: 'var(--c-lime)' }}
                        />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <Sl label="Imagen X" cfg="hero_image_x" min={-600} max={600} />
                      <Sl label="Imagen Y" cfg="hero_image_y" min={-300} max={300} />
                    </div>
                  </div>

                  <div style={box}>
                    <h3 style={{ fontSize: 14, marginBottom: 16 }}>Texto de la Tarjeta</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div>
                        <label style={lbl}>Título Principal</label>
                        <input className="input-dark" type="text" value={configs.hero_title || 'NOVEDADES DIVINA'} onChange={e => updateConfig('hero_title', e.target.value)} />
                      </div>
                      <div>
                        <label style={lbl}>Subtítulo</label>
                        <textarea className="input-dark" rows={3} value={configs.hero_subtitle || 'Descubre la nueva generación de tratamientos cremas, Sérums, fotoprotectores y vitamínicos.'} onChange={e => updateConfig('hero_subtitle', e.target.value)} />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                        <div>
                          <label style={lbl}>Botón 1</label>
                          <input className="input-dark" type="text" value={configs.hero_btn1 || 'Explorar Catálogo'} onChange={e => updateConfig('hero_btn1', e.target.value)} />
                        </div>
                        <div>
                          <label style={lbl}>Botón 2</label>
                          <input className="input-dark" type="text" value={configs.hero_btn2 || 'Ver Cremas & Sérums'} onChange={e => updateConfig('hero_btn2', e.target.value)} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ── Carrusel de la tarjeta: Principal · Recién llegados · Recomendaciones ── */}
                  <div style={box}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                      <h3 style={{ fontSize: 14, margin: 0 }}>Carrusel de la tarjeta</h3>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                        <input type="checkbox" checked={configs.hero_carousel !== '0'} onChange={e => updateConfig('hero_carousel', e.target.checked ? '1' : '0')} /> Activo
                      </label>
                    </div>
                    {configs.hero_carousel !== '0' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div>
                          <label style={lbl}>Tiempo por diapositiva</label>
                          <select className="input-dark" value={configs.hero_carousel_interval || '6'} onChange={e => updateConfig('hero_carousel_interval', e.target.value)}>
                            {['4', '5', '6', '7', '8', '10', '12'].map(v => <option key={v} value={v}>{v} segundos</option>)}
                          </select>
                        </div>
                        <HeroSlideEditor
                          prefix="hero_new" label="2 · Recién llegados" configs={configs} updateConfig={updateConfig} products={adminProducts}
                          defaults={{ eyebrow: 'RECIÉN LLEGADOS', title: 'Nuevos productos', text: 'Lo último que llegó a Divina, 100% original.' }}
                          autoHint="Vacío = los últimos 4 productos agregados (en venta y con foto)."
                        />
                        <HeroSlideEditor
                          prefix="hero_reco" label="3 · Recomendaciones" configs={configs} updateConfig={updateConfig} products={adminProducts}
                          defaults={{ eyebrow: 'TE RECOMENDAMOS', title: 'Recomendaciones Divina', text: 'Favoritos para armar tu rutina.' }}
                          autoHint="Vacío = tus destacados del Home (etiqueta Home) y, si faltan, al azar uno por tipo de producto."
                        />
                      </div>
                    )}
                  </div>

                  <div style={box}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                      <h3 style={{ fontSize: 14, margin: 0 }}>Posición de la Tarjeta</h3>
                      <button 
                        onClick={() => {
                          if (window.confirm('¿Restaurar posición original de la tarjeta?')) {
                            updateConfig('hero_card_x', '-20');
                            updateConfig('hero_card_y', '40');
                            updateConfig('hero_card_scale', '1');
                            updateConfig('hero_card_visible', 'flex');
                          }
                        }}
                        style={{ background: 'none', border: 'none', color: 'var(--c-lime)', cursor: 'pointer', fontSize: 11, fontWeight: 'bold', textDecoration: 'underline' }}
                      >
                        RESTAURAR
                      </button>
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', marginBottom: 20 }}>
                      <input type="checkbox" checked={configs.hero_card_visible !== 'none'}
                        onChange={e => updateConfig('hero_card_visible', e.target.checked ? 'flex' : 'none')}
                        style={{ width: 18, height: 18, accentColor: 'var(--c-lime)' }} />
                      <span>Mostrar tarjeta flotante</span>
                    </label>
                    {configs.hero_card_visible !== 'none' && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                        <Sl label="Posición X" cfg="hero_card_x" min={-800} max={800} />
                        <Sl label="Posición Y" cfg="hero_card_y" min={-600} max={600} />
                        <div>
                          <label style={{ fontSize: 12, fontWeight: 700, display: 'block', marginBottom: 6 }}>Escala: {sc}</label>
                          <input type="range" min={0.5} max={1.5} step={0.05} value={sc}
                            onChange={e => updateConfig('hero_card_scale', e.target.value)} style={{ width: '100%', accentColor: 'var(--c-lime)' }} />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ── BEST SELLERS ── */}
          {part === 'home-best-sellers' && (
            <section>
              <h2 style={{ fontSize: 18, marginBottom: 8, color: 'var(--c-lime)' }}>⭐ Productos Destacados en el Inicio</h2>
              <p className="muted-text" style={{ marginBottom: 16 }}>Elige qué productos aparecen en "Más Vendidos". Activos: <strong style={{ color: 'var(--c-lime)' }}>{featured.length}</strong></p>
              <input className="input-dark" type="text" placeholder="🔍 Buscar por nombre o marca..." value={search} onChange={e => setSearch(e.target.value)} style={{ marginBottom: 16, maxWidth: 420 }} />
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(260px,1fr))', gap: 8, overflowY: 'auto', padding: '4px 2px' }}>
                {filtered.map(p => {
                  const on = p.tags?.includes('TOP_HOME');
                  return (
                    <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', background: on ? 'rgba(196,252,21,0.07)' : 'rgba(255,255,255,0.02)', borderRadius: 10, border: `1px solid ${on ? 'rgba(196,252,21,0.25)' : 'rgba(255,255,255,0.05)'}`, cursor: saving === p.id ? 'wait' : 'pointer', transition: 'all 0.2s' }}>
                      <input type="checkbox" checked={!!on} onChange={() => toggleTop(p)} disabled={saving === p.id} style={{ width: 16, height: 16, accentColor: 'var(--c-lime)', flexShrink: 0 }} />
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <p style={{ fontSize: 13, fontWeight: 600, margin: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</p>
                        <p style={{ fontSize: 11, color: 'var(--c-text-muted)', margin: 0 }}>{p.brand || '—'} · ${p.price.toFixed(0)}</p>
                      </div>
                      {on && <span style={{ fontSize: 10, color: 'var(--c-lime)', fontWeight: 700 }}>★</span>}
                    </label>
                  );
                })}
              </div>
            </section>
          )}

          {/* ── SEGMENTOS / COLLECTIONS ── */}
          {(part === 'home-segmentos') && (
            <section>
              <h2 style={{ fontSize: 18, marginBottom: 8, color: 'var(--c-lime)' }}>📁 Colecciones y Portadas</h2>
              <p className="muted-text" style={{ marginBottom: 24 }}>Personaliza las imágenes y textos de cada categoría.</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(350px, 1fr))', gap: 16 }}>
                {collections.map(col => (
                  <div key={col.id} style={{ ...box, padding: '12px' }}>
                    <AssetUploader
                      label={col.name}
                      configKey={`col_img_${col.id}`}
                      currentValue={col.image_url}
                      skipConfig
                      onUpdate={path => updateColImg(col.id, path)}
                    />
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 12 }}>
                      <div>
                        <label style={lbl}>Título</label>
                        <input 
                          className="input-dark" 
                          style={{ fontSize: 11, height: 28 }}
                          value={col.name}
                          onChange={e => {
                            const next = collections.map(c => c.id === col.id ? { ...c, name: e.target.value } : c);
                            setCollections(next);
                          }}
                          onBlur={e => updateColName(col.id, e.target.value)}
                        />
                      </div>
                      <div>
                        <label style={lbl}>Subtítulo</label>
                        <input 
                          className="input-dark" 
                          style={{ fontSize: 11, height: 28 }}
                          value={configs[`cat_subtitle_${col.id}`] || 'COLECCIÓN'}
                          onChange={e => updateConfig(`cat_subtitle_${col.id}`, e.target.value)}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ── ESPECIFICO COLECCION (HERO Y RELACIONADOS) ── */}
          {['cremas-faciales', 'limpiadores', 'fotoprotectores', 'grooming', 'catalogo', ...customSections.filter(s => s.type !== 'page').map(s => s.key)].includes(section || '') && (() => {
            const col = collections.find(c => c.slug === section);
            const blockId = section; // Use slug (section) instead of col.id to match Storefront's CollectionPage.tsx logic
            const blockName = col?.name || section.replace(/-/g, ' ');
            return (
              <section>
                <h2 style={{ fontSize: 18, marginBottom: 20, color: 'var(--c-lime)', textTransform: 'capitalize' }}>✨ {blockName}</h2>
                <div style={{ display: 'grid', gridTemplateColumns: showPreview ? 'minmax(340px, 36%) minmax(680px, 64%)' : '1fr', gap: 24, alignItems: 'start' }}>
                  <div className="admin-compact-controls" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>

                    <div style={box}>
                      <h3 style={{ fontSize: 14, marginBottom: 16 }}>Hero Image de la Colección</h3>
                      <AssetUploader label="Imagen de Portada" configKey={`col_${blockId}_hero_img`} currentValue={configs[`col_${blockId}_hero_img`]} onUpdate={v => updateConfig(`col_${blockId}_hero_img`, v)} />
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
                        <Sl label="Posición X Imagen" cfg={`col_${blockId}_hero_img_x`} min={-600} max={600} />
                        <Sl label="Posición Y Imagen" cfg={`col_${blockId}_hero_img_y`} min={-300} max={300} />
                      </div>
                      <div style={{ marginTop: 12 }}>
                        <label style={lbl}>Escala de la Imagen: {configs[`col_${blockId}_hero_img_scale`] || '1'}</label>
                        <input
                          type="range"
                          min={0.5}
                          max={3.0}
                          step={0.05}
                          value={configs[`col_${blockId}_hero_img_scale`] || '1'}
                          onChange={(e) => updateConfig(`col_${blockId}_hero_img_scale`, e.target.value)}
                          style={{ width: '100%', accentColor: 'var(--c-lime)' }}
                        />
                      </div>
                      {(() => {
                        const moved = ['x', 'y'].some(k => Number(configs[`col_${blockId}_hero_img_${k}`] || 0) !== 0) || Number(configs[`col_${blockId}_hero_img_scale`] || 1) !== 1;
                        return (
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={!moved}
                            onClick={() => {
                              updateConfig(`col_${blockId}_hero_img_x`, '0');
                              updateConfig(`col_${blockId}_hero_img_y`, '0');
                              updateConfig(`col_${blockId}_hero_img_scale`, '1');
                            }}
                            style={{ marginTop: 12, padding: '8px 14px', fontSize: 11, opacity: moved ? 1 : 0.45, cursor: moved ? 'pointer' : 'not-allowed' }}
                            title="Vuelve a posición 0, 0 y escala 1: la imagen cubre todo el encabezado"
                          >
                            ↺ Restablecer imagen (ajuste automático)
                          </button>
                        );
                      })()}
                    </div>

                    <div style={box}>
                      <h3 style={{ fontSize: 14, marginBottom: 16 }}>Texto de la Tarjeta</h3>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div>
                          <label style={lbl}>Título</label>
                          <input className="input-dark" type="text" value={configs[`col_${blockId}_hero_title`] || blockName} onChange={e => updateConfig(`col_${blockId}_hero_title`, e.target.value)} />
                        </div>
                        <div>
                          <label style={lbl}>Subtítulo</label>
                          <textarea className="input-dark" rows={2} value={configs[`col_${blockId}_hero_subtitle`] || ''} onChange={e => updateConfig(`col_${blockId}_hero_subtitle`, e.target.value)} />
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 4 }}>
                          <Sl label="Posición X Tarjeta" cfg={`col_${blockId}_hero_card_x`} min={-600} max={600} />
                          <Sl label="Posición Y Tarjeta" cfg={`col_${blockId}_hero_card_y`} min={-300} max={300} />
                        </div>
                        <div style={{ marginTop: 4 }}>
                          <label style={lbl}>Tamaño Tarjeta (%): {configs[`col_${blockId}_hero_card_scale`] || '100'}%</label>
                          <input type="range" min={50} max={150} step={1} value={configs[`col_${blockId}_hero_card_scale`] || '100'} onChange={e => updateConfig(`col_${blockId}_hero_card_scale`, e.target.value)} style={{ width: '100%', accentColor: 'var(--c-lime)' }} />
                        </div>
                      </div>
                    </div>

                    <div style={box}>
                      <h3 style={{ fontSize: 14, marginBottom: 16 }}>Destacados</h3>
                      <p style={{ fontSize: 11, color: '#aaa', marginBottom: 10 }}>Selecciona qué productos destacar (estos aparecerán en la fila dorada superior de la colección). Los productos generales se asignan en la Configuración Maestra.</p>
                      <input className="input-dark" type="text" placeholder="🔍 Buscar producto..." value={search} onChange={e => setSearch(e.target.value)} style={{ marginBottom: 16 }} />
                      <div style={{ maxHeight: 300, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, paddingRight: 4 }}>
                        {filtered.map(p => {
                          const tg = `REL_${blockId}`;
                          const on = p.tags?.includes(tg);
                          return (
                            <label key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '8px 10px', background: on ? 'rgba(196,252,21,0.07)' : 'rgba(255,255,255,0.02)', borderRadius: 6, border: `1px solid ${on ? 'rgba(196,252,21,0.25)' : 'rgba(255,255,255,0.05)'}`, cursor: saving === p.id ? 'wait' : 'pointer' }}>
                              <input type="checkbox" checked={!!on} onChange={async () => {
                                const newTags = on ? (p.tags || []).filter(x => x !== tg) : [...(p.tags || []), tg];
                                setSaving(p.id);
                                await supabase.from('products').update({ tags: newTags }).eq('id', p.id);
                                setProducts(prev => prev.map(x => x.id === p.id ? { ...x, tags: newTags } : x));
                                setSaving(null);
                              }} disabled={saving === p.id} style={{ width: 14, height: 14, accentColor: 'var(--c-lime)' }} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <p style={{ fontSize: 12, margin: 0, textOverflow: 'ellipsis', whiteSpace: 'nowrap', overflow: 'hidden' }}>{p.name}</p>
                              </div>
                              {on && <span style={{ color: 'var(--c-lime)' }}>★</span>}
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* ── PÁGINA DE INFORMACIÓN ── */}
          {customSections.some(s => s.type === 'page' && s.key === section) && (() => {
            const key = section as string;
            const titleKey = `page_${key}_title`;
            const bodyKey = `page_${key}_body`;
            const body = configs[bodyKey] || '';
            return (
              <section>
                <h2 style={{ fontSize: 18, marginBottom: 6, color: 'var(--c-lime)' }}>📄 {configs[titleKey] || key}</h2>
                <p style={{ fontSize: 12, color: '#aaa', margin: '0 0 16px' }}>
                  Dirección pública: <a href={`/info/${key}`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--c-lime)' }}>divinastore.com.mx/info/{key}</a>
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div style={box}>
                    <label style={lbl} htmlFor="info-title">Título de la página</label>
                    <input id="info-title" className="input-dark" type="text" maxLength={90} value={configs[titleKey] || ''} onChange={e => updateConfig(titleKey, e.target.value)} />
                  </div>
                  <div style={box}>
                    <label style={lbl} htmlFor="info-body">Contenido</label>
                    <textarea id="info-body" className="input-dark" rows={16} value={body} onChange={e => updateConfig(bodyKey, e.target.value)}
                      placeholder={'## Envíos\nEnviamos a todo México en 3 a 5 días hábiles.\n\n- Envío gratis desde $999\n- Seguimiento por correo\n\n## Devoluciones\nTienes **7 días** para reportar un defecto.'}
                      style={{ lineHeight: 1.5, fontFamily: 'var(--f-body)', resize: 'vertical' }} />
                    <p style={{ fontSize: 11, color: '#aaa', margin: '8px 0 0', lineHeight: 1.5 }}>
                      Deja una línea en blanco entre párrafos. <b>## Texto</b> crea un subtítulo, <b>- texto</b> una lista y <b>**texto**</b> negritas.
                      Se guarda solo; la vista de la derecha se actualiza al escribir. {body.trim().split(/\s+/).filter(Boolean).length} palabras.
                    </p>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* ── QUIÉNES SOMOS ── */}
          {section === 'quienes-somos' && (
            <section>
              <h2 style={{ fontSize: 18, marginBottom: 8, color: 'var(--c-lime)' }}>👩 Nosotras (Quiénes Somos)</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginTop: 24 }}>
                <div style={box}>
                  <h3 style={{ fontSize: 15, marginBottom: 16, color: '#fff' }}>1. Cabecera (Hero)</h3>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Título (usa \n para saltos, usa &lt;span class="lime-text"&gt; para partes verdes)</label>
                    <textarea className="input-dark" rows={3} value={configs.about_hero_title ?? 'Angélica:\n<span class="lime-text">Tenaz, Mágica y Camaleónica</span>'}
                      onChange={e => updateConfig('about_hero_title', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Texto Descriptivo</label>
                    <textarea className="input-dark" rows={4} value={configs.about_hero_desc ?? 'DIVINA® nace del amor más grande que existe: el de una madre. Es un homenaje a Angélica Trejo —fuerte, elegante, camaleónica— cuya forma de vivir la belleza fue siempre un acto de dignidad, ternura y luz. Cada producto honra su esencia: pasión, entrega y un corazón que brilló hasta su último aliento. DIVINA® existe para recordarnos que la belleza verdadera nace del alma… y perdura para siempre.'}
                      onChange={e => updateConfig('about_hero_desc', e.target.value)} />
                  </div>
                  <div>
                    <AssetUploader label="Fondo Cabecera" configKey="about_hero_img" currentValue={configs.about_hero_img} onUpdate={(val) => updateConfig('about_hero_img', val)} />
                  </div>
                </div>

                <div style={box}>
                  <h3 style={{ fontSize: 15, marginBottom: 16, color: '#fff' }}>2. Propósito y camino</h3>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Título (usa &lt;span class="lime-text"&gt; para resaltar)</label>
                    <input type="text" className="input-dark" value={configs.about_path_title ?? 'Nuestro <span class="lime-text">propósito</span> y camino'}
                      onChange={e => updateConfig('about_path_title', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Descripción</label>
                    <textarea className="input-dark" rows={3} value={configs.about_path_desc ?? 'Nuestro propósito es mantener vivo un legado: honrar la fuerza, elegancia y entrega de Angélica convirtiendo su esencia en una marca que acompañe, inspire y eleve.'}
                      onChange={e => updateConfig('about_path_desc', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <label style={lbl}>Lista 1</label>
                    <input type="text" className="input-dark" value={configs.about_path_list1 ?? 'A CREAR nuestra propia línea de productos con la misma entrega y pasión.'}
                      onChange={e => updateConfig('about_path_list1', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 12 }}>
                    <label style={lbl}>Lista 2</label>
                    <input type="text" className="input-dark" value={configs.about_path_list2 ?? 'A EXPANDIR una comunidad que celebre la belleza real, humana y cotidiana.'}
                      onChange={e => updateConfig('about_path_list2', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Lista 3</label>
                    <input type="text" className="input-dark" value={configs.about_path_list3 ?? 'A DEMOSTRAR que cuidarse no es vanidad: es bienestar, identidad y amor propio.'}
                      onChange={e => updateConfig('about_path_list3', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Cita final de la sección</label>
                    <input type="text" className="input-dark" value={configs.about_path_quote ?? '"Democratizar la belleza, dignificar el autocuidado y llevar luz donde antes hubo dolor."'}
                      onChange={e => updateConfig('about_path_quote', e.target.value)} />
                  </div>
                  <div>
                    <AssetUploader label="Imagen de Propósito" configKey="about_path_img" currentValue={configs.about_path_img} onUpdate={(val) => updateConfig('about_path_img', val)} />
                  </div>
                </div>

                <div style={box}>
                  <h3 style={{ fontSize: 15, marginBottom: 16, color: '#fff' }}>3. Nuestra Esencia</h3>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Título (usa &lt;span class="lime-text"&gt; para resaltar)</label>
                    <input type="text" className="input-dark" value={configs.about_essence_title ?? 'Nuestra <span class="lime-text">Esencia</span>'}
                      onChange={e => updateConfig('about_essence_title', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Descripción</label>
                    <textarea className="input-dark" rows={3} value={configs.about_essence_desc ?? 'En DIVINA® creemos que la belleza no es un lujo: es un privilegio emocional, un reflejo del alma y un impulso de confianza. Somos un proyecto familiar impulsado por amor...'}
                      onChange={e => updateConfig('about_essence_desc', e.target.value)} />
                  </div>
                  <div style={{ marginBottom: 16 }}>
                    <label style={lbl}>Frase Resaltada</label>
                    <textarea className="input-dark" rows={2} value={configs.about_essence_quote ?? 'DIVINA® MARCA QUE GUARDA EN EL CORAZÓN DE 3 PERSONAS UN LENGUAJE DE AMOR "ETERNO"'}
                      onChange={e => updateConfig('about_essence_quote', e.target.value)} />
                  </div>
                  <div>
                    <AssetUploader label="Imagen de Esencia" configKey="about_essence_img" currentValue={configs.about_essence_img} onUpdate={(val) => updateConfig('about_essence_img', val)} />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* ── CHECKOUT ── */}
          {section === 'checkout' && (() => {
            const ckDefaults: Record<string, string> = {
              checkout_bg: '#f1f2ee', checkout_card_bg: '#ffffff', checkout_text: '#111111',
              checkout_summary_bg: '#101011', checkout_summary_text: '#f4f4f2', checkout_accent: '#d4ff2b',
            };
            const imgs: [string, string, string, string | null][] = [
              ['checkout_hero_img', 'Imagen principal (arriba, a todo lo ancho)', 'Recomendado: 1920 × 400 px', null],
              ['checkout_trustbar_img', 'Barra de confianza (debajo de la principal)', 'Recomendado: 1600 × 120 px', 'checkout_show_trustbar'],
              ['checkout_payment_img', 'Logos de pago (resumen de compra)', 'Recomendado: 1200 × 460 px, PNG', null],
              ['checkout_side_img', 'Sello lateral (debajo del resumen)', 'Recomendado: 600 × 300 px', 'checkout_show_side'],
              ['checkout_footer_img', 'Sellos de seguridad (abajo de la página)', 'Recomendado: 1800 × 150 px, PNG', 'checkout_show_footer'],
            ];
            const color = (key: string, label: string) => {
              const value = configs[key] || '';
              const shownValue = value || ckDefaults[key];
              return (
                <div key={key}>
                  <label style={lbl} htmlFor={`ck-${key}`}>{label}</label>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input id={`ck-${key}`} type="color" value={isHexColor(shownValue) ? shownValue : '#000000'} onChange={e => updateConfig(key, e.target.value)} style={{ width: 38, height: 34, padding: 0, border: '1px solid rgba(255,255,255,0.15)', borderRadius: 6, background: 'transparent', cursor: 'pointer' }} />
                    <input type="text" className="input-dark" value={value} maxLength={7} placeholder={ckDefaults[key]} aria-label={`${label} en hexadecimal`}
                      onChange={e => { const v = e.target.value.trim(); if (v === '' || /^#[0-9a-fA-F]{0,6}$/.test(v)) updateConfig(key, v); }}
                      style={{ height: 34, padding: '0 8px', fontSize: 12, fontFamily: 'monospace', borderColor: value && !isHexColor(value) ? '#e5484d' : undefined }} />
                  </div>
                </div>
              );
            };
            const customized = Object.keys(ckDefaults).some(k => configs[k]) || !!configs.checkout_font;
            return (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <h2 style={{ fontSize: 18, marginBottom: 4, color: 'var(--c-lime)' }}>🛒 Checkout (página de pago)</h2>
                  <p className="muted-text" style={{ fontSize: 11, margin: 0, lineHeight: 1.4 }}>La vista previa muestra productos de ejemplo si tu carrito está vacío. Ahí no se puede pagar.</p>
                </div>

                <div style={box}>
                  <h3 style={{ fontSize: 14, marginBottom: 12 }}>Imágenes</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                    {imgs.map(([key, label, hint, showKey]) => (
                      <div key={key} style={{ paddingBottom: 12, borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                        <AssetUploader label={label} configKey={key} currentValue={configs[key]} onUpdate={v => updateConfig(key, v)} />
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
                          <span className="muted-text" style={{ fontSize: 10.5 }}>{hint}</span>
                          {showKey && (
                            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                              <input type="checkbox" checked={configs[showKey] !== 'false'} onChange={e => updateConfig(showKey, e.target.checked ? 'true' : 'false')} style={{ width: 14, height: 14, accentColor: 'var(--c-lime)', appearance: 'auto', WebkitAppearance: 'checkbox', opacity: 1, position: 'static' }} />
                              Mostrar
                            </label>
                          )}
                          <button type="button" className="btn btn-outline" disabled={!configs[key]} onClick={() => updateConfig(key, '')}
                            style={{ marginLeft: 'auto', padding: '4px 10px', fontSize: 10.5, opacity: configs[key] ? 1 : 0.45, cursor: configs[key] ? 'pointer' : 'not-allowed' }}
                            title="Vuelve a la imagen original del sitio">↺ Original</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div style={box}>
                  <h3 style={{ fontSize: 14, marginBottom: 12 }}>Colores</h3>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    {color('checkout_bg', 'Fondo de la página')}
                    {color('checkout_card_bg', 'Fondo de los recuadros')}
                    {color('checkout_text', 'Texto de los recuadros')}
                    {color('checkout_accent', 'Color de acento')}
                    {color('checkout_summary_bg', 'Fondo del resumen de compra')}
                    {color('checkout_summary_text', 'Texto del resumen de compra')}
                  </div>
                </div>

                <div style={box}>
                  <h3 style={{ fontSize: 14, marginBottom: 12 }}>Tipografía</h3>
                  <label style={lbl} htmlFor="ck-font">Letra del checkout</label>
                  <select id="ck-font" className="input-dark" value={configs.checkout_font || ''} onChange={e => updateConfig('checkout_font', e.target.value)} style={{ backgroundColor: '#111', color: '#fff' }}>
                    <option value="" style={{ backgroundColor: '#111', color: '#fff' }}>Igual que la tienda</option>
                    {FONTS.map(f => <option key={f} value={f} style={{ backgroundColor: '#111', color: '#fff' }}>{f}</option>)}
                  </select>
                </div>

                <button type="button" className="btn btn-outline" disabled={!customized}
                  onClick={() => { Object.keys(ckDefaults).forEach(k => updateConfig(k, '')); updateConfig('checkout_font', ''); }}
                  style={{ alignSelf: 'flex-start', padding: '8px 14px', fontSize: 11, opacity: customized ? 1 : 0.45, cursor: customized ? 'pointer' : 'not-allowed' }}>
                  ↺ Restablecer colores y letra
                </button>
              </section>
            );
          })()}

          {/* ── FOOTER / CONTACT INFO ── */}
          {(part === 'home-footer' || section === 'contacto') && (
            <section>
              <h2 style={{ fontSize: 18, marginBottom: 20, color: 'var(--c-lime)' }}>💬 Contacto y WhatsApp (Footer)</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: section === 'contacto' ? 'none' : 420 }}>
                {section === 'contacto' && (
                  <div style={{ display: 'grid', gridTemplateColumns: showPreview ? 'minmax(340px, 36%) minmax(680px, 64%)' : '1fr', gap: 24, alignItems: 'start' }}>
                    <div className="admin-compact-controls" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      
                      <div style={box}>
                        <h3 style={{ fontSize: 14, marginBottom: 16 }}>Hero Image de Contacto</h3>
                        <AssetUploader label="Imagen de Portada" configKey="contact_hero_img" currentValue={configs.contact_hero_img} onUpdate={(val) => updateConfig('contact_hero_img', val)} />
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginTop: 14 }}>
                          <Sl label="Posición X Imagen" cfg="contact_hero_bg_x" min={-1000} max={1000} />
                          <Sl label="Posición Y Imagen" cfg="contact_hero_bg_y" min={-1000} max={1000} />
                        </div>
                        <div style={{ marginTop: 12 }}>
                          <label style={lbl} htmlFor="contact-bg-scale">Escala de la Imagen: {configs.contact_hero_bg_scale || '1'}</label>
                          <input
                            id="contact-bg-scale"
                            type="range"
                            min={0.5}
                            max={3.0}
                            step={0.05}
                            value={configs.contact_hero_bg_scale || '1'}
                            onChange={(e) => updateConfig('contact_hero_bg_scale', e.target.value)}
                            style={{ width: '100%', accentColor: 'var(--c-lime)' }}
                          />
                        </div>
                        {(() => {
                          const moved = Number(configs.contact_hero_bg_x || 0) !== 0 || Number(configs.contact_hero_bg_y || 0) !== 0 || Number(configs.contact_hero_bg_scale || 1) !== 1;
                          return (
                            <button
                              type="button"
                              className="btn btn-outline"
                              disabled={!moved}
                              onClick={() => {
                                updateConfig('contact_hero_bg_x', '0');
                                updateConfig('contact_hero_bg_y', '0');
                                updateConfig('contact_hero_bg_scale', '1');
                              }}
                              style={{ marginTop: 12, padding: '8px 14px', fontSize: 11, opacity: moved ? 1 : 0.45, cursor: moved ? 'pointer' : 'not-allowed' }}
                              title="Vuelve a posición 0, 0 y escala 1: la imagen cubre todo el encabezado"
                            >
                              ↺ Restablecer imagen (ajuste automático)
                            </button>
                          );
                        })()}
                        <p className="muted-text" style={{ fontSize: 11, marginTop: 10, lineHeight: 1.4 }}>Medida recomendada: 1920 × 640 px (proporción 3:1), igual que las colecciones.</p>
                      </div>

                      <div style={box}>
                        <h3 style={{ fontSize: 14, marginBottom: 16 }}>Texto de la Tarjeta</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                            <input
                              type="checkbox"
                              checked={!(configs.contact_hero_title === '' && configs.contact_hero_subtitle === '')}
                              onChange={e => {
                                if (e.target.checked) {
                                  updateConfig('contact_hero_title', 'Ponte en <span class="lime-text">Contacto</span>');
                                  updateConfig('contact_hero_subtitle', '¿Tienes alguna duda sobre nuestros productos o necesitas ayuda con tu pedido? Escríbenos.');
                                } else {
                                  updateConfig('contact_hero_title', '');
                                  updateConfig('contact_hero_subtitle', '');
                                }
                              }}
                              style={{ width: 16, height: 16, accentColor: 'var(--c-lime)' }}
                            />
                            Mostrar tarjeta de texto sobre la imagen
                          </label>
                          <p className="muted-text" style={{ fontSize: 11, margin: '-6px 0 0', lineHeight: 1.4 }}>Apágala si tu imagen ya trae el texto. No hace falta moverla fuera con X/Y.</p>
                          <div>
                            <label style={lbl}>Título</label>
                            <input className="input-dark" type="text" value={configs.contact_hero_title ?? 'Ponte en <span class="lime-text">Contacto</span>'} onChange={e => updateConfig('contact_hero_title', e.target.value)} />
                          </div>
                          <div>
                            <label style={lbl}>Subtítulo</label>
                            <textarea className="input-dark" rows={2} value={configs.contact_hero_subtitle ?? '¿Tienes alguna duda sobre nuestros productos o necesitas ayuda con tu pedido? Escríbenos.'} onChange={e => updateConfig('contact_hero_subtitle', e.target.value)} />
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                            <Sl label="Posición X Tarjeta" cfg="contact_hero_card_x" min={-1000} max={1000} />
                            <Sl label="Posición Y Tarjeta" cfg="contact_hero_card_y" min={-1000} max={1000} />
                          </div>
                          <Sl label="% Tamaño Tarjeta" cfg="contact_hero_card_scale" min={30} max={150} />
                        </div>
                      </div>

                      <div style={box}>
                        <h3 style={{ fontSize: 14, marginBottom: 16 }}>Datos de Contacto (Footer / Formulario)</h3>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                          <div>
                            <label style={lbl}>Teléfono WhatsApp (con código de país, sin +)</label>
                            <input type="text" className="input-dark" value={configs.contact_whatsapp || '525513848670'} onChange={e => updateConfig('contact_whatsapp', e.target.value)} placeholder="Ej. 525513848670" />
                            <p className="muted-text" style={{ fontSize: 11, marginTop: 4 }}>Los clientes del formulario serán redirigidos a este número.</p>
                          </div>
                          <div>
                            <label style={lbl}>Email de Contacto</label>
                            <input type="email" className="input-dark" value={configs.contact_email || 'hola@divinastore.com.mx'} onChange={e => updateConfig('contact_email', e.target.value)} />
                          </div>
                          <div>
                            <label style={lbl}>Dirección (Footer)</label>
                            <input type="text" className="input-dark" value={configs.contact_address || 'Ciudad de México, CP 06100'} onChange={e => updateConfig('contact_address', e.target.value)} />
                          </div>
                        </div>
                      </div>

                    </div>
                  </div>
                )}
                {/* Fallback for footer part logic */}
                {part === 'home-footer' && section !== 'contacto' && (
                  <div style={box}>
                    <h3 style={{ fontSize: 14, marginBottom: 16 }}>Datos de Contacto</h3>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      <div>
                        <label style={lbl}>Teléfono WhatsApp (con código de país, sin +)</label>
                        <input type="text" className="input-dark" value={configs.contact_whatsapp || '525513848670'} onChange={e => updateConfig('contact_whatsapp', e.target.value)} placeholder="Ej. 525513848670" />
                      </div>
                      <div>
                        <label style={lbl}>Email de Contacto</label>
                        <input type="email" className="input-dark" value={configs.contact_email || 'hola@divinastore.com.mx'} onChange={e => updateConfig('contact_email', e.target.value)} />
                      </div>
                      <div>
                        <label style={lbl}>Dirección (Footer)</label>
                        <input type="text" className="input-dark" value={configs.contact_address || 'Ciudad de México, CP 06100'} onChange={e => updateConfig('contact_address', e.target.value)} />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <h2 style={{ fontSize: 18, margin: '40px 0 20px', color: 'var(--c-lime)' }}>🏷️ Brand</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 420 }}>
                <div>
                  <label style={lbl}>Tagline</label>
                  <input type="text" className="input-dark" value={configs.footer_tagline || 'La belleza que nace del alma y perdura para siempre.'}
                    onChange={e => updateConfig('footer_tagline', e.target.value)} />
                </div>
              </div>

              <h2 style={{ fontSize: 18, margin: '40px 0 20px', color: 'var(--c-lime)' }}>📧 Newsletter</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 420 }}>
                <div>
                  <label style={lbl}>Título newsletter</label>
                  <input type="text" className="input-dark" value={configs.footer_nl_title || 'Suscríbete ahora'}
                    onChange={e => updateConfig('footer_nl_title', e.target.value)} />
                </div>
                <div>
                  <label style={lbl}>Subtítulo newsletter</label>
                  <input type="text" className="input-dark" value={configs.footer_nl_subtitle || 'Recibe ofertas exclusivas, descuentos y mucho más'}
                    onChange={e => updateConfig('footer_nl_subtitle', e.target.value)} />
                </div>
              </div>

              <h2 style={{ fontSize: 18, margin: '40px 0 20px', color: 'var(--c-lime)' }}>📱 Redes sociales</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 420 }}>
                <div>
                  <label style={lbl}>URL de Facebook</label>
                  <input type="url" className="input-dark" value={configs.footer_facebook_url || ''} placeholder="https://facebook.com/divinastore"
                    onChange={e => updateConfig('footer_facebook_url', e.target.value)} />
                </div>
                <div>
                  <label style={lbl}>URL de X</label>
                  <input type="url" className="input-dark" value={configs.footer_x_url || configs.footer_twitter_url || ''} placeholder="https://x.com/divinastore"
                    onChange={e => { updateConfig('footer_x_url', e.target.value); if (configs.footer_twitter_url) updateConfig('footer_twitter_url', ''); }} />
                </div>
                <div>
                  <label style={lbl}>URL de Instagram</label>
                  <input type="url" className="input-dark" value={configs.footer_instagram_url || ''} placeholder="https://instagram.com/divinastore"
                    onChange={e => updateConfig('footer_instagram_url', e.target.value)} />
                </div>
                <p className="muted-text" style={{ fontSize: 11, margin: '-8px 0 0', lineHeight: 1.4 }}>Estos enlaces se usan en el footer y en los íconos verticales del Home (lado izquierdo del hero). Solo aparece el ícono que tenga enlace.</p>
              </div>

              <h2 style={{ fontSize: 18, margin: '40px 0 20px', color: 'var(--c-lime)' }}>🔗 Enlaces del Footer</h2>
              <p className="muted-text" style={{ marginBottom: 20 }}>Edita los menús de navegación inferior. Formato: <code>Texto : /enlace</code></p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 24 }}>
                {[1, 2, 3].map(col => (
                  <div key={col} style={box}>
                    <label style={lbl}>Título Columna {col}</label>
                    <input type="text" className="input-dark" style={{ marginBottom: 16 }}
                      value={configs[`footer_col${col}_title`] || (col === 1 ? 'Nuestras Secciones' : col === 2 ? 'Categorías' : 'Otras Secciones')}
                      onChange={e => updateConfig(`footer_col${col}_title`, e.target.value)} />

                    {/* La columna 2 tiene 4 enlaces; las otras, 3. Se muestra el texto real del sitio. */}
                    {(col === 2 ? [1, 2, 3, 4] : [1, 2, 3]).map(row => {
                      const key = `footer_col${col}_l${row}`;
                      return (
                        <div key={row} style={{ marginBottom: 12 }}>
                          <label style={{ ...lbl, fontSize: 10 }} htmlFor={`f-${key}`}>Enlace {row}</label>
                          <input id={`f-${key}`} type="text" className="input-dark"
                            value={configs[key] ?? FOOTER_DEFAULTS[key] ?? ''}
                            placeholder="Ej. Nombre : /enlace"
                            onChange={e => updateConfig(key, e.target.value)} />
                        </div>
                      );
                    })}
                    <p className="muted-text" style={{ fontSize: 11, margin: 0, lineHeight: 1.4 }}>Deja un enlace vacío para quitarlo del footer.</p>
                  </div>
                ))}
              </div>
            </section>
          )}

        </div>
      </div>

      {/* THE RIGHT PANE: Always-on Live Preview */}
      {section !== 'products-config' && (
        <div style={{ height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', background: '#000' }}>
          {renderLivePreview()}
        </div>
      )}
    </div>
  );
};

/* ── Editor de una diapositiva de productos del carrusel del hero ── */
function HeroSlideEditor({ prefix, label, configs, updateConfig, products, defaults, autoHint }: {
  prefix: 'hero_new' | 'hero_reco';
  label: string;
  configs: Record<string, string>;
  updateConfig: (key: string, value: string) => void;
  products: Product[];
  defaults: { eyebrow: string; title: string; text: string };
  autoHint: string;
}) {
  const on = configs[`${prefix}_on`] !== '0';
  const ids = (configs[`${prefix}_ids`] || '').split(',').map(x => x.trim());
  const slots = [0, 1, 2, 3].map(i => ids[i] || '');
  const options = [...products].sort((a, b) => Number(Boolean(b.in_stock)) - Number(Boolean(a.in_stock)) || a.name.localeCompare(b.name, 'es'));
  const setSlot = (i: number, v: string) => {
    const next = [...slots];
    next[i] = v;
    updateConfig(`${prefix}_ids`, next.some(Boolean) ? next.join(',') : '');
  };
  const field = { fontSize: 10, fontWeight: 700 as const, display: 'block' as const, marginBottom: 4 };
  return (
    <div style={{ padding: 10, borderRadius: 8, border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(0,0,0,0.15)', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 12.5 }}>{label}</strong>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
          <input type="checkbox" checked={on} onChange={e => updateConfig(`${prefix}_on`, e.target.checked ? '1' : '0')} /> Mostrar
        </label>
      </div>
      {on && (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <div>
              <label style={field}>Etiqueta</label>
              <input className="input-dark" value={configs[`${prefix}_eyebrow`] ?? ''} placeholder={defaults.eyebrow} onChange={e => updateConfig(`${prefix}_eyebrow`, e.target.value)} />
            </div>
            <div>
              <label style={field}>Título</label>
              <input className="input-dark" value={configs[`${prefix}_title`] ?? ''} placeholder={defaults.title} onChange={e => updateConfig(`${prefix}_title`, e.target.value)} />
            </div>
          </div>
          <div>
            <label style={field}>Texto</label>
            <input className="input-dark" value={configs[`${prefix}_text`] ?? ''} placeholder={defaults.text} onChange={e => updateConfig(`${prefix}_text`, e.target.value)} />
          </div>
          <div>
            <label style={field}>Productos (4)</label>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {slots.map((v, i) => (
                <select key={i} className="input-dark" value={v} onChange={e => setSlot(i, e.target.value)} aria-label={`Producto ${i + 1}`}>
                  <option value="">Automático</option>
                  {options.map(p => <option key={p.id} value={p.id}>{p.in_stock ? '' : '(agotado) '}{p.name}</option>)}
                </select>
              ))}
            </div>
            <p style={{ margin: '6px 0 0', fontSize: 11, opacity: 0.6 }}>{autoHint} Los agotados o sin foto se saltan.</p>
          </div>
        </>
      )}
    </div>
  );
}
