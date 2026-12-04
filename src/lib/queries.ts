import { supabase } from './supabase';
import type { Product, Collection, Order } from '../types';
import { writeCachedStoreConfig } from './storeBoot';
import { slugify } from './seoRules';

// ─── COLLECTIONS ────────────────────────────────────────────────
export const getCollections = async (): Promise<Collection[]> => {
  try {
    const { data, error } = await supabase
      .from('collections')
      .select('*')
      .order('sort_order');
    if (error) { console.error(error); return []; }
    return data ?? [];
  } catch (err) {
    console.error('getCollections error:', err);
    return [];
  }
};

export const getCollectionBySlug = async (slug: string): Promise<Collection | null> => {
  try {
    const { data } = await supabase
      .from('collections')
      .select('*');
      
    if (!data) return null;
    
    const lowerSlug = slug.toLowerCase();
    const matched = data.find(c => 
      (c.slug || '').toLowerCase() === lowerSlug ||
      (c.name || '').toLowerCase().replace(/\s+/g, '-') === lowerSlug ||
      slugify(c.name) === lowerSlug ||
      (c.id || '').toLowerCase() === lowerSlug
    );
    
    return matched || null;
  } catch (err) {
    console.error('getCollectionBySlug error:', err);
    return null;
  }
};

// ─── PRODUCTS ───────────────────────────────────────────────────
export const getProducts = async (limit = 48): Promise<Product[]> => {
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*, collection:collections!category(id,name,slug)')
      .eq('in_stock', true)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) { console.error(error); return []; }
    return data ?? [];
  } catch (err) {
    console.error('getProducts error:', err);
    return [];
  }
};

/**
 * Catálogo completo para la tienda: TODOS los productos (en venta y agotados), en venta primero.
 * Los agotados se muestran con "Agotado" y no se pueden agregar al carrito; así el catálogo no "desaparece"
 * cuando la revisión automática retira un producto sin proveedor.
 */
export const getCatalog = async (limit = 1000): Promise<Product[]> => {
  try {
    const { data, error } = await supabase
      .from('products')
      .select('*, collection:collections!category(id,name,slug)')
      .order('in_stock', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) { console.error(error); return []; }
    return data ?? [];
  } catch (err) {
    console.error('getCatalog error:', err);
    return [];
  }
};

export const getProductsByCollection = async (collectionSlug: string, opts: { includeOutOfStock?: boolean } = {}): Promise<Product[]> => {
  try {
    // 1. Intentar obtener la colección primero (falla si hay RLS en collections)
    const col = await getCollectionBySlug(collectionSlug);
      
    // 2. Traer productos con su colección anidada (con agotados si se pide, en venta primero)
    let q = supabase
      .from('products')
      .select('*, collection:collections!category(id,name,slug)');
    if (!opts.includeOutOfStock) q = q.eq('in_stock', true);
    const { data, error } = await q
      .order('in_stock', { ascending: false })
      .order('created_at', { ascending: false });
      
    if (error) { console.error(error); return []; }
    
    const allProducts = data ?? [];
    
    // 3. Filtrar localmente
    const lowerSlug = collectionSlug.toLowerCase();
    
    return allProducts.filter(p => {
      // Si la base de datos nos dio la colección, la usamos
      if (col && p.category === col.id) return true;
      
      // Si RLS bloqueó collections pero el join funcionó:
      if (p.collection) {
        const c: any = p.collection;
        if ((c.slug || '').toLowerCase() === lowerSlug) return true;
        if ((c.name || '').toLowerCase().replace(/\s+/g, '-') === lowerSlug) return true;
        if (slugify(c.name) === lowerSlug) return true;
      }
      
      return false;
    }).map(p => ({ ...p, collection: p.collection || col }));
  } catch (err) {
    console.error('getProductsByCollection error:', err);
    return [];
  }
};

export const getProductBySlug = async (slug: string): Promise<Product | null> => {
  try {
    const { data } = await supabase
      .from('products')
      .select('*, collection:collections!category(id,name,slug)')
      .eq('slug', slug)
      .single();
    return data;
  } catch (err) {
    console.error('getProductBySlug error:', err);
    return null;
  }
};

export const getBestSellers = async (limit = 8): Promise<Product[]> => {
  try {
    const { data } = await supabase
      .from('products')
      .select('*, collection:collections!category(id,name,slug)')
      .eq('in_stock', true)
      .contains('tags', ['TOP_HOME'])
      .order('created_at', { ascending: false })
      .limit(limit);
      
    // If no manually selected products, fallback to latest
    if (!data || data.length === 0) {
      const { data: fallback } = await supabase
        .from('products')
        .select('*, collection:collections!category(id,name,slug)')
        .eq('in_stock', true)
        .order('created_at', { ascending: false })
        .limit(limit);
      return fallback ?? [];
    }
    
    return data ?? [];
  } catch (err) {
    console.error('getBestSellers error:', err);
    return [];
  }
};

// ─── ADMIN PRODUCTS ─────────────────────────────────────────────
export const getAdminProducts = async (): Promise<Product[]> => {
  const { data, error } = await supabase
    .from('products')
    .select('*, collection:collections!category(id,name,slug)')
    .order('name');
  if (error) { console.error(error); return []; }
  return data ?? [];
};

