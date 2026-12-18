# Divina Store MX — Arquitectura y conexiones

**Actualizado:** 17 de diciembre de 2026 (precios automáticos: ya no retira productos, toma la oferta más cercana y reajusta el precio) · **Admin:** v1.3
**Sitio:** https://www.divinastore.com.mx · **Repo:** `angelicatrejoarrieta61-bit/GIT-DE-DIVINA` (rama `main`)

Este documento explica cómo está armado el sitio y con qué se conecta, para que quien lo siga editando no tenga que adivinar. Está escrito a partir del código real. Sustituye a `DEVELOPER_GUIDE.md` y `ESTRUCTURA_PROYECTO.md` (mayo 2026), que quedaron desactualizados (por ejemplo, mencionan una columna `sku` que no existe).

---

## 1. En una frase

Tienda en React (una sola página, SPA) alojada en **Vercel**, con datos en **Supabase**, cobro con **Stripe Checkout** (Clip hasta el 14-nov-2026, cuenta cancelada por Clip), correos con **Resend** y un buscador de proveedores que consulta Google Shopping a través de **Bright Data**. Se vende **sin inventario**: llega un pedido, el dueño busca dónde comprar el producto y decide él. Nada se compra ni se busca solo.

## 2. Mapa de conexiones

```
Navegador (React SPA)
 ├── Supabase (llave anónima)      datos de tienda, sesión del admin, imágenes
 ├── checkout.stripe.com          página de pago de Stripe (la tarjeta nunca toca Divina)
 └── /api/*  (funciones de Vercel, aquí viven las llaves secretas)
      ├── stripe            → API de Stripe (crear pago, consultar, cancelar) + webhook de Stripe
      ├── charge-clip       → API de Clip (solo consulta de pedidos viejos; la cuenta está cancelada)
      ├── clip-verify       → API de Clip (pedidos viejos, solo admin)
      ├── send-email        → Resend (correos) + Supabase
      ├── sourcing-search   → Bright Data (Google Shopping MX) + Supabase
      └── admin-users       → Supabase con llave de servicio
```

Regla de oro: **ninguna llave secreta va en el navegador**. Todo lo que empieza con `VITE_` es público; lo demás solo existe en las funciones `/api`.

## 3. Tecnología

| Pieza | Qué se usa |
|---|---|
| Interfaz | React 19, TypeScript 5.8, Vite 6, react-router 7 |
| Estilos | CSS propio por componente (BEM). Tailwind está instalado pero casi no se usa |
| Estado del carrito | zustand con persistencia en `localStorage` (`divina-cart`) |
| Iconos | lucide-react |
| Base de datos, sesión, archivos | Supabase (Postgres, Auth, Storage, Realtime) |
| Servidor | Funciones serverless de Vercel en `/api` (Node 24) |
| Pagos | Stripe Checkout (desde 16-nov-2026). Antes Clip México |
| Correo | Resend |
| Búsqueda de proveedores | Bright Data, zona SERP |
| Escáner de código de barras | @zxing/browser |
| SEO | react-helmet-async + prerenderizado en el build |

## 4. Carpetas que importan

```
api/                    funciones del servidor (Vercel)
src/
  App.tsx               todas las rutas
  main.tsx              arranque
  components/           Header, Footer, CartDrawer, StoreThemeProvider, Seo…
  sections/             bloques del Home (Hero, Categorías, Más vendidos)
  pages/                páginas públicas
  pages/admin/          panel de administración
  pages/blog/           blog público
  lib/                  conexión y lógica compartida (ver sección 5)
  store/cartStore.ts    carrito y cupón aplicado (valida contra la tabla coupons)
  styles/index.css      estilos globales y variables (éste es el que se carga)
scripts/                datos SEO y prerenderizado (corren en el build); el sitemap es en vivo (/api/sitemap)
supabase/migrations/    SQL que se ejecuta a mano en Supabase
public/                 imágenes fijas (checkout, favicon, og-image)
```

**Ojo con la raíz del repo:** tiene más de 500 archivos sueltos (`.liquid`, `.json` de idiomas, copias como `App-1.tsx`, `index-2.html`). Son restos de un tema de Shopify y de respaldos; **el build no los usa**. Solo cuentan `index.html`, `package.json`, `vercel.json`, `vite.config.ts`, los `tsconfig*` y las carpetas de arriba. `src/index.css` tampoco se carga (el bueno es `src/styles/index.css`).

## 5. Archivos de lógica (`src/lib`)

| Archivo | Para qué |
|---|---|
| `supabase.ts` | Cliente de Supabase, URLs de imágenes con tamaño (`getImageUrl`, `getImageSrcSet`), subida de imágenes |
| `queries.ts` | Lecturas y escrituras de productos, colecciones, pedidos y `store_config` |
| `storeBoot.ts` | Copia local de la configuración (arranque sin brinco), fondo de página, loader inicial |
| `sourcing.ts` | Tipos y utilidades del buscador de proveedores para el panel (reexporta `sourcingCore.js`) |
| `sourcingCore.js` (+ `.d.ts`) | **Lógica única de abastecimiento** (panel y servidor): coincidencia exacta, mensualidades, paquetes, vendedor de marketplace, proveedores autorizados, margen, piso de ganancia y precio objetivo. JS puro para que lo importen las funciones de Vercel |
| `sourcingServer.js` (+ `.d.ts`) | Solo servidor: Google Shopping vía Bright Data, directorio de tiendas, revisión de productos, verificación de pedidos, demanda y oportunidades |
| `autoApi.ts` | Panel ↔ `/api/sourcing-auto` y reglas de la automatización en `store_config` |
| `productEvents.ts` | Registra visitas y "agregar al carrito" por producto (`product_events`); no cuenta bots ni la vista previa del admin |
| `blog-queries.ts` | Lecturas y escrituras del blog |
| `promoterTracking.ts` | Guarda el código de promotora (`?ref=`) 30 días |
| `analytics.ts` | Eventos de Google Analytics |
| `coupons.ts` | Códigos de descuento: validación pública (`validateCoupon`), regla de cálculo (`couponDiscount`), CRUD del admin, usos y generador de códigos |
| `seoRules.js` (+ `seoRules.d.ts`) | **Única fuente de SEO**: títulos, descripciones vendedoras, Product schema, URL de colección, schema de la tienda y montos de envío. JS puro porque también lo usa el build en Node |
| `shipping.ts` | Regla de envío del carrito/checkout (reexporta los montos de `seoRules.js`) |
| `legal.js` | Rutas, fechas y textos SEO de Aviso de Privacidad y Términos (los usan las páginas, el prerender y el sitemap) |
| `sitemapCore.js` | Arma `sitemap.xml` con lastmod real (lo usa `api/sitemap.js`) |

## 6. Base de datos (Supabase)

| Tabla | Contenido |
|---|---|
| `products` | Catálogo. Columnas clave: `name, slug, brand, price, compare_price, image_url, images, collection_id, in_stock, stock, tags, ean, cost_price, fulfillment`. **No existe `sku`.** |
| `collections` | Categorías: `name, slug, image_url, description, sort_order` |
| `orders` | Pedidos. `status`: `pending` (sin pagar), `paid` (por enviar), `shipped`, `delivered`, `cancelled`. Envío: `shipping_carrier`, `tracking_number`, `tracking_url`, `shipped_at`. Avisos: `admin_notified_at`, `customer_notified_at`, `shipping_notified_at`. `internal_note` (nota que no ve el cliente). Cobro Clip: `clip_payment_id, clip_status, clip_status_code, clip_receipt_no, clip_auth_code, clip_card, clip_amount, clip_approved_at, clip_verified_at, clip_raw` — **solo los escribe el servidor** (un trigger ignora cambios del navegador y de la sesión del admin). Cupón: `coupon_code`, `discount_amount` |
| `coupons` | Códigos de descuento: `code` (único, mayúsculas), `description`, `discount_type` (`percent`/`fixed`), `discount_value`, `min_subtotal`, `max_uses`, `starts_at`, `ends_at`, `active`. Solo la lee y edita el admin; el público valida con la función `validate_coupon` |
| `store_config` | Configuración llave–valor de toda la tienda (ver sección 8) |
| `subscribers` | Correos del newsletter |
| `contact_messages` | Mensajes de los formularios de contacto |
| `blog_posts` | Artículos del blog |
| `promoters` | Programa de promotoras y sus códigos |
| `sourcing_searches` | Historial de búsquedas de proveedores |
| `sourcing_offers` | Ofertas encontradas en cada búsqueda |
| `sourcing_merchants` | Directorio de tiendas: sitio, días de envío, costo, confianza |
| `product_sources` | Proveedor elegido para un producto del catálogo |
| `transactions` | Solo la usan funciones de Clip antiguas (ver sección 9) |
| `seo_url_state` | SEO dinámico: huella y fecha real del último cambio por URL; fila `#rebuild` de control. Solo escribe el servidor |

**Imágenes:** bucket de Storage `divina-assets`.

**Etiquetas de producto (`tags`)** con significado especial:
- `TOP_HOME` — aparece en "Más vendidos" del Home
- `BADGE:<TEXTO>` — etiqueta visible sobre la foto (ej. `BADGE:NUEVO`)
- `REL_<slug>` — producto relacionado
- `bajo-pedido` — se compra al proveedor cuando hay venta

**Permisos (RLS):** las migraciones de este repo dan acceso total a cualquier usuario con sesión iniciada: no hay roles, sesión iniciada = administrador. Las reglas de las tablas más antiguas (`products`, `orders`, `subscribers`…) se crearon directo en Supabase y no están en el repo; revisarlas ahí antes de cambiarlas. Si algún día se da acceso a clientes con cuenta, esto hay que cambiarlo.

**Migraciones:** los archivos de `supabase/migrations/` **no se aplican solos**. Se pegan y ejecutan en Supabase → SQL Editor. Todos están escritos para poder correrse más de una vez.

## 7. Rutas

**Públicas:** `/`, `/catalogo`, `/coleccion/:slug`, `/producto/:slug`, `/blog`, `/blog/:slug`, `/quienes-somos`, `/contacto`, `/programa-promocion`, `/info/:slug` (páginas creadas desde el admin), `/info/aviso-de-privacidad` (**Aviso de Privacidad**, página fija en código: `PrivacyPage.tsx`; es la URL que va en Meta, Stripe y Google; `/privacidad`, `/aviso-de-privacidad` y `/politica-de-privacidad` redirigen a ella con 301; ancla `#eliminar-datos` para la URL de eliminación de datos de Meta), `/info/terminos-y-condiciones` (**Términos y Condiciones**, `TermsPage.tsx`; `/terminos` y `/terminos-y-condiciones` redirigen con 301). Rutas y fechas de ambas en `src/lib/legal.js`; enlaces en el checkout, el modal Legales y la barra inferior del footer. `/checkout`, `/pago-exitoso`, `/pago-error`, `/mi-pedido` (estado y seguimiento del pedido; ícono junto al carrito).

