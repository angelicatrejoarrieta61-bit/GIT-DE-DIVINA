-- 17-dic-2026: nueva regla de la revisión automática (src/lib/sourcingServer.js · checkProduct):
-- ya no se retira un producto por no encontrar la oferta exacta; se toma la más cercana (misma tienda primero)
-- y se reajusta el precio. Esta migración manda a revisar YA los productos que la regla anterior retiró:
-- el cron de 10 min los toma primero (sourcing_checked_at nulo) y los regresa a la venta si encuentra oferta.
-- Se puede correr más de una vez (solo afecta a los retirados por la automatización).
update public.products
   set sourcing_checked_at = null
 where auto_hidden = true
   and in_stock = false
   and fulfillment = 'bajo_pedido';
