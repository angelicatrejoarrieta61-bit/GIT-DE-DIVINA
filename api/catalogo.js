// GET /api/catalogo  ->  Catálogo de Divina Store en JSON.
// Uso: apps, la tienda, integraciones. Lee en vivo de Supabase, así que
// siempre refleja los precios y el stock actuales del sitio.
//   ?format=csv  ->  devuelve el mismo catálogo en CSV (feed de Facebook).
// Solo lectura: nunca escribe en la base de datos.

import { getCatalogo, toCsv } from './_lib/catalogo.js';

const CACHE = 'public, s-maxage=3600, stale-while-revalidate=86400';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Método no permitido. Usa GET.' });
  }

  try {
    const items = await getCatalogo();

    if (req.query && req.query.format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Cache-Control', CACHE);
      return res.status(200).send(toCsv(items));
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', CACHE);
    return res.status(200).json({
      tienda: 'Divina Store',
      sitio: 'https://www.divinastore.com.mx',
      moneda: 'MXN',
      actualizado_en: new Date().toISOString(),
      total_productos: items.length,
      productos: items,
    });
  } catch (err) {
    console.error('[api/catalogo]', err);
    return res.status(500).json({
      error: 'No se pudo leer el catálogo.',
      detalle: err && err.message ? err.message : String(err),
    });
  }
}