**Admin** (requiere sesión de Supabase; entrada en `/admin/login`):

| Ruta | Pantalla |
|---|---|
| `/admin` | Resumen: ventas del mes, por surtir, sin foto, mensajes |
| `/admin/reportes` | Pedidos y clientes: resumen, filtros, borrar, enviar con guía, etiqueta, campañas |
| `/admin/productos` | Catálogo unificado: precio, marca, fotos, badge, Home |
| `/admin/abastecimiento` | Buscador de proveedores · pestaña Tiendas (proveedores autorizados y días de entrega) |
| `/admin/automatizacion` | **Precios automáticos** (Catálogo): productos vigilados, pedidos por comprar (verificación en vivo) y reglas |
| `/admin/oportunidades` | **Oportunidades y resultados** (Catálogo): qué conviene vender y métricas por producto |
| `/admin/cupones` | **Códigos de descuento** (Ventas): crear, generar, editar, pausar y borrar cupones |
| `/admin/reportes?pagos=stripe` | Abre el modal **Pagos Stripe** dentro de Pedidos (menú lateral "Pagos Stripe" con el logo; cualquier `?pagos=` lo abre, también el antiguo `?pagos=clip`) |
| `/admin/config?section=…` | Diseño de la tienda. Menú "Tu tienda" en 3 subgrupos: **Sitio** (General, Inicio, Checkout) · **Colecciones** (fijas + creadas) · **Páginas** (Quiénes somos, Contacto + creadas). **Inicio** (`section=home&part=home-order`) muestra solo sus 4 bloques —Hero, Segmentos, Productos, Footer— con flechas para ordenarlos (`home_layout_order`, se guarda solo) y clic para editarlos; dentro de cada bloque hay pestañas para cambiar de bloque. Títulos del admin sin naranja: degradado perla → lima (`--adm-title-grad`) |
| `/admin/mensajes`, `/admin/newsletter`, `/admin/blog` | Clientes y contenido |
| `/admin/promotores`, `/admin/usuarios` | Promotoras y usuarios |

Como es una SPA, `vercel.json` redirige esas rutas a `/` para que no den 404 al abrirlas directo. **Si se agrega una ruta nueva con parámetro, hay que añadirla ahí.**

## 8. Cómo funciona la configuración de la tienda

Casi todo lo visual sale de la tabla `store_config`: logo, tipografías, textos e imagen del hero, posición de la tarjeta de cristal, menú, footer, orden del Home, fondo de página.

1. `StoreThemeProvider` lee la configuración y la convierte en variables CSS (`--logo-h`, `--hero-x`, `--page-bg`, fuentes…).
2. Se guarda una copia en `localStorage` (`divina_store_config_v1`). En la siguiente visita la tienda arranca con esa copia y después la refresca, por eso ya no brinca ni muestra textos provisionales.
3. En el admin, `AdminConfig.tsx` muestra la tienda en un iframe y le manda cada cambio con `postMessage` (`ADMIN_PREVIEW_UPDATE`); así se ve en vivo antes de guardar.
4. `AdminConfig` **guarda solo**, un segundo después de cada cambio, y escribe **todas** las llaves que tiene cargadas.

**Trampa importante:** por el punto 4, si otro componente escribe en `store_config` mientras `AdminConfig` está abierto, el autoguardado lo pisa. Para evitarlo, quien escriba desde fuera debe avisar con el evento `ADMIN_PATCH_EVENT` (definido en `AdminLayout.tsx`), que `AdminConfig` fusiona en su estado.

**Llaves nuevas más usadas:**
- `admin_custom_sections` — secciones creadas con "Añadir" (desde 3-dic-2026 el botón abre un globo pequeño junto a él, pide solo el título y crea una **colección** con el mismo formato que Cremas Faciales; las páginas de información creadas antes siguen funcionando)
- `page_<slug>_title`, `page_<slug>_body` — contenido de páginas `/info/<slug>`
- `page_bg_mode` (`default` / `solid` / `gradient`), `page_bg_c1`, `page_bg_c2`, `page_bg_c3`, `page_bg_angle` — fondo de la tienda
- `home_layout_order` — orden de bloques del Home

## 9. Pagos (Stripe, formulario dentro del sitio) — desde 16-nov-2026

Clip canceló la cuenta de forma definitiva el 14-nov-2026 (folio 05550506). El cobro pasó a **Stripe con Payment Element**: la tarjeta se captura **dentro del checkout de Divina** (Stripe la pinta en un iframe seguro; nunca toca nuestro servidor) y 3-D Secure sale en un modal en la misma página. Sin dependencias nuevas: `api/stripe.ts` usa la API REST de Stripe con `fetch`; el checkout carga `https://js.stripe.com/v3/` solo en `/checkout`.

1. **Checkout** (`CheckoutPage.tsx`): al abrir, monta el Payment Element en modo diferido (`elements({ mode: 'payment', amount, currency: 'mxn', paymentMethodTypes: ['card'] })`) con la apariencia de la tienda (colores del admin, tema plano, etiquetas flotantes). El botón "Pagar" se habilita cuando Stripe reporta la tarjeta completa. Si cambia el total (cupón), `elements.update({ amount })`.
2. **Al pagar:** valida envío → `elements.submit()` (Stripe valida la tarjeta) → crea el pedido `pending` → `/api/stripe · create` **recalcula el total en el servidor** (precios actuales, cupón con `validate_coupon`, envío; 409 `price_changed` / `unavailable` / `already_paid`) y crea el **PaymentIntent** (MXN, `payment_method_types: ['card']`, `metadata.order_id`, `receipt_email`, `shipping` con los datos del pedido para el antifraude) con `Idempotency-Key`; guarda `stripe_payment_intent` y devuelve `client_secret`.
3. **Cobro:** `stripe.confirmPayment({ elements, clientSecret, redirect: 'if_required' })` con `billing_details` del formulario. Si el banco pide autorizar, Stripe abre el 3-D Secure en un modal; no hay redirección.
4. **Aprobado:** el checkout llama `/api/stripe · status`; el servidor consulta el PaymentIntent (`expand[]=latest_charge`) y, si `status = 'succeeded'`, el monto coincide (±$0.50) y el intent es de ese pedido, lo marca `paid` (con tarjeta: marca · últimos 4 · crédito/débito en `payment_info.card`) y manda los avisos (`send-email` · `order-paid`). Luego carrito vacío, `purchase` en Analytics y `/pago-exitoso`. **El navegador nunca marca pagado.**
5. **Rechazado:** `confirmPayment` devuelve error → el checkout llama `/api/stripe · cancel` (cancela el PaymentIntent si aún se puede y el pedido con el motivo) y muestra "Tu banco no aprobó el pago…" sin salir de la página. Si algo falla antes de cobrar (total cambió, Stripe no respondió), el pedido también se cancela con el motivo.
6. **Webhook** (`POST /api/stripe` con `Stripe-Signature`, firma validada con `STRIPE_WEBHOOK_SECRET`, tolerancia 5 min): `payment_intent.succeeded` → misma regla del punto 4 (por si la clienta cerró la pestaña); `payment_intent.canceled` → cancelado; `payment_intent.payment_failed` → nota con el motivo. Si no se pudo escribir en la base responde 500 y Stripe reintenta.
7. **`/pago-exitoso`:** consulta `status` al abrir y cada 4 s mientras siga `pending` (pago en proceso); solo dice "aprobado" cuando el servidor lo confirmó.
8. **Candados en la base** (`20261116120000_orders_stripe.sql`): las columnas `stripe_*` solo las escribe el servidor; la llave pública (`anon`) **no puede** crear ni cambiar un pedido a `paid/shipped/delivered`. La sesión del admin sí puede (pagos por transferencia).
9. **Admin → Pedidos** (3-dic-2026): el estado del cobro sale de `payment_info` (`stripe_status`, `stripe_amount`, `card`, `stripe_refunded`, `stripe_disputed`, `stripe_error`, `stripe_decline_code`, `receipt_url`, `paid_at`); `stripe_payment_status = 'paid'` (columna de la versión con Checkout alojado) también cuenta. **Cobrado** y monto igual al total (±$0.50) habilita "Enviar pedido".
10. **`/api/stripe · verify`** (requiere sesión del admin, `Authorization: Bearer <token>`): hasta 25 pedidos por llamada (sin ids: los de 60 días con cobro). Consulta el PaymentIntent con `latest_charge`, aplica la regla del punto 4 (si Stripe cobró un pedido "Sin pagar", lo pasa a pagado y avisa) y guarda en `payment_info` tarjeta, recibo, reembolsado, disputa, motivo de rechazo y modo (prueba/real). Pedidos la llama sola al abrir para los cobros sin estado final o pagados sin tarjeta.

**Variables (Vercel):** `STRIPE_SECRET_KEY` (sk_…), `STRIPE_WEBHOOK_SECRET` (whsec_…), `VITE_STRIPE_PUBLISHABLE_KEY` (pk_…, pública por diseño).
**Webhook en Stripe:** Developers → Webhooks → endpoint `https://www.divinastore.com.mx/api/stripe` con `payment_intent.succeeded`, `payment_intent.payment_failed`, `payment_intent.canceled`.
**Prueba:** con llaves `test`, tarjeta `4242 4242 4242 4242` (3DS: `4000 0027 6000 3184`; rechazo: `4000 0000 0000 0002`). Nunca probar con tarjetas reales en producción. Guía completa: `STRIPE_INTEGRATION_TODO.md`.

## 9 (histórico). Pagos (Clip) — cuenta cancelada el 14-nov-2026

Lo de abajo describe cómo funcionaba Clip. Ya no cobra. `charge-clip` y `clip-verify` se conservan solo para consultar pedidos viejos.

Flujo actual, en `CheckoutPage.tsx`:

