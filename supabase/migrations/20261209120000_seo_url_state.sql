-- SEO dinámico (9-dic-2026): fecha real del último cambio de cada URL pública.
-- La escribe solo el servidor (cron sourcing-auto?job=tick → api/_lib/seo.js, llave de servicio).
-- La lee /api/sitemap con la llave pública para poner un lastmod verdadero en sitemap.xml.
-- La fila '#rebuild' es de control (último deploy disparado) y no se expone al público.
-- Se puede correr más de una vez.

create table if not exists public.seo_url_state (
  path          text primary key,
  sig           text not null,
  lastmod       timestamptz not null default now(),
  submitted_at  timestamptz
);

comment on table public.seo_url_state is 'SEO: huella y fecha real de cambio por URL (sitemap lastmod, Deploy Hook, IndexNow). Solo escribe el servidor.';

alter table public.seo_url_state enable row level security;

drop policy if exists seo_url_state_public_read on public.seo_url_state;
create policy seo_url_state_public_read on public.seo_url_state
  for select to anon, authenticated
  using (path not like '#%');

revoke insert, update, delete on public.seo_url_state from anon, authenticated;
grant select on public.seo_url_state to anon, authenticated;
grant all on public.seo_url_state to service_role;
