// GET /sitemap.xml (rewrite en vercel.json → /api/sitemap)
// Sitemap EN VIVO: lee Supabase en cada consulta (con caché de 1 h en el CDN de Vercel), así que un
// producto nuevo, uno que sale de venta o un artículo publicado se reflejan sin esperar a un deploy.
// La lógica del XML vive en src/lib/sitemapCore.js; los datos en api/_lib/seo.js. Solo lectura.

import { loadSitemapData } from './_lib/seo.js';
import { buildSitemapXml } from '../src/lib/sitemapCore.js';

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).send('Método no permitido.');
  }
  try {
    const data = await loadSitemapData();
    const { xml, count } = buildSitemapXml(data);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    res.setHeader('X-Sitemap-Urls', String(count));
    return res.status(200).send(req.method === 'HEAD' ? '' : xml);
  } catch (err) {
    // 503 + Retry-After: Google vuelve a intentar sin descartar el sitemap.
    console.error('[api/sitemap]', err);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Retry-After', '3600');
    return res.status(503).send('Sitemap no disponible por el momento.');
  }
}