1. El SDK de Clip (cargado en `index.html`) pinta el formulario de tarjeta con `VITE_CLIP_API_KEY`.
2. Al pagar, el SDK devuelve un **token** de la tarjeta. Los datos de la tarjeta nunca pasan por nuestro servidor.
3. Se crea el pedido en `orders` con estado `pending`.
4. Se llama a `/api/charge-clip`, que cobra en `api.payclip.com/payments` con las llaves secretas. Manda a Clip los datos de la clienta tomados del pedido en el servidor (nombre y apellidos, celular a 10 dígitos, calle, colonia, ciudad, estado, CP, referencia), `external_reference` = id del pedido y `return_url` = `/pago-exitoso?order=<id>`. Si Clip no acepta ese formato (400/422 sin crear el cobro), reintenta solo con lo mínimo. **No se manda `statement_descriptor`.**
5. `charge-clip` guarda en el pedido lo que respondió Clip (aprobado, pendiente o rechazado) en las columnas `clip_*`: id del pago, estado, `status_detail.code`, `receipt_no`, tarjeta (marca, últimos 4, banco), monto y fecha. Si Clip aprueba, **marca el pedido como `paid` desde el servidor**. El navegador también lo marca, como respaldo, pero eso no habilita el envío.
6. **Pendiente de autorización del banco (3-D Secure)** — decisión del 10-nov-2026, reemplaza la del 29-oct: `charge-clip` responde **202 `bank_authorization`** con `action_url` (= `pending_action.url` de Clip, código `PE-3DS01`) y **no cancela** el pedido. Como pide la documentación de Clip (`developer.clip.mx/llms-full.txt` → "Autenticación 3DS — SDK"), el checkout abre esa liga **dentro de un iframe** (modal `cv2-bank`, 940×940 o pantalla completa en celular; **no se redirige**: como página completa la liga de Clip se queda en blanco con `EventTimeoutError`), escucha el `postMessage` del iframe (validando el origen) y consulta el resultado en el servidor (`charge-clip` · `action: status`); además consulta cada 5 s como respaldo. Aprobado → avisos, carrito vacío y `/pago-exitoso`. Rechazado (`RE-3DS01`) → mensaje en el checkout para reintentar. El cobro manda `prevention_data.session_id` y `user_agent` de `card.preventionData()` del SDK. **`CLIP_REQUEST_3DS`** (Vercel, opcional): `false` pide a Clip omitir 3DS, `true` lo pide siempre; sin definir, decide el antifraude de Clip. Nunca se marca pagado algo que Clip no aprobó. **Rechazado o error:** 402 `payment_failed`, el pedido se cancela y la clienta ve "Tu compra no fue satisfactoria. Intenta con otra tarjeta."
6 bis. **Confirmación del pendiente**, por tres vías, todas con la misma regla (aprobado y monto correcto → `paid` + avisos; `rejected/cancelled/refunded` en Clip con el pedido sin pagar → `cancelled`):
   - `/pago-exitoso` llama a `charge-clip` con `{ action: 'status', orderId }` al abrir y cada 4 s mientras siga pendiente (máx. 20 min; Clip cancela una autorización no completada en ~15 min, código `CA-AUT01`).
   - El cron de 10 min (`sourcing-auto?job=tick`) llama a `charge-clip` con `{ action: 'sweep' }` + `x-cron-token`: revisa los pendientes de las últimas 24 h (máx. 20), aunque la clienta haya cerrado la página.
   - `clip-verify` (admin).
6 ter. **Diagnóstico del cobro, sin abrir Supabase** (11-nov-2026): cada intento deja un rastro en `orders.clip_raw._divina` (sin token ni número de tarjeta): paso (`not_sent`, `sending`, `answered`, `no_payment`, `error`), qué se envió (monto, IP, si se pidió 3DS, si iba la huella `session_id`, qué datos de la clienta, si hubo reintento mínimo) y la primera respuesta de Clip. El rastro se escribe **antes** de llamar a Clip, así que un pedido "Sin cobro" siempre dice por qué. `clip-verify` y `charge-clip` lo conservan al refrescar. `clip-verify` devuelve `diag` por pedido y el admin lo muestra en **Pedidos → detalle → Pago Clip → Consultar a Clip / Ver diagnóstico**, con el significado de cada código (`RE-ISS99` = error genérico: Clip no indica el motivo; los rechazos reales del banco traen código propio, p. ej. `RE-ISS01` fondos, `RE-ISS08` límite). Si el total no se puede confirmar (precio cambió, producto no disponible), el pedido se cancela con el motivo en lugar de quedar "Sin pagar".
7. El checkout y `/pago-exitoso` piden a `/api/send-email` el aviso `order-paid` (ver sección 11).
8. **Confirmación con Clip** (`/api/clip-verify`, requiere sesión del admin): consulta `GET https://api.payclip.com/payments/{id}` y actualiza las columnas `clip_*`. Si Clip aprueba (con el monto correcto) un pedido "Sin pagar" o cancelado, lo pasa a pagado y manda los avisos (`send-email` · `order-paid`); si Clip lo rechazó o canceló y seguía sin pagar, lo cancela. Pedidos la llama sola al abrir (para los cobros sin estado final) y desde los botones "Consultar a Clip" / "Verificar todo con Clip".
9. **Después de pagar** (`/pago-exitoso?order=<id>`): agradecimiento y, al final, el **resumen completo** (número copiable, avance Pagado → Preparando → En camino → Entregado, productos con foto, subtotal, descuento, envío, total y dirección). El pedido queda guardado en el navegador para verlo en **Mi pedido**. Mientras el banco no responde muestra "Confirmando tu pago con el banco…" y se actualiza sola; solo dice "aprobado" cuando Clip lo aprobó (entonces vacía el carrito y pide los avisos). Si Clip lo rechazó o canceló, dice "Tu compra no fue satisfactoria".

**Número de autorización:** la documentación pública de Clip no lista un campo de código de autorización; se guarda `receipt_no` (recibo de Clip) y, si Clip llega a mandar `authorization_code`, también. La respuesta completa (sin el token) queda en `clip_raw` para revisar qué campos manda Clip en realidad.

**Código antiguo de Clip borrado el 16-nov-2026:** `api/clip-payment.ts`, `api/clip-card-token.ts`, `api/clip-installments.ts`, `api/clip-webhook.ts`, `api/create-payment.ts`, `api/test-clip.ts`, `src/hooks/useClipPayment.ts` y `src/components/CheckoutModal.tsx/.css` (no se usaban). El SDK de Clip se quitó de `index.html`.

**Entrega (4-dic-2026)** — reemplaza la regla de envío de abajo: el carrito tiene un modal **Opciones de envío** (fila "Envío · Cambiar"), y el checkout repite la elección (`src/components/DeliveryOptions.tsx`): **Envío a domicilio $99** (gratis desde $999), **DiDi Entrega $70 fijo, solo CDMX**, **Recoger en sucursal gratis** (Suc. Pestalozzi 515, CDMX; el checkout no pide domicilio). Montos en `seoRules.js` (`SHIPPING_COST`, `DIDI_COST`, `deliveryCost`), que usan carrito, checkout, ficha y `api/stripe.ts`. La elección vive en el carrito (`cartStore.delivery`), se guarda en `orders.delivery_method` (migración `20261204120000_orders_delivery.sql`; sin ella el pedido se guarda igual y el servidor usa `deliveryMethod` del checkout) y el admin la propone en "Enviar pedido". El servidor rechaza DiDi fuera de CDMX (409 `delivery_area`). Los cupones `ENVIO…` descuentan del costo de la entrega elegida.

**Catálogo con filtros (4-dic-2026):** `/catalogo` tiene buscador, Filtros (tipo con conteo, precio por rangos, marca, solo disponibles, en oferta), Ordenar (destacados, precio menor/mayor, mayor descuento, nombre, más nuevos), etiquetas de filtros activos y "Limpiar todo". Todo vive en la URL (`?q=&tipo=&marca=&precio=&orden=&disp=1&oferta=1`). Disponibles siempre primero.

**Envío** (`src/lib/shipping.ts`, única fuente de la regla): **$120 MXN con IVA** por pedido si los productos (ya con cupón) suman menos de **$999**; desde $999 es gratis. Se suma al total que se cobra en Clip y que se guarda en `orders.total`. El carrito y el checkout muestran Subtotal, Descuento, Envío (o "Gratis") y una barra de "te faltan $X para envío gratis"; la ficha de producto dice "Envío $120 · gratis desde $999". No hay columna aparte para el envío en `orders`.

**Cupón:** se administra en `/admin/cupones` (ver sección 9 bis). El descuento se aplica a los productos **antes** del envío, así que puede cambiar si el pedido llega o no a envío gratis.

## 9 bis. Códigos de descuento (`/admin/cupones`)

Archivos: `src/pages/admin/AdminCoupons.tsx` + `AdminCoupons.css` (clases `.cpn-*`), `src/lib/coupons.ts`, `src/store/cartStore.ts`. Migración: `supabase/migrations/20261025120000_coupons.sql`.

- **Tipos:** porcentaje (1–100 %) o monto fijo en pesos. El descuento nunca supera el subtotal de productos.
- **Condiciones opcionales:** compra mínima, límite de usos, fecha de inicio y de fin. Interruptor Activo/Pausado.
- **Usos:** se cuentan en `orders.coupon_code` **solo con pedidos pagados, enviados o entregados**. Si se cambia el código de un cupón ya usado, el conteo empieza en cero (el admin lo avisa).
- **Estados en la lista:** Vigente, Programado, Pausado, Vencido, Agotado; fichas de vigentes, usos pagados, descuento otorgado y ventas con cupón; buscador, filtros, copiar código, editar, borrar con confirmación, "Generar código" (formato `DIVINA-XXXXXX`, sin 0/O/1/I).
- **En la tienda:** carrito y checkout llaman a `validate_coupon(código, subtotal)` (función `security definer`; el público no puede listar la tabla). Mayúsculas/espacios no importan. Mensajes: no válido, pausado, aún no vigente, vencido, agotado, compra mínima.
- **Revalidación:** el cupón guardado en el carrito se vuelve a validar al abrir el carrito, al entrar al checkout y **justo antes de cobrar**. Si ya no aplica, se quita y se avisa; el cobro no sigue hasta que la clienta vea el nuevo total. Si el carrito baja del mínimo, el cupón se conserva pero no descuenta y se muestra el aviso.
- **Pedido:** se guardan `coupon_code` y `discount_amount`. Si la migración no se ha corrido, el pedido se guarda sin esas columnas (no se detiene la venta) y la tienda acepta solo `DESCUENTO202610` (10 %) como respaldo.
- **Carritos viejos:** la versión anterior guardaba `discountPercentage` en `localStorage` (`divina-cart`); el store la convierte sola al formato nuevo (versión 1).
- **Límite actual:** el servidor (`/api/charge-clip`) cobra el monto que manda el navegador y no recalcula precios ni cupón. Ver sección 18.

## 10. Buscador de proveedores (Abastecimiento)

**Objetivo:** dado un producto, encontrar en qué tiendas de México se vende, a qué precio, y cuánto margen deja. Solo busca cuando el administrador presiona Buscar.

**Recorrido de una búsqueda:**

