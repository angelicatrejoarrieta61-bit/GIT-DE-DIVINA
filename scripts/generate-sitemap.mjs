/**
 * generate-sitemap.mjs — corre antes de `vite build`.
 * Lee Supabase y deja en scripts/.seo-data.json los datos que usa prerender-seo.mjs.
 * (Desde dic-2026 el sitemap es dinámico: /api/sitemap. Este script conserva su nombre para no tocar package.json.)
 */
import 'dotenv/config';
import { rm, writeFile } from 'node:fs/promises';
import { socialProfiles } from '../src/lib/seoRules.js';

const SITE_URL = 'https://www.divinastore.com.mx';
const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const supabaseUrl = rawSupabaseUrl?.trim().replace(/\/rest\/v1\/?$/, '').replace(/\/$/, '');
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  throw new Error('No se pueden leer los datos SEO: faltan las variables de Supabase.');
}

async function fetchRows(table, select, filter = '') {
  const endpoint = `${supabaseUrl.replace(/\/+$/, '')}/rest/v1/${table}?select=${encodeURIComponent(select)}${filter}`;
  const response = await fetch(endpoint, {
    headers: {
      apikey: supabaseKey,
      Authorization: `Bearer ${supabaseKey}`,
    },
  });
  if (!response.ok) {
    throw new Error(`No se pudieron leer ${table}: HTTP ${response.status}`);
  }
  const data = await response.json();
  return data;
}

// Consultas consecutivas: evita conexiones simultáneas innecesarias durante el build.
const collections = await fetchRows('collections', 'id,slug,name,description,image_url');
const products = await fetchRows('products', 'id,slug,name,brand,price,compare_price,description,benefits,image_url,images,in_stock,ean,category', '&in_stock=eq.true');
const posts = await fetchRows('blog_posts', 'slug,title,excerpt,cover_image,category,author,created_at', '&published=eq.true');

// Páginas de información creadas desde el admin (si falla, el build continúa sin ellas).
let pages = [];
let storeConfig = {};
try {
  const cfg = await fetchRows('store_config', 'key,value');
  const map = Object.fromEntries(cfg.map(r => [r.key, r.value]));
  // Sólo las redes del footer (para sameAs del schema de la tienda); nada más del config sale al build.
  storeConfig = Object.fromEntries(['footer_facebook_url', 'footer_x_url', 'footer_twitter_url', 'footer_instagram_url'].map(k => [k, map[k] || '']));
  const custom = JSON.parse(map.admin_custom_sections || '[]');
  pages = (Array.isArray(custom) ? custom : [])
    .filter(s => s?.type === 'page' && s?.key)
    .map(s => ({ slug: s.key, title: map[`page_${s.key}_title`] || s.label || s.key, body: map[`page_${s.key}_body`] || '' }));
} catch (err) {
  console.warn('Páginas de información omitidas del sitemap:', err?.message ?? err);
}

// El sitemap ya no se genera aquí: /sitemap.xml lo sirve /api/sitemap EN VIVO (src/lib/sitemapCore.js).
// Se borra el sitemap.xml estático de public/ para que no se publique y tape al de la función
// (en Vercel un archivo estático gana sobre los rewrites).
await rm(new URL('../public/sitemap.xml', import.meta.url), { force: true });

await writeFile(new URL('./.seo-data.json', import.meta.url), JSON.stringify({ supabaseUrl, collections, products, posts, pages, storeConfig }), 'utf8');
console.log(`Datos SEO listos para el prerender: ${products.length} productos, ${collections.length} colecciones, ${posts.length} artículos, ${pages.length} páginas (redes para sameAs: ${socialProfiles(storeConfig).length}). Sitemap: en vivo en ${SITE_URL}/sitemap.xml`);
