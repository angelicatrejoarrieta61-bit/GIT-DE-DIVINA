-- ════════════════════════════════════════════════════════════════════
-- DIVINA · Ganancia del abastecimiento automático: 30 % mínima, 38 % máxima (antes 28–50 %).
-- Solo cambia esas dos reglas de store_config. Idempotente.
-- ════════════════════════════════════════════════════════════════════
insert into public.store_config (key, value) values
  ('auto_min_margin_pct', '30'),
  ('auto_max_margin_pct', '38')
on conflict (key) do update set value = excluded.value;
