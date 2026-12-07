// Librería compartida de los endpoints del catálogo de Divina Store.
// Sin dependencias: usa el fetch nativo de Node 18+ y la API REST de Supabase.
// Solo LECTURA. Nunca usa la service_role key ni claves privadas.
//
// Variables de entorno en Vercel (opcionales: si faltan o están mal se usa
// el respaldo público de abajo; el sitio usa las de VITE_):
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

// Respaldo público: es la misma anon key que ya va en el bundle JS del
// sitio (cualquiera la ve con F12). Solo da lectura a lo que RLS permite.
const PUBLIC_URL = 'https://zqxhatthhmjrakfqjngc.supabase.co';
const PUBLIC_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpxeGhhdHRoaG1qcmFrZnFqbmdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY1NjAwMDAsImV4cCI6MjA5MjEzNjAwMH0.6bC3XVEBl7VxdAovLSbyGCIYh67_z2A2VxFdBD1s52g';

/** Quita espacios, comillas y saltos de línea que a veces se cuelan al pegar en Vercel. */
function clean(v) {
  return String(v || '').trim().replace(/^["']|["']$/g, '').trim();
}

/**
 * Lee el catálogo visible del sitio (el mismo filtro que usa la tienda:
 * in_stock = true, ordenado por fecha de creación descendente).
 * Devuelve los productos ya mapeados a un formato limpio.
 *
 * Prueba las llaves en orden (la del sitio primero) y si una responde
 * 401/403 pasa a la siguiente; así una variable vieja o mal pegada en
 * Vercel ya no tumba el catálogo.
 */
export async function getCatalogo() {
  const url = (
    clean(process.env.VITE_SUPABASE_URL) ||
    clean(process.env.SUPABASE_URL) ||
    PUBLIC_URL
  ).replace(/\/+$/, '').replace(/\/rest\/v1$/, '');

  const keys = [
    clean(process.env.VITE_SUPABASE_ANON_KEY),
    clean(process.env.SUPABASE_ANON_KEY),
    PUBLIC_ANON_KEY,
  ].filter((k, i, all) => k && all.indexOf(k) === i);

  const endpoint =
    `${url}/rest/v1/products` +
    `?select=${encodeURIComponent(COLUMNS)}` +
    `&in_stock=eq.true&order=created_at.desc&limit=1000`;

  let ultimoError = 'sin respuesta';
  for (const key of keys) {
    let res;
    try {
      res = await fetch(endpoint, {
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          Accept: 'application/json',
        },
      });
    } catch (e) {
      ultimoError = `fetch falló hacia ${url}: ${e && e.message ? e.message : e}`;
      continue;
    }
    if (res.ok) {
      const rows = await res.json();
      return rows.map(mapProduct);
    }
    const cuerpo = (await res.text().catch(() => '')).slice(0, 200);
    ultimoError = `Supabase respondió ${res.status} al leer products: ${cuerpo}`;
    if (res.status !== 401 && res.status !== 403) break;
  }
  throw new Error(ultimoError);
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