export const updateProduct = async (id: string, updates: Partial<Product>): Promise<boolean> => {
  const { error } = await supabase
    .from('products')
    .update(updates)
    .eq('id', id);
  if (error) { console.error(error); return false; }
  return true;
};

export const createProduct = async (product: Partial<Product>): Promise<Product | null> => {
  const { data, error } = await supabase
    .from('products')
    .insert([product])
    .select()
    .single();
  if (error) { console.error(error); return null; }
  return data;
};

export const deleteProduct = async (id: string): Promise<boolean> => {
  const { error } = await supabase
    .from('products')
    .delete()
    .eq('id', id);
  if (error) { console.error(error); return false; }
  return true;
};

export const getProductsWithoutImage = async (): Promise<Product[]> => {
  const { data } = await supabase
    .from('products')
    .select('*')
    .eq('image_status', 'pending')
    .order('name');
  return data ?? [];
};

// ─── ORDERS ─────────────────────────────────────────────────────
export const createOrder = async (order: Omit<Order, 'id' | 'created_at'>): Promise<Order | null> => {
  const { data, error } = await supabase
    .from('orders')
    .insert([order])
    .select()
    .single();
  if (!error) return data;
  // Si aún no existen las columnas del cupón (migración pendiente), el pedido se guarda sin ellas
  // para no detener la venta.
  const missingCouponCols = 'coupon_code' in order
    && (error.code === 'PGRST204' || /coupon_code|discount_amount/.test(error.message || ''));
  if (missingCouponCols) {
    console.warn('[createOrder] Columnas de cupón no encontradas; ejecuta 20261025120000_coupons.sql');
    const { coupon_code: _c, discount_amount: _d, ...rest } = order;
    const retry = await supabase.from('orders').insert([rest]).select().single();
    if (!retry.error) return retry.data;
    console.error(retry.error);
    return null;
  }
  // Columna de forma de entrega pendiente (migración 20261204120000_orders_delivery.sql): se guarda sin ella;
  // el servidor toma la forma de entrega que manda el checkout.
  if ('delivery_method' in order && (error.code === 'PGRST204' || /delivery_method/.test(error.message || ''))) {
    const { delivery_method: _m, ...rest } = order as Record<string, unknown>;
    return createOrder(rest as Omit<Order, 'id' | 'created_at'>);
  }
  console.error(error);
  return null;
};
export const deleteUnpaidOrders = async (): Promise<boolean> => {
  const { error } = await supabase
    .from('orders')
    .delete()
    .not('status', 'in', '("paid","shipped","delivered")');
  if (error) { console.error('[deleteUnpaidOrders]', error); return false; }
  return true;
};
export const getOrders = async (): Promise<Order[]> => {
  const { data } = await supabase
    .from('orders')
    .select('*')
    .order('created_at', { ascending: false });
  return data ?? [];
};

export const updateOrderStatus = async (id: string, status: Order['status']): Promise<void> => {
  await supabase.from('orders').update({ status }).eq('id', id);
};

/** Borra los pedidos indicados. Devuelve cuántos se borraron (o null si hubo error). */
export const deleteOrders = async (ids: string[]): Promise<number | null> => {
  if (!ids.length) return 0;
  const { data, error } = await supabase.from('orders').delete().in('id', ids).select('id');
  if (error) { console.error('[deleteOrders]', error); return null; }
  return data?.length ?? 0;
};

/** Actualiza campos de un pedido (estado, envío, notas). */
export const updateOrder = async (id: string, patch: Partial<Order>): Promise<string | null> => {
  const { error } = await supabase.from('orders').update(patch).eq('id', id);
  if (error) { console.error('[updateOrder]', error); return error.message; }
  return null;
};

export const deleteAllOrders = async (): Promise<boolean> => {
  const { error } = await supabase.from('orders').delete().not('id', 'is', null); // Evita error de casteo de UUID
  if (error) { console.error(error); return false; }
  return true;
};

// ─── STORE CONFIG ────────────────────────────────────────────────
let storeConfigInFlight: Promise<Record<string, string>> | null = null;

/**
 * Configuración de la tienda. Las llamadas simultáneas comparten una sola
 * petición y el resultado se guarda localmente para el siguiente arranque.
 */
export const getStoreConfig = (): Promise<Record<string, string>> => {
  if (storeConfigInFlight) return storeConfigInFlight;
  storeConfigInFlight = (async () => {
    try {
      const { data, error } = await supabase.from('store_config').select('*');
      if (error) { console.error(error); return {}; }
      if (!data) return {};
      const cfg = Object.fromEntries(data.map(r => [r.key, r.value])) as Record<string, string>;
      writeCachedStoreConfig(cfg);
      return cfg;
    } catch (err) {
      console.error('getStoreConfig error:', err);
      return {};
    } finally {
      storeConfigInFlight = null;
    }
  })();
  return storeConfigInFlight;
};

export const setStoreConfig = async (key: string, value: string): Promise<void> => {
  await supabase.from('store_config').upsert({ key, value }, { onConflict: 'key' });
};
