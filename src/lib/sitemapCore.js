/**
 * sitemapCore.js — arma el sitemap.xml de Divina Store.
 * Única fuente: lo usa /api/sitemap (en vivo, cada hora) y no depende del build.
 * JS puro (sin dependencias) para que lo importen las funciones de Vercel y Node.
 *
 * lastmod real por URL (Google ignora un lastmod que siempre es "hoy"):
 *  - producto   → última vez que cambió su precio, nombre, foto, descripción o existencia (tabla seo_url_state);
 *                 si aún no hay registro, su fecha de alta.
 *  - colección  → el cambio más reciente de sus productos.
 *  - inicio y catálogo → el cambio más reciente de toda la tienda.
 *  - blog       → updated_at / created_at del artículo; el índice, el más reciente.
 *  - legales    → fecha de actualización de src/lib/legal.js.
 *  - páginas sin fecha confiable → sin lastmod (mejor nada que una fecha falsa).
 */
import { SITE_URL, collectionPath, absoluteImage, cleanName } from './seoRules.js';
import { LEGAL_PAGES } from './legal.js';

const xmlEscape = (value) => String(value ?? '')
  .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;').replaceAll("'", '&apos;');

/** ISO → AAAA-MM-DD; null si no es fecha válida. */
function day(value) {
  if (!value) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null;
}

function latest(values) {
  const days = values.map(day).filter(Boolean).sort();
  return days.length ? days[days.length - 1] : null;
}

export const productPath = (p) => `/producto/${encodeURIComponent(p.slug)}`;
export const postPath = (p) => `/blog/${encodeURIComponent(p.slug)}`;

/**
 * @param {object} data
 * @param {Array} data.collections  id, slug, name
 * @param {Array} data.products     id, slug, name, image_url, images, category, created_at (solo en venta)
 * @param {Array} data.posts        slug, created_at, updated_at (solo publicados)
 * @param {Array} data.pages        slug (páginas /info creadas desde el admin)
 * @param {Map<string,string>} data.lastmods  ruta → fecha ISO del último cambio (seo_url_state)
 * @param {string} data.supabaseUrl para volver absolutas las fotos
 */
export function buildSitemapXml({ collections = [], products = [], posts = [], pages = [], lastmods = new Map(), supabaseUrl = '' }) {
  const productDay = (p) => day(lastmods.get(productPath(p))) || day(p.created_at);
  const byCollection = new Map();
  for (const p of products) {
    const list = byCollection.get(p.category) || [];
    list.push(productDay(p));
    byCollection.set(p.category, list);
  }
  const storeDay = latest(products.map(productDay));
  const blogDays = posts.map((p) => day(p.updated_at) || day(p.created_at));

  /** [ruta, lastmod | null, producto | null] */
  const entries = [
    ['/', storeDay],
    ['/catalogo', storeDay],
    ...collections.map((c) => [collectionPath(c), latest(byCollection.get(c.id) || [])]),
    ...products.map((p) => [productPath(p), productDay(p), p]),
    ['/blog', latest(blogDays)],
    ...posts.map((p, i) => [postPath(p), blogDays[i]]),
    ['/quienes-somos', null],
    ['/contacto', null],
    ['/programa-promocion', null],
    ...LEGAL_PAGES.map((pg) => [pg.path, pg.updated]),
    ...pages
      .filter((pg) => !LEGAL_PAGES.some((l) => l.path === `/info/${encodeURIComponent(pg.slug)}`))
      .map((pg) => [`/info/${encodeURIComponent(pg.slug)}`, null]),
  ];

  // Una sola entrada por URL (la primera gana: p. ej. dos colecciones con el mismo nombre).
  const unique = [...new Map(entries.map((e) => [e[0], e])).values()];

  const imageTags = (p) => {
    if (!p) return '';
    const list = [...new Set([p.image_url, ...(Array.isArray(p.images) ? p.images : [])].filter(Boolean))].slice(0, 5);
    return list.map((img) => `
    <image:image>
      <image:loc>${xmlEscape(absoluteImage(img, supabaseUrl))}</image:loc>
      <image:title>${xmlEscape(cleanName(p.name))}</image:title>
    </image:image>`).join('');
  };

  const body = unique.map(([path, lastmod, product]) => `  <url>
    <loc>${xmlEscape(SITE_URL + path)}</loc>${lastmod ? `
    <lastmod>${lastmod}</lastmod>` : ''}${imageTags(product)}
  </url>`).join('\n');

  return {
    count: unique.length,
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${body}
</urlset>
`,
  };
}
