/**
 * Entrega — una sola regla para carrito, checkout, ficha de producto y servidor (api/stripe.ts usa deliveryCost).
 * - Envío a domicilio (paquetería): $99 MXN; gratis cuando los productos (ya con descuento) suman $999 o más.
 * - DiDi Entrega: $70 fijo, solo CDMX.
 * - Recoger en sucursal (Pestalozzi 515, CDMX): gratis.
 * Cupón de envío (código ENVIO…): su monto se resta del costo de entrega, nunca más que lo que cuesta.
 */
import {
  SHIPPING_COST, FREE_SHIPPING_FROM, SHIPPING_ACTIVE, DIDI_COST, PICKUP_BRANCH, PICKUP_ADDRESS, deliveryCost,
} from './seoRules';

// Los montos viven en seoRules.js para que el SEO (también en el build) y el servidor usen exactamente los mismos.
export { SHIPPING_COST, FREE_SHIPPING_FROM, DIDI_COST, PICKUP_BRANCH, PICKUP_ADDRESS };

export type DeliveryMethod = 'envio' | 'didi' | 'sucursal';
export const DEFAULT_DELIVERY: DeliveryMethod = 'envio';
export const isDeliveryMethod = (v: unknown): v is DeliveryMethod => v === 'envio' || v === 'didi' || v === 'sucursal';

export const DELIVERY_INFO: Record<DeliveryMethod, { title: string; hint: string; eta: string }> = {
  envio: { title: 'Envío a domicilio', hint: `Paquetería a todo México · gratis desde $${FREE_SHIPPING_FROM}`, eta: '2 a 5 días hábiles' },
  didi: { title: 'DiDi Entrega', hint: 'Solo Ciudad de México · llega el mismo día', eta: 'Mismo día' },
  sucursal: { title: 'Recoger en sucursal', hint: `${PICKUP_BRANCH}, CDMX`, eta: 'Te avisamos cuando esté listo' },
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Costo de la forma de entrega para un subtotal de productos, sin cupón. */
export function baseShipping(subtotal: number, method: DeliveryMethod = DEFAULT_DELIVERY): number {
  return deliveryCost(method, subtotal);
}

/** Cuánto de la entrega cubre un cupón de envío (monto fijo o %), con tope en el costo. */
export function shippingCouponDiscount(type: 'percent' | 'fixed', value: number, subtotal: number, method: DeliveryMethod = DEFAULT_DELIVERY): number {
  const base = baseShipping(subtotal, method);
  if (base <= 0 || !value || value <= 0) return 0;
  const raw = type === 'percent' ? base * (Math.min(value, 100) / 100) : value;
  return round2(Math.min(raw, base));
}

/** Costo de entrega para un subtotal de productos (después de cupón), menos el descuento de envío. */
export function shippingFor(subtotal: number, shipDiscount = 0, method: DeliveryMethod = DEFAULT_DELIVERY): number {
  return round2(Math.max(0, baseShipping(subtotal, method) - (shipDiscount || 0)));
}

/** Cuánto falta para el envío a domicilio gratis (0 si ya aplica o si no es envío a domicilio). */
export function missingForFreeShipping(subtotal: number, method: DeliveryMethod = DEFAULT_DELIVERY): number {
  if (method !== 'envio') return 0;
  return !SHIPPING_ACTIVE || subtotal >= FREE_SHIPPING_FROM ? 0 : round2(FREE_SHIPPING_FROM - subtotal);
}

/** Total a cobrar: productos + entrega. */
export function orderTotal(subtotal: number, shipDiscount = 0, method: DeliveryMethod = DEFAULT_DELIVERY): number {
  return round2(subtotal + shippingFor(subtotal, shipDiscount, method));
}

/** ¿El estado elegido es Ciudad de México? (DiDi Entrega solo ahí). */
export const isCdmx = (state: string) => /^(cdmx|ciudad de m[eé]xico|distrito federal|df)$/i.test(String(state || '').trim());