1. `AdminSourcing.tsx` envía a `/api/sourcing-search` el texto (nombre, marca o código de barras) junto con el token de sesión del admin.
2. La función valida la sesión, aplica un límite de uso y revisa si esa búsqueda ya se hizo en las últimas **6 horas**; si es así, devuelve lo guardado sin gastar consulta.
3. Si no, hace **dos consultas a Google México en paralelo** vía Bright Data: la búsqueda normal (`google.com/search?q=…&gl=mx`), de donde toma el carrusel **"Productos patrocinados"** (`top_pla`, `jackpot_pla`, `bottom_pla`; ahí suele salir Amazon MX), y la pestaña Shopping (`udm=28`, campo `shopping`). Junta ambas, quita duplicados (misma tienda, título y precio) y, si una de las dos falla, usa la otra. Las búsquedas guardadas antes de `CACHE_VALID_FROM` no se reutilizan. La respuesta trae `sources` (cuántos productos vinieron de patrocinados y de Shopping, y el error si alguno falló) y la pantalla lo muestra junto a "Consultado hace…".
4. Limpia los datos: precio en pesos, piezas por paquete, nombre de la tienda y su sitio web cuando se conoce.
5. Guarda la búsqueda (`sourcing_searches`), las ofertas (`sourcing_offers`) y actualiza el directorio de tiendas (`sourcing_merchants`).
6. De vuelta en el navegador, `src/lib/sourcing.ts` clasifica cada oferta como **exacta**, **probable** o **no confirmada** (compara marca, tamaño, variante), suma el envío de la tienda y calcula el margen contra el precio de venta, descontando la comisión de Clip.
7. Desde ahí el producto se puede agregar al catálogo (con sus fotos) o vincular a uno existente.

**Lo que Bright Data entrega por oferta:** título, precio, precio anterior, tienda, calificación, número de reseñas, imagen pequeña y un enlace a la página de Google.

**Lo que NO entrega** (límites reales, no errores):
- El enlace directo a la tienda. Por eso el botón "Verificar" abre una búsqueda de Google limitada al sitio de la tienda.
- Código de barras, costo de envío ni días de entrega. Esos datos de envío se capturan a mano una vez por tienda en la pestaña Tiendas.
- Google a veces responde con captcha o tarda. La función hace **un solo intento** con un tope de 55 s; si falla, se vuelve a presionar Buscar. (Una versión con reintentos automáticos se preparó pero no está en `main`.)

**Costo:** cada búsqueda nueva consume saldo de Bright Data. El caché de 6 horas existe para no pagar dos veces lo mismo.

**Comparador (desde 29-oct-2026, `sourcingCore.js`):** además de marca, línea, tamaño, SPF y forma:
- **Mensualidades** ("12 x $45", "$45/mes", "3 MSI"): se detectan; si se conoce el número de pagos se calcula el total. Una oferta en mensualidades nunca cuenta como costo ni como precio de mercado.
- **Paquetes** ("2 piezas", "pack de 3", "2 x 50 ml", "x2", "trío"): se compara por pieza. Un "kit de 2" del mismo producto es paquete, no otra variante.
- **Excluidos siempre:** usado, reacondicionado, réplica, imitación, genérico, tester, muestra, decant, sin caja, caducado. Tamaño mini/viaje es otra variante.
- **Vendedor de marketplace** ("Amazon.com.mx - Vendedor X") se guarda en `sourcing_offers.seller`.
- **Tu propia tienda** ("Divina") nunca cuenta como competencia ni proveedor.
- **Dos precios juntos** ("$600.00 $300.00", lista tachada + oferta): se toma el más bajo y el otro queda como precio anterior (caso real: CeraVe Gel Limpiador 473 ml en Amazon salía a $600 en lugar de $300).
- **Precio real de hoy:** Google a veces pone el precio de lista como principal y la oferta aparte ("MXN 300.00 ahora"). `effectivePrice` toma la oferta ("ahora $X" = X; "ahorra $X" = principal − X; nunca mensualidades) y guarda el de lista como precio anterior. En la tabla se ve el precio de hoy con **−%** y el anterior tachado; el aviso indica que la oferta se revisa cada N horas y tu precio se ajusta solo.
- **Resultados como en Google, sin ocultar nada (29-oct-2026):** se muestran **todas** las ofertas que devuelve Google Shopping. Primero el mismo producto (exactas y probables) del **precio actual más barato al más caro**; abajo, atenuados y con etiqueta, otros tamaños o productos. Nada se oculta por defecto (filtros opcionales). Sin recuadros de foto vacíos ni textos de "sin dato".
- **Tamaño de la liga:** un número suelto de la búsqueda ("… Espumoso 473", típico de las ligas de Amazon) se toma como tamaño: un anuncio que no dice tamaño sigue siendo **Exacta**; uno con otro tamaño (88 ml, 236 ml) es **No confirmada**.
- **Precio sugerido = costo + ganancia a media banda:** si no escribes precio, la **Ganancia** se calcula con el precio que deja la mitad de la banda (`auto_min_margin_pct`–`auto_max_margin_pct`, 25–35 % → 30 %) sobre la oferta exacta más barata. Ya no se usa el precio de mercado. **+ Mi stock** está disponible en cualquier oferta con precio y propone ese precio para la oferta elegida, con el rango mínimo–máximo.
- **Buscar por enlace:** en Abastecimiento se puede pegar el enlace de Amazon, Mercado Libre u otra tienda; se convierte en la búsqueda del producto (`queryFromUrl`).
- **Guarda lo que elegiste:** con **+ Mi stock** (o "Agregar a mis productos") se guarda en `products.search_query` **la misma búsqueda que hiciste** (si pegaste una liga, la búsqueda que salió de ella) y en `product_sources` la oferta elegida (tienda, título, liga, costo). La revisión automática repite esa búsqueda y sigue esa oferta. El producto queda con `auto_price = true` y se revisa en los siguientes 10 min.

## 10 bis. Abastecimiento automático (`/admin/automatizacion`, `/admin/oportunidades`)

Migración: `supabase/migrations/20261029120000_sourcing_auto.sql` (se aplica sola con la Action de GitHub). Función: `api/sourcing-auto.ts` (60 s). Lógica: `src/lib/sourcingServer.js` + `sourcingCore.js`.

