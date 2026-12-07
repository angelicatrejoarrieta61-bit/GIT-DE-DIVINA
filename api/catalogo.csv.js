// GET /api/catalogo.csv  ->  Feed del catálogo de Divina Store en CSV.
// Este es el archivo que Facebook lee todos los días para mantener el
// catálogo actualizado solo (precios, stock y productos nuevos), sin que
// nadie tenga que subir nada a mano.
// Solo lectura: nunca escribe en la base de datos.
// Respaldo: si Vercel no resuelve esta ruta, usa /api/catalogo?format=csv

import { getCatalogo, toCsv } from './_lib/catalogo.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).send('Método no permitido. Usa GET.');
  }

  try {
    const items = await getCatalogo();
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="catalogo-divina-store.csv"',
    );
    res.setHeader(
      'Cache-Control',
      'public, s-maxage=3600, stale-while-revalidate=86400',
    );
    return res.status(200).send(toCsv(items));
  } catch (err) {
    console.error('[api/catalogo.csv]', err);
    return res
      .status(500)
      .send(`No se pudo leer el catálogo. ${err && err.message ? err.message : ''}`);
  }
}
