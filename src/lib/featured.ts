/**
 * featured.ts — Destacados de la tienda.
 * 1) Primero los que elegiste en el admin (etiqueta), en orden aleatorio.
 * 2) Si faltan, se completan al azar con productos en venta, repartidos por tipo de producto (colección),
 *    para que no salgan todos del mismo tipo. Cada visita cambia el orden.
 * Solo productos en venta (in_stock) y con foto.
 */
import type { Product } from '../types';

export function shuffle<T>(list: T[]): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const hasTag = (p: Product, tags: string[]) => (p.tags || []).some(t => tags.includes(t));

export function pickFeatured(products: Product[], opts: { pinnedTags: string[]; limit: number }): Product[] {
  const ok = products.filter(p => p.in_stock && p.image_url);
  const pinned = shuffle(ok.filter(p => hasTag(p, opts.pinnedTags)));
  const out = pinned.slice(0, opts.limit);
  if (out.length >= opts.limit) return out;

  // Relleno: uno por tipo de producto en cada vuelta
  const taken = new Set(out.map(p => p.id));
  const groups = new Map<string, Product[]>();
  shuffle(ok.filter(p => !taken.has(p.id))).forEach(p => {
    const k = String(p.category || 'otros');
    groups.set(k, [...(groups.get(k) || []), p]);
  });
  const lanes = shuffle([...groups.values()]);
  while (out.length < opts.limit && lanes.some(l => l.length)) {
    for (const lane of lanes) {
      const p = lane.shift();
      if (p) out.push(p);
      if (out.length >= opts.limit) break;
    }
  }
  return out;
}