**1. Proveedores válidos.** Solo se le compra a tiendas `authorized = true` (empresas grandes; se marcan solas Amazon MX, Mercado Libre, Liverpool, Palacio, Sephora, Sanborns, Walmart, Bodega Aurrera, Sam's, Costco, Chedraui, Soriana, Farmacias del Ahorro, San Pablo, Benavides, Guadalajara, Coppel e ISDIN), no descartadas y que **entreguen en `auto_max_delivery_days` días (1 = día siguiente)**. Los días de entrega y el costo de envío se capturan una vez por tienda en Abastecimiento → Tiendas; **sin días capturados la tienda no se usa**. Campos nuevos: `authorized`, `is_marketplace`, `conditions`.

**2. Revisión cada 5 h de la misma oferta.** Supabase `pg_cron` (job `divina-sourcing-tick`, cada 10 min) llama a `https://www.divinastore.com.mx/api/sourcing-auto?job=tick` con el header `x-cron-token` (secreto generado en la base, tabla `private.app_secrets`; solo la llave de servicio puede validarlo con `sourcing_cron_token_ok`). Cada llamada revisa hasta 3 productos **bajo pedido, con oferta elegida y Automatizar encendido** cuya última revisión tenga más de `auto_check_hours` horas. Por producto (`checkProduct`):
1. Repite la búsqueda guardada (`search_query`; si no hay, el título de la oferta elegida y luego marca + nombre; máx. 2 búsquedas) y localiza **la misma oferta** (`findTrackedOffer`: misma tienda —Amazon MX = Amazon.com.mx— y mismo producto: misma liga o título con ≥ 60 % de las mismas palabras, sin otro tamaño/variante; gana el título más parecido). El precio es el de hoy, con la oferta aplicada.
2. Si ya no aparece (**regla del 17-dic-2026: no retirar, reajustar**): toma la oferta del mismo producto (exacta o probable; nunca otra marca, usado, réplica, mensualidades ni precio sospechoso) **más cercana al costo anterior**, en este orden: misma tienda (p. ej. Amazon) → tienda autorizada/confiable → cualquier tienda no descartada. Si las búsquedas guardadas no dan nada, hace una **búsqueda amplia** (marca + nombre). El precio se reajusta con `bandPrice` para conservar la ganancia **aunque suba** ("Cambió de proveedor: A → B (misma tienda / tienda autorizada / otra tienda)").
3. Solo si **dos revisiones seguidas** no encuentran el producto en ninguna tienda se **retira de la venta** (`in_stock = false`, `auto_hidden = true`); la primera vez sigue en venta ("Sin oferta · se reintenta"). Vuelve solo cuando aparece una oferta. Si Google no responde, **nunca** se retira ni se cambia el precio. Lo que falló (`error`, `sin_datos`, `sin_proveedor`) se reintenta a los **45 min**, no a las N horas (`dueProducts`). Migración `20261217120000_recheck_hidden_products.sql`: manda a revisar de inmediato los que la regla anterior había retirado.
0 bis. **La liga manda (17-dic-2026, tarde):** Precios automáticos es donde se fija el precio que ve la gente. Cada producto tiene su **liga del proveedor** debajo del nombre (se edita ahí). Al guardarla, `api/sourcing-auto?job=page-set` → `setProductPage`: abre la página, toma tienda, título de la oferta, precio de hoy y existencia, pone el **costo** y recalcula la **venta con la mitad de la banda** de tus reglas (ej. Amazon $215 → $387 con 28–40.5 %), y queda vigilando esa página (cualquier cambio, aunque sea $1, mueve la venta con el costo). **Agregar nuevo producto** (botón grande arriba) abre `AddByUrlModal.tsx`: pegas la liga → `page-read` lee título, marca, foto, precio y precio de lista → editas → `page-add` (`addProductFromPage`) crea el producto bajo pedido, sube la foto a `divina-assets` y deja el proveedor con `page_url`. En **Abastecimiento**, pegar una liga abre el mismo modal (ya no busca en Google). Panel **Editar**: título, marca, precio anterior, precio de venta y búsqueda de respaldo. Lectura de páginas: Bright Data Web Unlocker (`BRIGHTDATA_UNLOCKER_ZONE`) y, si no hay zona o falla, lectura directa (Amazon suele pedir captcha: el error lo dice en la nota del producto). **Productos** tiene columna **Costo** (solo lectura, `products.cost_price` escrito por Precios automáticos, con % de margen bruto).
0. **Página directa (17-dic-2026):** antes de ir a Google, si la oferta tiene `product_sources.page_url` (Amazon `/dp/ASIN`, Mercado Libre, tiendas con datos estructurados), la revisión **abre esa página** con Bright Data **Web Unlocker** (`BRIGHTDATA_UNLOCKER_ZONE`) y lee precio de hoy y existencia (`parseProductPage`). Si está disponible, ajusta precio y **no consulta Google**; si dice "no disponible" o no se pudo leer, sigue con la búsqueda de siempre. `page_url` se llena solo (liga del anuncio de Google resuelta con `directProductUrl`, o la liga pegada en Abastecimiento) y se edita en Precios automáticos → Editar → **Página del producto**. Migración `20261217130000_product_sources_page_url.sql`. Sin la zona configurada, todo funciona como antes.
Ya **no** se exigen días de entrega capturados para revisar. Historial en `product_price_checks`; cambios de precio en `product_price_changes`.

**3. Precio automático por costo** (`bandPrice`; `products.auto_price` = **Automatizar**, encendido por defecto):
- La venta **sigue al costo** conservando tu ganancia en pesos: si la oferta sube $100, tu venta sube $100 + la comisión de Clip; si baja, baja igual.
- Siempre con ganancia **entre `auto_min_margin_pct` y `auto_max_margin_pct`** (25–35 %, sobre la venta, ya con costo, envío del proveedor, colchón de envío y comisión de Clip). Si el movimiento la saca de ese rango, se ajusta al límite. Producto nuevo: mitad de la banda (30 %).
- Con **Automatizar apagado** no se revisa en automático; "Revisar" solo actualiza el costo: no cambia el precio ni lo retira.
- Se actualizan `products.price`, `cost_price`, `sourcing_status/note/checked_at` y la oferta en `product_sources`.
- Ejemplo con tus márgenes (Clip 5 %, colchón $20): CeraVe Gel Espumoso 473 ml en Amazon a **$300** → rango **$458–$533**, sugerido **$492**.

**Banda de ganancia 30–38 % y excepción por mercado (4-dic-2026):** reglas `auto_min_margin_pct` = 30 y `auto_max_margin_pct` = 38 (migración `20261204130000_margin_band_30_38.sql`; antes 28–50). Precio nuevo = 34 %. **Excepción:** si al menos 2 tiendas venden el mismo producto y su mediana (`marketRef`) menos `auto_undercut_pct` (2 %) queda arriba del tope de 38 %, el precio se pone un poco abajo del mercado aunque gane más (ej.: costo $115, mercado $420 → $411). `bandPrice` devuelve `top` (tope permitido: 38 % o mercado) y la revisión automática (`checkProduct`) usa el mismo tope, así que no baja a 38 % un precio que el mercado respalda; si el mercado baja, el precio baja con él. En "Subir a mi stock" el texto dice el rango de precio de venta para ganar 30–38 %, el precio de mercado cuando aplica, y avisa si el precio escrito queda arriba del tope o debajo del 30 % (botón "Usar $X"). Etiquetas de comisión: "Stripe" (antes "Clip").

**Pantalla Precios automáticos → Productos vigilados:** columnas **Venta · Costo · Ganancia ($ y %) · Proveedor (tienda y título de la oferta) · Vínculo (Ver oferta) · Estado (Al día / Sin oferta · retirado / Google no respondió / Por revisar, hace cuánto y próxima revisión) · Automatizar** (interruptor). Acciones por fila: **Revisar** (ahora), **Editar** (precio de venta con el rango de la banda, búsqueda con la que se revisa, historial de revisiones y cambios, *Cambiar oferta en Abastecimiento*, *Dejar de vigilar*) y **Eliminar** (con confirmación). Botón **Agregar desde Abastecimiento**. Reglas: ganancia mínima, ganancia máxima y cada cuántas horas.

**4. Protección de cada venta.**
- `/api/charge-clip` **recalcula el total en el servidor** con los precios actuales de `products`, el cupón validado (`validate_coupon`) y la regla de envío; rechaza con 409 si algún producto ya no está disponible o si el total cambió, y **cobra el total del servidor**, nunca el del navegador.
- El carrito y el checkout traen precio y existencia actuales al abrirse (`refreshPrices`) y avisan qué cambió.
- **Pedidos por comprar** (Precios automáticos → pestaña 2): botón **Verificar proveedor** consulta en vivo y decide por pedido: *Comprar* (mismo proveedor, margen sano), *Cambiar de proveedor* (otro válido) o *Suspender* (sin proveedor o comprar deja pérdida). Se guarda en `order_supplier_checks`.
- Cada pedido guarda `est_cost` y `est_profit` (trigger con el costo del proveedor principal al momento de la venta).

**5. Demanda y oportunidades** (`sourcing_opportunities`, job `divina-opportunities` diario 07:20 CDMX):
- Ideas nuevas desde tus **temas** (`auto_opportunity_seeds`) con el autocompletado público de Google.
- Se evalúan hasta `auto_opportunities_per_day` al día (cada una = 1 búsqueda de Bright Data, caché 6 h).
- **Demanda 0–100**: posición en el autocompletado, reseñas, **reseñas nuevas entre revisiones** (lo más cercano a ventas reales que da Google), calificación y competencia. Aparecer mucho no cuenta como vender.
- **Verificado** = proveedor válido + precio sugerido competitivo (≤ mercado + 5 %) + ≥ 20 reseñas + demanda ≥ 35. Lo demás queda como **candidato**.
- **Publicar** abre Abastecimiento con la búsqueda lista; desde ahí se da de alta con su proveedor y queda vigilado.

**6. Resultados** (`product_events` + función `product_metrics(días)`): visitas y "agregar al carrito" por producto (sin datos personales), pedidos, unidades, ventas y ganancia estimada. Sugerencia por producto (Impulsar · Se queda en carrito · Revisar precio o retirar · Observar). **Destacar** agrega/quita la etiqueta `TOP_HOME` (sección "Más vendidos" del Home).

**Reglas** en `store_config` (editables en Precios automáticos → Reglas): `auto_min_margin_pct` (25), `auto_max_margin_pct` (35; clave nueva, se crea sola al guardar Reglas, sin SQL), `auto_check_hours` (5), `auto_enabled` (true), `auto_opportunities_per_day` (6), `auto_opportunity_seeds`. Siguen existiendo para Oportunidades y Pedidos por comprar: `auto_min_margin_mxn` (100), `auto_undercut_pct` (2), `auto_max_change_pct` (35), `auto_max_delivery_days` (1).

**Costo en Bright Data:** ≈ productos automatizados × (24 / horas de revisión) × 1–2 búsquedas al día + oportunidades por día. Ej.: 40 productos cada 5 h ≈ 192–384/día.

**Límites reales:** Google Shopping no confirma existencia exacta ni entrega a un CP; por eso la regla es "proveedor autorizado que entrega al día siguiente" y la verificación en vivo antes de comprar. Las funciones de Vercel van en **7** (16-nov-2026: se borró el código muerto de Clip y entró `stripe`); el máximo del plan gratuito es 12.

## 11. Correo (Resend)

Todo pasa por `/api/send-email`, según el campo `type`:

| `type` | Cuándo | Requiere sesión de admin |
|---|---|---|
| `contact` | Formulario de contacto | No |
| `newsletter` | Alta al newsletter | No |
| `promoter-welcome` | Alta de promotora | No |
| `test`, `campaign` | Envíos desde el admin | Sí |
| `order-paid` | Pedido pagado: aviso a ti + confirmación al cliente. Solo si el pedido está `paid` en la base y una sola vez (usa `admin_notified_at` / `customer_notified_at`) | No |
| `order-shipped` | Aviso de envío al cliente según la forma de entrega (DHL/paquetería con guía · entrega personal · recoger pedido con la dirección de Ajustes · DiDi Entrega con liga · directo del proveedor). 2 intentos | Sí |
| `order-lookup` | Consulta pública del pedido para `/pago-exitoso` y `/mi-pedido`: por `orderId`, o por `number` (8 caracteres) + `email`. Devuelve solo lo que ve el cliente (sin teléfono, pago ni notas) | No |
| `order-mail-check` | ¿Llegó la confirmación? Consulta en Resend (`emails.get`) los pedidos de los últimos 7 días: *entregado* → listo · *error al enviar* → reintenta (hasta 6) · *rebotó* → 1 reintento si es el primer envío y después te avisa por correo. Lo llama el cron cada 10 min (`sourcing-auto?job=tick`) y Pedidos al abrir | Token del cron o sesión |
| `order-resend` | Reenviar la confirmación al cliente; opcional corregir su correo | Sí |

**Confirmación al cliente** (`order-paid`): 3 intentos; guarda `customer_email_id` (id de Resend), `customer_email_status` (`sent` · `delivered` · `delayed` · `bounced` · `error`) y `customer_email_tries`. Si no se puede enviar o rebota, te llega **un** aviso "El cliente no recibió la confirmación" (`customer_email_alerted_at`). Columnas en `supabase/migrations/20261029200000_orders_followup.sql`; sin la migración todo funciona igual, solo no se guarda el estado del correo. Los correos al cliente traen el botón **Ver mi pedido** (`/mi-pedido?id=<id>`). Nota: hay 12 funciones (límite de Vercel Hobby), por eso la consulta del pedido vive en `send-email`.

Remitente: `admin@divinastore.com.mx`. Los avisos de contacto llegan a `info@divinastore.com.mx`. Los avisos de **pedido nuevo** llegan al correo (o correos separados por coma) guardado en `store_config.orders_notify_email`, que se edita en Pedidos → Ajustes.

## 11 bis. Pedidos (`/admin/reportes`)

Archivo: `src/pages/admin/AdminOrderReports.tsx` + `AdminOrders.css` (clases `.ord-*`).

- **Resumen en fichas:** ventas pagadas, ticket promedio, por enviar, sin pagar, clientes; con selector de periodo (hoy, 7 días, 30 días, este mes, todo). Las fichas "Por enviar" y "Sin pagar" filtran la tabla.
- **Buscador:** cliente, correo, teléfono, # de pedido, guía o producto.
- **Selección múltiple** y **Borrar** (individual o en lote) con **modal de doble confirmación**: paso 1 lista los pedidos y avisa si alguno tiene cobro en Stripe (borrar no reembolsa); paso 2 pide escribir `BORRAR`. Borrar es permanente.
- **Acciones de un pedido pagado:** **Enviar pedido** (o "Envío" para editar) · **Etiqueta** · **Borrar**. Sin pagar o cancelado: solo Borrar.
- **Enviar pedido** abre el modal con 6 **formas de entrega**:
  - **DHL**: guía obligatoria; el enlace de rastreo se arma solo (`dhl.com/global-en/home/tracking/tracking-express.html?tracking-id=<guía>`), editable.
  - **Paquetería / Correo**: Estafeta, FedEx, Correos de México, Paquetexpress, Redpack, 99 Minutos, J&T u "Otra"; guía obligatoria, rastreo opcional.
  - **Entrega personal**: sin guía; casilla "Ya lo entregué" → Entregado.
  - **Recoger pedido**: muestra la dirección de Pedidos → Ajustes (`ship_from_*`); "Marcar listo para recoger" (queda `shipped`) o "Ya lo recogió" → Entregado. El correo dice "listo para recoger" con esa dirección.
  - **DiDi Entrega**: liga de seguimiento e ID del viaje opcionales; "Ya lo entregué" → Entregado. El correo trae el botón "Seguir mi entrega".
  - **Directo del proveedor** (la marca o tienda se lo envía al cliente): proveedor sugerido desde Precios automáticos (`product_sources`), guía y rastreo opcionales.
  Se guarda en `shipping_carrier` ("DHL" / paquetería / "Entrega personal" / "Recoge en tienda" / "DiDi Entrega" / "Directo de: Amazon MX"), pasa a `shipped` (o `delivered`) y, con la casilla, avisa al cliente por correo (`send-email · order-shipped`). `/mi-pedido` muestra cada forma con su texto.
- **Etiqueta** (etiqueta 4×6" imprimible en ventana nueva): remitente desde Pedidos → Ajustes (`ship_from_*` en `store_config`) y destinatario del pedido. No es una guía de paquetería: la guía se compra en la paquetería y su número se captura en "Enviar pedido".
- **Detalle del pedido:** productos con foto, dirección (copiar), correo, WhatsApp, registro de avisos con el **estado del correo al cliente** (Le llegó · Enviado, esperando entrega · Entrega retrasada · No le llegó (rebotó) · No se pudo enviar), **Reenviar confirmación** y **Corregir correo** (guarda el correo nuevo y reenvía), "reenviarme el aviso" y nota interna.

**Mi pedido (`/mi-pedido`, `src/pages/MyOrderPage.tsx`):** ícono de caja junto al carrito (todas las páginas). Muestra los pedidos comprados en ese navegador (`localStorage` `divina-my-orders`, máx. 10) y permite buscar cualquiera con **número de pedido + correo**. Con `?id=` abre ese pedido (liga de los correos). Componente compartido `src/components/OrderView.tsx` + `src/pages/OrderPages.css` (prefijo `op-`), lógica en `src/lib/orderPublic.ts`.
- **Pago (columna, Stripe):** Cobrado / En proceso / Esperando banco / Rechazado / Cancelado / Reembolsado / Reembolso parcial / En disputa / Sin verificar / Sin cobro / Monto distinto, con la tarjeta (marca · últimos 4 · crédito/débito). Clic = consultar a Stripe. Los pedidos cobrados con Clip antes de nov-2026 se ven como **Pagado (anterior)** y se pueden enviar (ya no se consultan). **Del admin se quitó todo lo de Clip** (columna, diagnóstico, modal y la llamada a `/api/clip-verify`).
- **Candado de envío:** "Enviar pedido" y los estados Enviado/Entregado solo se habilitan si Stripe reporta **Cobrado** y el monto coincide con el total. En el detalle hay "Enviar de todos modos" (con confirmación) para pagos por fuera (transferencia); solo dura mientras la página esté abierta.
- **Detalle → Pago Stripe:** estado, tarjeta, cobrado, reembolsado, motivo del rechazo en español (`decline_code`), fecha, ID, última consulta y modo prueba; botones **Stripe** (abre el cobro en el panel), **Recibo** y **Consultar a Stripe**.
- **Pagos Stripe (botón con logo y modal):** fichas Cobrado · En proceso · Con problema · Reembolsado · Sin verificar; filtros; tabla con tarjeta, monto (y reembolso), estado y última consulta; "Verificar con Stripe" y "Panel de Stripe". Fichas del resumen "Cobrado en Stripe" y "Por confirmar" lo abren. Logo: `public/brand/stripe.svg` (ícono de simple-icons, pintado con CSS `mask`).
- **Clientes:** agrupados por correo; compras y total cuentan solo pedidos pagados. "Enviar email" o "Enviar campaña" abre `/admin/newsletter?para=correo1,correo2` con esos clientes ya seleccionados; si alguno no está en `subscribers`, el aviso permite agregarlo.

## 12. Blog

- Público: `/blog` y `/blog/:slug`, leyendo `blog_posts`.
- El generador de `/admin/blog` **no es inteligencia artificial**: arma borradores con plantillas sobre 9 temas de ingredientes. Permite elegir tema, evita títulos repetidos y genera título, resumen y URL para SEO.
- Los "estudios" que citan las plantillas no están verificados. Revisar antes de publicar.
- Existe una migración (`20260528211435_enable_cron_blog.sql`) que programa una publicación automática cada 3 días llamando a una función `generate-blog-post` de Supabase. **Esa función no está en este repo**; verificar en Supabase si la tarea sigue activa.

## 13. Promotoras

Un enlace con `?ref=CODIGO` guarda el código 30 días en el navegador. En el checkout el código se llena solo y se guarda en el pedido (`promoter_code`). Se administra en `/admin/promotores`.

**Desde 3-dic-2026** (migración `20261203120000_promoters_bank_delete.sql`):
- **Registro** (`/programa-promocion`, `PromotionProgramPage.tsx`): pide **CLABE (18 dígitos, con dígito verificador), banco y titular**. El banco se llena solo con los 3 primeros dígitos (`src/lib/clabe.ts`, bancos comunes). `register_promoter` ahora recibe `p_bank_name`, `p_account_holder`, `p_clabe` y valida la CLABE en la base (`private.clabe_ok`). Si la base aún no tiene la versión nueva, la página registra sin cuenta (no se pierde la inscripción) y la cuenta se captura en el admin.
- **Columnas nuevas** en `promoters`: `bank_name`, `account_holder`, `clabe` (solo dígitos), `bank_updated_at`. Las lee y edita solo la sesión del admin.
- **Admin → Promotores:** cada fila muestra banco y últimos 4 de la CLABE (o "Sin cuenta bancaria"); acciones **Activo/Pausado · Estado de cuenta · Borrar**.
- **Estado de cuenta (modal):** datos y liga, cuenta para depósito (copiar CLABE, editar/capturar con validación), fichas Saldo anterior · Comisiones · Pagado · Saldo por pagar, filtro por periodo (todo, este mes, mes anterior, 90 días), movimientos con saldo corrido (comisión por venta pagada, ventas canceladas en $0, pagos agrupados por `commission_paid_at`), **Registrar pago** con confirmación que muestra la CLABE a la que se transfiere, **PDF** (ventana imprimible) y **CSV**.
- **Borrar promotor:** modal con doble confirmación (avisa si tiene comisión por pagar; paso 2 escribir `BORRAR`). Sus pedidos conservan `promoter_code` y la comisión; `promoter_id` queda en null (FK `on delete set null`), así que dejan de verse en su estado de cuenta.

## 14. SEO y build

`npm run build` hace tres cosas, en orden:

1. `scripts/generate-sitemap.mjs` — lee Supabase y deja los datos para el prerender (`scripts/.seo-data.json`). **Ya no genera el sitemap** y borra `public/sitemap.xml` para que no tape al dinámico.
2. `vite build` — compila la aplicación.
3. `scripts/prerender-seo.mjs` — crea un HTML por producto, colección, artículo, página y **páginas legales** con su título, descripción y datos estructurados ya escritos, para que Google y las redes los lean sin ejecutar JavaScript.

**SEO dinámico (9-dic-2026):**
- **`/sitemap.xml` en vivo** (`vercel.json` → `api/sitemap.js`; XML en `src/lib/sitemapCore.js`, datos en `api/_lib/seo.js`). Lee Supabase en cada consulta con caché de 1 h en el CDN: producto nuevo, retirado o artículo publicado entran sin deploy. `lastmod` **real** por URL (producto: último cambio de precio/nombre/foto/descripción/existencia; colección: el más reciente de sus productos; inicio y catálogo: el más reciente de la tienda; blog: `updated_at`; legales: fecha de `legal.js`; sin fecha confiable → sin lastmod). Ya no lleva `changefreq` ni `priority` (Google los ignora). Si Supabase falla responde 503 + `Retry-After`.
- **Fecha real de cambio** en la tabla `seo_url_state` (migración `20261209120000_seo_url_state.sql`): `path`, `sig` (huella), `lastmod`, `submitted_at`. Solo escribe el servidor; el público solo lee (sin la fila de control `#rebuild`).
- **Cron de 10 min** (`sourcing-auto?job=tick` → `seoRefresh()`): compara huellas, guarda la fecha del cambio y, si hubo cambios, **dispara un deploy** con `VERCEL_DEPLOY_HOOK_URL` como máximo cada `SEO_REBUILD_HOURS` (6 por defecto) para que el HTML prerenderizado (precio, título, Product schema) quede al día. Sin la variable no reconstruye; lo demás funciona. El resultado sale en la respuesta del tick (`seo`).
- **IndexNow** (Bing, Yandex, Seznam…; Bing alimenta Copilot y la búsqueda de ChatGPT): 10 min después del deploy avisa las URLs que cambiaron + inicio y catálogo. Llave pública en `api/_lib/seo.js` y archivo `public/f82f4a014a4e75c216c18f0e0447fb7d.txt` (deben coincidir). Google no tiene ping: lee el sitemap.
- **`robots.txt`:** todo público indexable; bloquea `/admin`, `/checkout`, `/pago-exitoso`, `/pago-error`, `/mi-pedido` y `/api/` (excepto `/api/catalogo`, el feed). Apunta al sitemap.

Consecuencia: un producto nuevo funciona de inmediato en la tienda y entra al sitemap en ≤ 1 h; **su HTML prerenderizado se regenera en el siguiente deploy automático** (≤ 6 h si está el Deploy Hook).

**Reglas (`src/lib/seoRules.js`, octubre 2026)** — se aplican solas a cada producto, también a los nuevos, sin IA ni costo:
- **Título:** marca + nombre limpio (sin MAYÚSCULAS sueltas, "ml" en minúscula, conectores en minúscula, sin ", Original" al final), recortado a ~58 caracteres en coma o palabra + " | Divina Store".
- **Descripción (≤ 158):** "Compra {producto} original a $precio (antes $X si hay descuento ≥ 1 %). {primer beneficio}. Pago seguro con tarjeta. Envío a todo México: $120, gratis desde $999." Se recorta por prioridad (beneficio → "Compra" → pago → nombre).
- **Product schema:** imágenes con URL absoluta, `sku` (id), `gtin` si hay EAN válido, `brand`, `category`, `Offer` con precio, `InStock`, `NewCondition`, envío ($120 o $0 si el producto vale ≥ $999, MX) y **sin devoluciones** (`MerchantReturnNotPermitted`). No se inventan reseñas ni calificaciones.
- **Colecciones:** una sola URL, la del menú: `/coleccion/<nombre>` (cremas-faciales, limpiadores, fotoprotectores, grooming). El slug interno (`cremas-serums`, `…-copia`) sigue abriendo la página pero su canonical apunta a la del menú; el sitemap sólo lleva la del menú.
- **Tienda:** schema `Store` en todas las páginas con `sameAs` = redes del footer (Facebook, X, Instagram) leídas en el build. Sin `SearchAction` (no existe ruta de búsqueda). Sin la frase "hasta 30 % más barato" (retirada por decisión del dueño).
- **Sin duplicados:** el HTML trae el bloque `SEO_PRERENDER_*` para bots sin JavaScript; `src/main.tsx` lo retira al arrancar y Helmet escribe los mismos datos → un solo canonical y un solo Product schema.
- **H1:** todas las páginas tienen uno. Home: título del hero + texto oculto (sólo Google y lectores de pantalla) "Skincare 100% original en México…". Colección y Quiénes somos: H1 oculto si el título se apaga desde el admin.
- **Sitemap:** dinámico (ver arriba); incluye fotos de cada producto (`image:image`) para Google Imágenes. `lang="es-MX"`.
- **Peso:** el admin se descarga sólo al entrar a `/admin` (`React.lazy`). JS inicial de la tienda: 1,359 KB → 638 KB (408 → 186 KB gzip).

## 15. Variables de entorno (Vercel → Settings → Environment Variables)

Nunca se guardan en el repositorio.

| Variable | Dónde se usa | Pública |
|---|---|---|
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Navegador y build | Sí |
| `VITE_CLIP_API_KEY` | Ya no se usa (Clip cancelado) | Sí |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Formulario de tarjeta (Payment Element) | Sí |
| `VITE_GA_MEASUREMENT_ID` | Google Analytics | Sí |
| `SUPABASE_URL` | Funciones `/api` | No |
| `SUPABASE_SERVICE_ROLE_KEY` | `sourcing-search`, `admin-users`, `send-email` (avisos de pedido), `charge-clip` (marcar pagado), `clip-verify` | **No** |
| `CLIP_API_KEY`, `CLIP_SECRET` | Cobro y `clip-verify` (prueba `CLIP_API_KEY`; si Clip responde 401/403, usa `CLIP_SECRET`) | **No** |
| `STRIPE_SECRET_KEY` | `/api/stripe` (crear, consultar y cancelar pagos) | **No** |
| `STRIPE_WEBHOOK_SECRET` | `/api/stripe` (validar la firma del webhook) | **No** |
| `RESEND_API_KEY` | Correo | **No** |
| `WA_TOKEN`, `WA_PHONE_ID`, `WHATSAPP_TO` (+ `WA_TEMPLATE`, `WA_TEMPLATE_LANG`, `WA_API_VERSION`) | Opcional: aviso de pedido pagado por WhatsApp oficial (Meta Cloud API, plantilla de Utilidad `aviso_pedido` es_MX con 3 variables; `hello_world` para probar). `WA_TOKEN` = token permanente de usuario del sistema | **No** |
| `GREENAPI_ID`, `GREENAPI_TOKEN` (+ `GREENAPI_URL`), `WHATSAPP_TO` | Opcional: aviso por WhatsApp vía Green-API (plan Developer gratis, 3 chats) | **No** |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Opcional: aviso de pedido pagado a Telegram (`send-email · order-paid`) | **No** |
| `CALLMEBOT_PHONE`, `CALLMEBOT_APIKEY` | Opcional: aviso por WhatsApp vía CallMeBot (dic-2026: sin lugares para registros nuevos) | **No** |
| `NTFY_TOPIC` | Opcional: aviso de pedido pagado en la app ntfy | **No** |
| `BRIGHTDATA_API_KEY`, `BRIGHTDATA_SERP_ZONE` | Buscador de proveedores | **No** |
| `BRIGHTDATA_UNLOCKER_ZONE` | Revisión directa de la página del proveedor (zona Web Unlocker de Bright Data) | **No** |
| `VERCEL_DEPLOY_HOOK_URL` | SEO dinámico: el cron reconstruye el sitio cuando cambian productos (Vercel → Settings → Git → Deploy Hooks, rama `main`) | **No** |
| `SEO_REBUILD_HOURS` | Opcional: mínimo de horas entre reconstrucciones automáticas (6) | No |
| `SUPABASE_SERVICE_KEY`, `CLIP_API_URL`, `CLIP_API_URL_SECURE` | Solo el código antiguo de Clip | No |

## 16. Cómo se publica un cambio

1. Editar en la carpeta local del repo (`C:\Proyectos\GIT-DIVINA`).
2. Si el cambio trae un `.sql` nuevo, va en `supabase/migrations/`: la Action `.github/workflows/supabase-migrations.yml` lo aplica sola al hacer push (requiere los secretos `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD`, `SUPABASE_PROJECT_ID`). Resultado en la pestaña Actions de GitHub.
3. GitHub Desktop → Commit → Push a `main`.
4. Vercel publica solo en uno o dos minutos.

Para trabajar en local: `npm install`, crear un `.env` con las variables `VITE_*` y `npm run dev` (puerto 3000). Las funciones `/api` no corren con `npm run dev`; para probarlas se usa `vercel dev` o el sitio publicado.

`npm run lint` revisa tipos. Hoy marca 3 errores viejos (en `ProductPage.tsx`, `BlogPage.tsx` y `BlogPostPage.tsx`) que no impiden el build.

## 17. Reglas para no romper nada

- **Antes de usar una columna, confirmar que existe.** Ya pasó con `sku`: el catálogo dejó de cargar.
- **No escribir en `store_config` a espaldas de `AdminConfig`** (sección 8).
- **Ruta nueva con parámetro → agregarla en `vercel.json`.**
- **Los estilos del admin van con prefijo** (`.adm-`, `.src-`, `.cat-`, `.ord-`, `.cpn-`, `.aut-`) y los del checkout con `.cv2__`, para no chocar con la tienda.
- **Los textos de la tienda son blancos.** Un fondo claro los vuelve ilegibles; el admin avisa.
- **Probar en navegador real** a 1440, ~1180 y 390 px antes de publicar.

## 17 bis. Diseño de la tienda (octubre 2026)

- **Paleta de marca** en `src/styles/index.css`: `--b-green-*` (verde profundo), `--b-sage*` (salvia), `--b-charcoal`, `--b-graphite`, `--b-cream`.
- Toda la tienda pública va dentro de `<div class="store">` (en `App.tsx`). Ahí el acento antiguo `--c-lime` se redefine a salvia, así que cualquier estilo viejo que use `var(--c-lime)` toma el color nuevo. **El admin queda fuera** y conserva el lima.
- **Forma "hoja"** (`--b-leaf`, `--b-leaf-alt`): dos esquinas amplias y dos casi rectas, tomada del logo. La usan las tarjetas de producto, las de categoría y la tarjeta del hero.
- **Encabezado:** transparente sobre la foto; al bajar se vuelve barra sólida (`.header--scrolled`).
- **Redes sociales** (`src/components/SocialIcons.tsx`): Facebook, X e Instagram. Los enlaces se capturan en Admin → Footer → Redes sociales (`footer_facebook_url`, `footer_x_url`, `footer_instagram_url`; el antiguo `footer_twitter_url` sirve de respaldo para X). Se muestran en el footer y como columna vertical a la izquierda del hero del Home (en celular, centrada sobre la foto). Solo aparece el ícono que tiene enlace.
- **Footer en tres pisos:** newsletter, marca + enlaces, barra legal. El newsletter guarda en `subscribers` con `source: 'footer'`.
- **Checkout editable** en Admin → Tu tienda → **Checkout (pago)** (`/admin/config?section=checkout`). Llaves `checkout_*` en `store_config`: imágenes `checkout_hero_img`, `checkout_trustbar_img`, `checkout_payment_img`, `checkout_side_img`, `checkout_footer_img` (vacío = imagen original de `public/checkout/`), visibilidad `checkout_show_trustbar|side|footer`, colores `checkout_bg`, `checkout_card_bg`, `checkout_text`, `checkout_summary_bg`, `checkout_summary_text`, `checkout_accent` y letra `checkout_font` (Google Fonts). Valores por defecto en `CHECKOUT_DEFAULTS` (`CheckoutPage.tsx`). La vista previa del admin muestra 2 productos de ejemplo si el carrito está vacío y bloquea el pago.
- La imagen principal del checkout va a todo lo ancho desde el borde superior y **el menú queda encima** (sin `padding-top`); si se quita la imagen se deja el espacio del menú. Los logos de pago ocupan todo el ancho del resumen.
- **Ficha de producto** (`ProductPage.tsx` + `ProductPage.css`, clases `.pdp-*`): ruta compacta; galería con miniaturas verticales, corte diagonal y zoom que sigue al cursor; precio, 3 beneficios (la descripción en formato `TÍTULO: texto` se convierte en lista), cantidad + "Agregar · $total" y "Comprar ahora" (agrega y va a `/checkout`); envío gratis desde $999, producto original, pago seguro; acordeón de detalles (descripción, modo de uso, ingredientes, preguntas) que solo muestra lo que tiene datos; 4 relacionados (misma marca, luego misma categoría); barra fija de compra en celular. Se conservan Helmet, Schema.org y canonical. **Las etiquetas internas (`bajo-pedido`, `TOP_HOME`, `BADGE:*`) ya no se muestran como texto**; `BADGE:X` se ve como insignia sobre la foto.
- **Insignias** (`BADGE:*` en tarjetas y ficha): salvia nacarada con punto que late y destello; el descuento va en verde profundo. Un descuento menor a 1 % no se muestra.
- **Tarjeta del hero en carrusel (4-dic-2026, `HeroSection.tsx`):** 1) principal (texto y botones de siempre, conserva el H1); 2) **Recién llegados**: 4 productos con foto cuadrada y esquinas redondeadas; 3) **Recomendaciones**: 4 productos. Cambio suave (fundido + desliz corto de ~1 s), barra que se llena con el tiempo, pausa al pasar el cursor/enfocar, deslizar con el dedo, sin animación si el sistema pide menos movimiento. Admin → Tu tienda → Inicio → Hero → **Carrusel de la tarjeta**: activar, segundos por diapositiva, y por diapositiva: mostrar, etiqueta, título, texto y 4 productos (o "Automático"). Llaves `hero_carousel`, `hero_carousel_interval`, `hero_new_on|eyebrow|title|text|ids`, `hero_reco_on|…|ids`. Automático: Recién llegados = últimos 4 agregados en venta y con foto; Recomendaciones = destacados del Home (`TOP_HOME`) al azar y, si faltan, uno por tipo. Productos agotados o sin foto se saltan.
- **Tarjeta del hero, ajuste (5-dic-2026):** menos aire (relleno 26 px arriba/abajo); cristal real con `backdrop-filter: blur(22px) saturate(185%) brightness(1.05)` en valores literales (antes iba con `var()` dentro de `.glass` y el minificado dejaba solo `-webkit-`, así que Chrome y Firefox no desenfocaban), relleno en gradiente 160°, canto Fresnel (`::before`, conic-gradient + máscara) y reflejo especular (`::after`). Etiquetas en Barlow Semi Condensed con punto de acento; contador editorial `01 / 03` junto a las barras. Los textos chicos usan `--hero-inv = 1/--hero-scale` para no bajar de un tamaño legible aunque el admin reduzca la escala de la tarjeta (en tablet/celular `--hero-inv: 1`). Con "menos movimiento" (Firefox/Windows con animaciones apagadas) el carrusel ya no se detiene: avanza con fundido simple. Pausa solo con cursor de ratón encima o foco de teclado. En celular se corrige el relleno (la regla `.hero__content.glass` le ganaba al media query).
- **Catálogo y colecciones completos (4-dic-2026):** `/catalogo` y `/coleccion/:slug` muestran **todos** los productos (`getCatalog`, `getProductsByCollection(slug, { includeOutOfStock: true })`): en venta primero y los retirados por la revisión automática al final con **Agotado** (no se pueden agregar). El contador dice "N productos · M disponibles". Antes solo salían los `in_stock` y el catálogo tenía tope de 48.
- **Destacados (4-dic-2026, `src/lib/featured.ts`):** Home = los marcados con `TOP_HOME` (en venta y con foto) en orden aleatorio, hasta 8; si faltan, se completa al azar uno por tipo de producto. Cada colección = bloque "Destacados de <colección>" con los marcados `REL_<slug | slug real | id>` y, si faltan, al azar del mismo tipo; nunca más de la mitad de los disponibles (máx. 4). Tarjeta destacada: bandera **★ Destacado**, marco salvia y destello al pasar el cursor.
- **Carrito vacío → "Te recomendamos"** (`CartDrawer.tsx`): 3 productos al azar, en existencia y con foto (de `getProducts(60)`, se cargan una vez y se barajan cada vez que se abre). Foto cuadrada con corte diagonal (dos esquinas redondeadas y dos rectas, `--rc-cut`), tarjeta de cristal con brillo al pasar el cursor y nombre abajo; clic lleva a `/producto/:slug`. **Con productos en el carrito no se muestra.**

