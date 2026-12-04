-- ════════════════════════════════════════════════════════════════════
-- DIVINA · Forma de entrega elegida en el carrito: envio ($99, gratis desde $999) · didi ($70, CDMX) · sucursal ($0)
-- Idempotente.
-- ════════════════════════════════════════════════════════════════════
alter table public.orders add column if not exists delivery_method text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_delivery_method_check') then
    alter table public.orders add constraint orders_delivery_method_check
      check (delivery_method is null or delivery_method in ('envio', 'didi', 'sucursal'));
  end if;
end $$;

notify pgrst, 'reload schema';
