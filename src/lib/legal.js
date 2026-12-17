/**
 * legal.js — rutas y fechas de las páginas legales de Divina Store.
 * Única fuente: la usan las páginas (React), el prerender del build y el sitemap en vivo (/api/sitemap).
 * JS puro (sin React) para que también lo importen Node y las funciones de Vercel.
 * Al cambiar el texto de una página legal, actualiza aquí su fecha (formato AAAA-MM-DD).
 */

export const PRIVACY_PATH = '/info/aviso-de-privacidad';
export const TERMS_PATH = '/info/terminos-y-condiciones';

export const PRIVACY_UPDATED = '2026-12-07';
export const TERMS_UPDATED = '2026-12-09';

export const LEGAL_EMAIL = 'info@divinastore.com.mx';

/** "2026-12-09" → "9 de diciembre de 2026" (sin depender de la zona horaria del navegador). */
export function legalDateLabel(iso) {
  const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const [y, m, d] = String(iso).split('-').map(Number);
  return `${d} de ${months[m - 1]} de ${y}`;
}

/** Páginas legales para el sitemap y el prerender. */
export const LEGAL_PAGES = [
  {
    path: PRIVACY_PATH,
    updated: PRIVACY_UPDATED,
    title: 'Aviso de Privacidad | Divina Store MX',
    description: 'Aviso de Privacidad Integral de Divina Store MX: qué datos personales recabamos, para qué los usamos, con quién los compartimos y cómo ejercer tus derechos ARCO o pedir que se borren.',
  },
  {
    path: TERMS_PATH,
    updated: TERMS_UPDATED,
    title: 'Términos y Condiciones de compra | Divina Store MX',
    description: 'Términos y Condiciones de Divina Store MX: productos 100% originales, precios en MXN con IVA, pago con tarjeta vía Stripe, formas de entrega, cancelaciones y productos dañados.',
  },
];
