// SEO dinámico de Divina Store (sin dependencias: fetch nativo + API REST de Supabase).
//
//  loadSitemapData()  Solo lectura con la llave pública. Lo usa /api/sitemap.
//  seoRefresh()       Lo llama el cron de 10 min (sourcing-auto?job=tick). Con la llave de servicio:
//    1. Calcula una "huella" por producto y artículo (precio, nombre, foto, descripción, existencia…).
//    2. Si cambió, guarda la fecha real del cambio en seo_url_state → lastmod del sitemap.
//    3. Si hubo cambios, dispara un deploy en Vercel (Deploy Hook) como máximo cada SEO_REBUILD_HOURS
//       horas, para que el HTML prerenderizado (título, precio, Product schema) quede al día.
//    4. Ya publicado ese deploy, avisa a Bing/Yandex por IndexNow qué URLs cambiaron.
//
// Variables (Vercel): SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (ya existen),
//   VERCEL_DEPLOY_HOOK_URL (nueva, opcional: sin ella no reconstruye, lo demás funciona),
//   SEO_REBUILD_HOURS (opcional, por defecto 6).
// Tabla: seo_url_state (supabase/migrations/20261209120000_seo_url_state.sql).

import { createHash } from 'node:crypto';
import { SITE_URL } from '../../src/lib/seoRules.js';
import { productPath, postPath } from '../../src/lib/sitemapCore.js';

// Llave pública de IndexNow: debe existir el archivo public/<llave>.txt con el mismo texto.
export const INDEXNOW_KEY = 'f82f4a014a4e75c216c18f0e0447fb7d';

// Respaldo público (la misma anon key que ya va en el JS del sitio; ver api/_lib/catalogo.js).
const PUBLIC_URL = 'https://zqxhatthhmjrakfqjngc.supabase.co';
const PUBLIC_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InpxeGhhdHRoaG1qcmFrZnFqbmdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY1NjAwMDAsImV4cCI6MjA5MjEzNjAwMH0.6bC3XVEBl7VxdAovLSbyGCIYh67_z2A2VxFdBD1s52g';

const REBUILD_ROW = '#rebuild';          // fila de control en seo_url_state (no es una URL)
const SETTLE_MS = 10 * 60_000;           // tiempo para que Vercel publique el deploy antes de avisar a IndexNow