## 18. Pendientes conocidos

- **Aviso de pedido nuevo al celular** (3-dic-2026): `send-email · order-paid` manda, una sola vez y junto con el correo, un mensaje a Telegram, WhatsApp (CallMeBot) y/o ntfy si sus variables existen en Vercel (sección 15). Sin variables no hace nada. SMS real no es gratis (Twilio, etc.); además la app de Stripe avisa cada pago con notificación push.
- **WhatsApp oficial + prueba** (4-dic-2026): `pushAlert` suma Meta Cloud API (plantilla, ~US$0.0085 por aviso de Utilidad a México) y Green-API, y devuelve el resultado por canal. Prueba desde el admin: `POST /api/send-email {type:'alert-test'}` con sesión de administrador (Bearer) responde `{ok, results:[{canal, ok, detalle}]}`. Meta no acepta saltos de línea en variables: se limpian con `oneLine`.
- **Pagos con verificación del banco (3-D Secure):** decidido no implementarlo (29-oct-2026). El pago no aprobado cancela el pedido y la clienta ve "Tu compra no fue satisfactoria. Intenta con otra tarjeta."
- **Migración `20261029200000_orders_followup.sql`:** columnas del estado del correo al cliente. Se aplica sola con la Action de GitHub si tiene sus 3 secretos.
- **Cálculo de margen (Abastecimiento):** valores acordados: comisión Clip 5 % total (sin IVA extra, sin cuota fija) y colchón de envío $20 por venta (`sourcing_customer_shipping`); el envío real se cobra aparte al cliente. Se guardan en `store_config` (`sourcing_*`).
- **Coincidencia:** un anuncio que junta dos productos ("Lambdacaps + Lambdapil", "Loción + Champú"; no cuenta "SPF 50+") es **No confirmada** (combo). "Champú" = "shampoo". Se ignoran palabras de relleno de títulos de Amazon (ayuda, reducir, estimula, crecimiento, cabello, capilar…). Si el anuncio no trae la marca ni el nombre de la línea, es No confirmada.
- **Mejor costo** solo toma ofertas *exactas*, no sospechosas (< 45 % de la mediana) y de tiendas no descartadas; una *probable* se ve en la lista pero no cuenta.
- **Seguridad:** `products.cost_price` (costo de proveedor) y ahora `sourcing_note`/`search_query` se pueden leer con la llave pública. Falta ocultarlos al público (vista pública de productos o permisos por columna).
- **Migración `20261029120000_sourcing_auto.sql`:** abastecimiento automático (sección 10 bis). Antes de que se aplique, la tienda y el buscador siguen funcionando; las pantallas nuevas muestran el aviso.
- **Días de entrega por tienda:** ya no bloquean la revisión automática (29-oct-2026). Siguen usándose en Oportunidades y en "Pedidos por comprar" (Verificar proveedor), que aún usan la regla anterior.
- **Search Console / Bing Webmaster:** después del deploy, enviar `https://www.divinastore.com.mx/sitemap.xml` en ambos (Bing: importar desde Search Console) y pedir indexación de las 4 colecciones y de las 2 páginas legales.
- **Feed de Google Merchant Center** (productos gratis en Google Shopping): no está; el schema ya trae precio, envío y política sin devoluciones.
- **Migración `20261009120000_orders_clip.sql`:** debe correrse en Supabase para que exista la columna Pago Clip y el candado.
- **Migración `20261116120000_orders_stripe.sql`:** columnas `stripe_*` y candado de estado; se aplica sola con la Action al hacer push.
- **Stripe — pendientes:** (a) ~~admin con rótulos de Clip~~ resuelto el 3-dic-2026. (b) Imágenes del checkout con logos de Clip (`checkout_payment_img`, `checkout_footer_img`, etc.): cambiarlas en Admin → Checkout. (c) El cron sigue llamando `charge-clip · sweep` (sin efecto). (d) Comisión de Clip 5 % en el cálculo de margen: actualizar a la comisión de Stripe cuando se confirme la tarifa de la cuenta. (e) Los 9 archivos muertos de Clip quedaron vacíos (y en `.vercelignore`); borrarlos del repo cuando se pueda.
- **Migración `20261025120000_coupons.sql`:** crea `coupons`, `validate_coupon`, columnas `orders.coupon_code`/`discount_amount` y el primer cupón `DESCUENTO202610`. Hasta correrla, `/admin/cupones` muestra el aviso y la tienda solo acepta ese código.

