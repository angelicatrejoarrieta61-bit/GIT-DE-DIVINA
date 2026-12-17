-- 17-dic-2026: página directa del proveedor por oferta vigilada.
-- La revisión automática (src/lib/sourcingServer.js · checkProduct) abre esta página con Bright Data Web Unlocker
-- y toma de ahí el precio de hoy y la existencia, sin depender de la búsqueda en Google.
-- Se llena sola (liga resuelta del anuncio de Google o liga pegada en Abastecimiento) o a mano en
-- Precios automáticos → Editar → "Página del producto". Se puede correr más de una vez.
alter table public.product_sources add column if not exists page_url text;
comment on column public.product_sources.page_url is 'Liga directa al producto en la tienda del proveedor (Amazon /dp/ASIN, Mercado Libre, etc.). La revisión automática lee aquí precio y existencia.';