function clean(v) {
  return String(v || '').trim().replace(/^["']|["']$/g, '').trim();
}

function baseUrl() {
  return (clean(process.env.SUPABASE_URL) || clean(process.env.VITE_SUPABASE_URL) || PUBLIC_URL)
    .replace(/\/+$/, '').replace(/\/rest\/v1$/, '');
}

/** GET a la API REST con la llave pública; prueba las llaves en orden si una responde 401/403. */
async function publicGet(query) {
  const keys = [clean(process.env.VITE_SUPABASE_ANON_KEY), clean(process.env.SUPABASE_ANON_KEY), PUBLIC_ANON_KEY]
    .filter((k, i, all) => k && all.indexOf(k) === i);
  let last = 'sin respuesta';
  for (const key of keys) {
    const res = await fetch(`${baseUrl()}/rest/v1/${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    if (res.ok) return res.json();
    last = `Supabase ${res.status} en ${query.split('?')[0]}: ${(await res.text().catch(() => '')).slice(0, 160)}`;
    if (res.status !== 401 && res.status !== 403) break;
  }
  throw new Error(last);
}

/** Petición con la llave de servicio (solo servidor). */
async function serviceFetch(query, init = {}) {
  const key = clean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!key) throw new Error('Falta SUPABASE_SERVICE_ROLE_KEY en Vercel.');
  const res = await fetch(`${baseUrl()}/rest/v1/${query}`, {
    ...init,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`Supabase ${res.status} en ${query.split('?')[0]}: ${(await res.text().catch(() => '')).slice(0, 160)}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}

async function upsertState(rows) {
  if (!rows.length) return;
  for (let i = 0; i < rows.length; i += 500) {
    await serviceFetch('seo_url_state?on_conflict=path', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(rows.slice(i, i + 500)),
    });
  }
}

/* ───────────────────────── sitemap (lectura pública) ───────────────────────── */

export async function loadSitemapData() {
  const [collections, products, posts] = await Promise.all([
    publicGet('collections?select=id,slug,name&order=sort_order.asc'),
    publicGet('products?select=id,slug,name,image_url,images,category,created_at&in_stock=eq.true&order=created_at.desc&limit=2000'),
    publicGet('blog_posts?select=slug,created_at,updated_at&published=eq.true&order=created_at.desc&limit=2000'),
  ]);

  // Páginas /info creadas desde el admin. Si falla, el sitemap sale sin ellas.
  let pages = [];
  try {
    const cfg = await publicGet('store_config?select=key,value&key=eq.admin_custom_sections');
    const custom = JSON.parse(cfg?.[0]?.value || '[]');
    pages = (Array.isArray(custom) ? custom : []).filter((s) => s?.type === 'page' && s?.key).map((s) => ({ slug: s.key }));
  } catch (err) {
    console.warn('[seo] páginas /info omitidas:', err?.message ?? err);
  }

  // Fechas reales de cambio. Sin la migración, el sitemap usa la fecha de alta.
  const lastmods = new Map();
  try {
    const rows = await publicGet('seo_url_state?select=path,lastmod&limit=5000');
    for (const r of rows || []) if (!String(r.path).startsWith('#')) lastmods.set(r.path, r.lastmod);
  } catch (err) {
    console.warn('[seo] seo_url_state no disponible:', err?.message ?? err);
  }

  return { collections, products, posts, pages, lastmods, supabaseUrl: baseUrl() };
}

/* ───────────────────────── refresco programado (cron) ───────────────────────── */

const sha = (value) => createHash('sha1').update(JSON.stringify(value)).digest('hex');

function productSig(p) {
  return sha([p.name, p.brand, Number(p.price) || 0, Number(p.compare_price) || 0, p.in_stock === true,
    p.image_url || '', Array.isArray(p.images) ? p.images : [], p.description || '', p.benefits || '', p.category || '']);
}

function postSig(p) {
  return sha([p.title, p.excerpt || '', p.cover_image || '', p.updated_at || p.created_at || '']);
}

async function triggerRebuild(hookUrl) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const r = await fetch(hookUrl, { method: 'POST', signal: ctrl.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function submitIndexNow(paths) {
  if (!paths.length) return { status: 0, sent: 0 };
  const host = new URL(SITE_URL).host;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  try {
    const r = await fetch('https://api.indexnow.org/indexnow', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({
        host,
        key: INDEXNOW_KEY,
        keyLocation: `${SITE_URL}/${INDEXNOW_KEY}.txt`,
        urlList: paths.slice(0, 10_000).map((p) => `${SITE_URL}${p}`),
      }),
      signal: ctrl.signal,
    });
    // 200 = recibido, 202 = recibido (validando la llave). Otro código: se reintenta en el siguiente tick.
    return { status: r.status, sent: r.status === 200 || r.status === 202 ? paths.length : 0 };
  } catch (e) {
    return { status: 0, sent: 0, error: e?.message ?? String(e) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Revisa qué páginas cambiaron y mantiene el SEO al día. Nunca lanza: devuelve un resumen.
 * @returns {Promise<{ok:boolean, changed?:number, rebuild?:string, indexnow?:object, error?:string}>}
 */
export async function seoRefresh() {
  try {
    const now = new Date();
    const nowIso = now.toISOString();
    const hookUrl = clean(process.env.VERCEL_DEPLOY_HOOK_URL);
    const rebuildHours = Math.max(1, Number(process.env.SEO_REBUILD_HOURS) || 6);

    const [products, posts, stateRows] = await Promise.all([
      serviceFetch('products?select=slug,name,brand,price,compare_price,in_stock,image_url,images,description,benefits,category&limit=5000'),
      serviceFetch('blog_posts?select=slug,title,excerpt,cover_image,created_at,updated_at&published=eq.true&limit=5000'),
      serviceFetch('seo_url_state?select=path,sig,lastmod,submitted_at&limit=10000'),
    ]);

    const state = new Map((stateRows || []).map((r) => [r.path, r]));
    const current = [
      ...(products || []).filter((p) => p.slug).map((p) => [productPath(p), productSig(p)]),
      ...(posts || []).filter((p) => p.slug).map((p) => [postPath(p), postSig(p)]),
    ];

    // 1-2. Fecha real del cambio por URL.
    const changed = current
      .filter(([path, sig]) => state.get(path)?.sig !== sig)
      .map(([path, sig]) => ({ path, sig, lastmod: nowIso, submitted_at: state.get(path)?.submitted_at ?? null }));
    await upsertState(changed);
    for (const row of changed) state.set(row.path, row);

    // 3. Reconstrucción del HTML prerenderizado (máx. 1 cada N horas, solo si hubo cambios).
    const ctl = state.get(REBUILD_ROW);
    let dirty = ctl?.sig === 'dirty' || changed.length > 0;
    const lastBuild = Date.parse(ctl?.lastmod || '') || 0;
    let rebuild = dirty ? 'pendiente' : 'al día';
    if (dirty && !hookUrl) rebuild = 'sin VERCEL_DEPLOY_HOOK_URL';
    if (dirty && hookUrl && now.getTime() - lastBuild >= rebuildHours * 3600_000) {
      if (await triggerRebuild(hookUrl)) {
        dirty = false;
        rebuild = 'disparado';
        await upsertState([{ path: REBUILD_ROW, sig: 'clean', lastmod: nowIso, submitted_at: null }]);
      } else {
        rebuild = 'el Deploy Hook no respondió';
      }
    } else if (changed.length && ctl?.sig !== 'dirty') {
      await upsertState([{ path: REBUILD_ROW, sig: 'dirty', lastmod: ctl?.lastmod || new Date(0).toISOString(), submitted_at: null }]);
    }

    // 4. IndexNow: solo cuando el HTML nuevo ya está publicado (o no hay deploy hook que esperar).
    let indexnow = { status: 0, sent: 0, skipped: 'esperando deploy' };
    const settled = !hookUrl || (!dirty && now.getTime() - lastBuild >= SETTLE_MS && rebuild !== 'disparado');
    if (settled) {
      const due = current
        .map(([path]) => state.get(path))
        .filter((r) => r && (!r.submitted_at || Date.parse(r.submitted_at) < Date.parse(r.lastmod)));
      if (due.length) {
        const paths = [...new Set(['/', '/catalogo', ...due.map((r) => r.path)])];
        indexnow = await submitIndexNow(paths);
        if (indexnow.sent) await upsertState(due.map((r) => ({ path: r.path, sig: r.sig, lastmod: r.lastmod, submitted_at: nowIso })));
      } else {
        indexnow = { status: 0, sent: 0, skipped: 'sin cambios' };
      }
    }

    return { ok: true, changed: changed.length, rebuild, indexnow };
  } catch (e) {
    console.error('[seo] refresh', e);
    return { ok: false, error: e?.message ?? String(e) };
  }
}