**Revisión del proceso de compra (25-oct-2026)** — hallazgos, sin cambios aplicados:
- ~~Crítico — monto del cobro sin verificar~~ **Resuelto el 29-oct-2026:** `charge-clip` recalcula y cobra el total del servidor (sección 10 bis, punto 4).
- ~~Pedido marcado `paid` desde el navegador~~ **Resuelto el 16-nov-2026:** el checkout ya no lo hace y el trigger `orders_protect_stripe` impide que la llave pública ponga `paid/shipped/delivered`.
- ~~Al aplicar un cupón se volvía a montar el formulario de tarjeta de Clip~~ Ya no aplica: la tarjeta se captura en Stripe.
- ~~**Enlaces rotos:** "Términos y Condiciones" (`/terminos`)~~ resuelto el 9-dic-2026 (`/info/terminos-y-condiciones`). ~~"Aviso de Privacidad" (`/privacidad`)~~ resuelto el 7-dic-2026: redirige a `/info/aviso-de-privacidad`. El modal "Legales y Copyright" del footer ya enlaza al aviso completo y dice Stripe (antes Clip).
- **Aviso de privacidad — falta:** razón social y domicilio completo del responsable (hoy dice "Divina Store®, Ciudad de México"). Agregarlos en `PrivacyPage.tsx` y `TermsPage.tsx` (sección 1) cuando se tengan. ~~El modal legal usaba `hola@`~~ (9-dic-2026: ya dice `info@`).
- **Devoluciones (decisión del dueño):** los Términos y el schema dicen "sin devoluciones de producto abierto; dañado/equivocado 7 días". La LFPC (art. 56) da 5 días hábiles para revocar compras a distancia; si se decide aceptar devolución de productos sellados, cambiar `TermsPage.tsx` sección 6 y `returnPolicy` en `seoRules.js` al mismo tiempo (Google Merchant compara ambos).
- **Contenido de producto:** 18 de 22 productos sin descripción (9-dic-2026). Sin descripción el título SEO y el Product schema quedan pobres; es lo que más limita aparecer en Google.
- ~~"Hasta 12 MSI según tu banco" en el resumen~~ Cambiado el 16-nov-2026 a "Tarjetas de crédito y débito" (Stripe Checkout no tiene MSI configurado).
- **Teléfono, CP y colonia** no se validan antes de pagar (solo nombre, correo, calle y ciudad).
- **El carrito se reabre solo** al recargar si estaba abierto (`isOpen` se guarda en `localStorage`).
- `removeItem` quita por producto e ignora la variante.
- **Guías automáticas:** la etiqueta es imprimible pero no genera guía; integrar una paquetería o agregador requiere su cuenta y su API.

