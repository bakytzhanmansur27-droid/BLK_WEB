-- Личный акцент аккаунта. Приоритет: личный → акцент учреждения → по умолчанию
-- (resolveAccent(), lib/data/institution.ts); null — как в учреждении.
-- Значения — ключи ACCENTS. Читают существующие политики profiles (свой профиль
-- и профили своего учреждения у админа), пишет только set_my_accent(): прямого
-- update профиля у клиента нет с миграции 20261014120000_rls_hardening.

alter table public.profiles
  add column if not exists accent text
  constraint profiles_accent_check
    check (accent is null or accent in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral'));

create or replace function public.set_my_accent(p_accent text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  if p_accent is not null
     and p_accent not in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral') then
    raise exception 'Неизвестный акцент' using errcode = '22023';
  end if;
  update public.profiles set accent = p_accent where id = auth.uid();
end;
$$;

revoke execute on function public.set_my_accent(text) from public, anon;
grant execute on function public.set_my_accent(text) to authenticated;
