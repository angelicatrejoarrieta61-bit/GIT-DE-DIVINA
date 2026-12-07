// Librería compartida de los endpoints del catálogo de Divina Store.
// Sin dependencias: usa el fetch nativo de Node 18+ y la API REST de Supabase.
// Solo LECTURA. Nunca usa la service_role key ni claves privadas.
//
// Variables de entorno necesarias en Vercel (basta con uno de los dos
// pares; el sitio usa los de VITE_):
//   SUPABASE_URL / VITE_SUPABASE_URL       -> https://zqxhatthhmjrakfqjngc.supabase.co
//   SUPABASE_ANON_KEY / VITE_SUPABASE_ANON_KEY -> la anon key PÚBLICA (la
//                          misma que ya usa el sitio en el navegador; está
//                          en el bundle JS público).
//                          NO es la service_role key.

export const SITE_URL = 'https://www.divinastore.com.mx';
export const STORAGE_BASE =
  'https://zqxhatthhmjrakfqjngc.supabase.co/storage/v1/object/public/divina-assets';

// Columnas públicas que se leen de la tabla `products`.
// A PROPÓSITO no se piden cost_price ni ningún dato interno.
const COLUMNS = [
  'id',
  'name',
  'slug',
  'description',
  'price',
  'compare_price',
  'brand',
  'image_url',
  'in_stock',
  'stock',
  'category',
].join(',');

/**
 * Lee el catálogo visible del sitio (el mismo filtro que usa la tienda:
 * in_stock = true, ordenado por fecha de creación descendente).
 * Devuelve los productos ya mapeados a un formato limpio.
 */
export async function getCatalogo() {
  const url =
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anonKey =
    process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      'Faltan las variables de entorno SUPABASE_URL y SUPABASE_ANON_KEY (o VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY) en Vercel.',
    );
  }

  const endpoint =
    `${url.replace(/\/+$/, '')}/rest/v1/products` +
    `?select=${encodeURIComponent(COLUMNS)}` +
    `&in_stock=eq.true&order=created_at.desc&limit=1000`;

  const res = await fetch(endpoint, {
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${anonKey}`,
      Accept: 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`Supabase respondió ${res.status} al leer products.`);
  }

  const rows = await res.json();
  return rows.map(mapProduct);
}

/** Mapea una fila de Supabase al formato público del catálogo. */
export function mapProduct(p) {
  const precio = Number(p.price) || 0;
  const precioAntes =
    p.compare_price != null && Number(p.compare_price) > precio
      ? Number(p.compare_price)
      : null;
  const enStock = p.in_stock === true && Number(p.stock) > 0;
  const imagen = p.image_url
    ? p.image_url.startsWith('http')
      ? p.image_url
      : `${STORAGE_BASE}/${p.image_url.replace(/^\/+/, '')}`
    : null;

  // Algunas descripciones vienen con HTML o saltos de línea: se limpian
  // para que el JSON y el CSV de Facebook queden en texto plano.
  const descripcionLimpia = (p.description || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    id: p.id,
    slug: p.slug,
    nombre: (p.name || '').trim(),
    marca: (p.brand || '').trim() || null,
    descripcion:
      descripcionLimpia ||
      `${(p.name || '').trim()} — ${(p.brand || 'Divina Store').trim()}. Skincare 100% original en Divina Store México.`,
    precio_mxn: precio,
    precio_antes_mxn: precioAntes,
    url_imagen: imagen,
    url_producto: `${SITE_URL}/producto/${encodeURIComponent(p.slug || '')}`,
    en_stock: enStock,
    stock: Number(p.stock) || 0,
  };
}

/** Precio en el formato que pide Facebook: "1670.00 MXN". */
export function precioFacebook(precio) {
  return `${Number(precio).toFixed(2)} MXN`;
}

/** Escapa un valor para CSV (comillas dobles duplicadas, campo entrecomillado). */
export function csvCell(value) {
  const s = value == null ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Genera el feed CSV con el formato que pide Facebook (catálogo de productos).
 * Columnas: id, title, description, link, image_link, price, sale_price,
 * availability, condition, brand, google_product_category.
 */
export function toCsv(items) {
  const headers = [
    'id',
    'title',
    'description',
    'link',
    'image_link',
    'price',
    'sale_price',
    'availability',
    'condition',
    'brand',
    'google_product_category',
  ];
  const lines = [headers.join(',')];
  for (const p of items) {
    lines.push(
      [
        csvCell(p.id),
        csvCell(p.nombre.slice(0, 150)),
        csvCell(p.descripcion.slice(0, 5000)),
        csvCell(p.url_producto),
        csvCell(p.url_imagen || ''),
        // Facebook: price = precio normal, sale_price = precio en oferta.
        csvCell(
          precioFacebook(
            p.precio_antes_mxn != null ? p.precio_antes_mxn : p.precio_mxn,
          ),
        ),
        csvCell(
          p.precio_antes_mxn != null ? precioFacebook(p.precio_mxn) : '',
        ),
        csvCell(p.en_stock ? 'in stock' : 'out of stock'),
        csvCell('new'),
        csvCell(p.marca || 'Divina Store'),
        csvCell('Health & Beauty > Personal Care > Cosmetics > Skin Care'),
      ].join(','),
    );
  }
  return lines.join('\r\n');
}