- Rotar la llave de Bright Data (se compartió por chat) y actualizarla en Vercel.
- Capturar la comisión real de Clip en Abastecimiento → Márgenes.
- Decidir si se quitan las citas de estudios del generador de blog.
- La imagen de métodos de pago del checkout muestra PayPal, Discover, Diners y SPEI, pero solo se cobra con tarjeta; los sellos prometen "30-day money back" y "24/7 support".
- El campo Referencia del checkout viene prellenado con "Casa".
- Borrar los archivos sueltos de la raíz, una vez confirmado que nada los usa (el código muerto de Clip se borró el 16-nov-2026).
- **Lección de Clip para Stripe:** la cuenta de Stripe va a nombre de quien opera Divina y con el giro real (venta en línea de dermocosmética). Cobrar con una cuenta de otro negocio o con otro giro es motivo de cierre.
- **Cuenta de Clip (10-nov-2026):** los cobros salen a nombre de **EQ CREACIONES ARTISTICAS LIBELULA MEXICO**, giro MCC 5045 "Venta de equipo de cómputo y telefonía". Es la causa más probable de rechazos del banco (`RE-ISS99`) y de contracargos por cargo no reconocido. Se arregla con Clip (cuenta o sub-afiliación de Divina con giro de cosméticos/farmacia), no en el código.
- **3-D Secure de Clip:** documentación vigente en `https://developer.clip.mx/llms-full.txt` (las ligas `/reference/...` viejas dan 404). Soporte: soporte-checkout@clip.mx · developers@payclip.mx · 55 6393-2323.
