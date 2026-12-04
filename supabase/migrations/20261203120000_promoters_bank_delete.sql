-- ════════════════════════════════════════════════════════════════════
-- DIVINA · Promotores: cuenta bancaria (CLABE) para pagar comisiones y borrar promotor desde el admin.
-- Idempotente: se puede ejecutar más de una vez sin dañar datos.
-- Requiere antes: 20260719170000_promoter_program.sql
-- ════════════════════════════════════════════════════════════════════

-- 1) Datos para pagar la comisión
alter table public.promoters add column if not exists bank_name       text;
alter table public.promoters add column if not exists account_holder  text;
alter table public.promoters add column if not exists clabe           text;         -- 18 dígitos
alter table public.promoters add column if not exists bank_updated_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'promoters_clabe_format') then
    alter table public.promoters add constraint promoters_clabe_format check (clabe is null or clabe ~ '^[0-9]{18}$');
  end if;
end $$;

-- 2) Dígito verificador de la CLABE (pesos 3-7-1 sobre los primeros 17 dígitos)
create or replace function private.clabe_ok(p text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  w int[] := array[3, 7, 1];
  s int := 0;
  i int;
begin
  if p is null or p !~ '^[0-9]{18}$' then return false; end if;
  for i in 1..17 loop
    s := s + ((substr(p, i, 1)::int * w[((i - 1) % 3) + 1]) % 10);
  end loop;
  return ((10 - (s % 10)) % 10) = substr(p, 18, 1)::int;
end;
$$;
revoke all on function private.clabe_ok(text) from public, anon, authenticated;

-- 3) Registro público con cuenta bancaria (reemplaza la versión de 5 parámetros)
drop function if exists public.register_promoter(text, text, text, text, boolean);

create or replace function public.register_promoter(
  p_full_name      text,
  p_email          text,
  p_phone          text    default null,
  p_social_handle  text    default null,
  p_terms_accepted boolean default false,
  p_bank_name      text    default null,
  p_account_holder text    default null,
  p_clabe          text    default null
)
returns table (promoter_id uuid, promoter_code text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_clabe text := regexp_replace(coalesce(p_clabe, ''), '\D', '', 'g');
begin
  if length(btrim(coalesce(p_full_name, ''))) not between 3 and 100 then
    raise exception 'Nombre no valido';
  end if;
  if length(btrim(coalesce(p_email, ''))) > 254 or btrim(coalesce(p_email, '')) !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$' then
    raise exception 'Correo no valido';
  end if;
  if not coalesce(p_terms_accepted, false) then
    raise exception 'Debes aceptar las reglas del programa';
  end if;
  if not private.clabe_ok(v_clabe) then
    raise exception 'CLABE no valida: revisa los 18 digitos';
  end if;
  if length(btrim(coalesce(p_account_holder, ''))) not between 3 and 120 then
    raise exception 'Escribe el nombre del titular de la cuenta';
  end if;
  if length(btrim(coalesce(p_bank_name, ''))) not between 2 and 60 then
    raise exception 'Escribe el banco';
  end if;

  return query
  insert into public.promoters (full_name, email, phone, social_handle, code, terms_accepted, bank_name, account_holder, clabe, bank_updated_at)
  values (p_full_name, p_email, p_phone, p_social_handle, '', true,
          btrim(p_bank_name), btrim(regexp_replace(p_account_holder, '\s+', ' ', 'g')), v_clabe, now())
  returning id, code;
end;
$$;

revoke all on function public.register_promoter(text, text, text, text, boolean, text, text, text) from public;
grant execute on function public.register_promoter(text, text, text, text, boolean, text, text, text) to anon, authenticated;

-- 4) Admin (sesión iniciada): editar datos bancarios y borrar promotor.
--    Al borrar, sus pedidos conservan el código y la comisión (orders.promoter_id queda en null por la FK).
grant update (status, updated_at, bank_name, account_holder, clabe, bank_updated_at) on public.promoters to authenticated;
grant delete on public.promoters to authenticated;

drop policy if exists "authenticated_can_delete_promoters" on public.promoters;
create policy "authenticated_can_delete_promoters"
on public.promoters for delete to authenticated using (true);

notify pgrst, 'reload schema';
