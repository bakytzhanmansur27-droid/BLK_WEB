-- Пользовательское соглашение: какую версию текста и когда принял аккаунт.
-- Текущая версия — константа TERMS_VERSION (lib/legal/terms.ts); не совпадает
-- с profiles.terms_version (или null) — после входа показывается экран
-- соглашения (TermsGate), пока аккаунт не примет текущую версию.
--
-- Читают существующие политики profiles (свой профиль и профили своего
-- учреждения у админа) и app_status() — им клиент узнаёт, нужен ли экран,
-- одним запросом вместе с режимом обслуживания, 2FA и временным паролем.
-- Пишет только accept_terms(): прямого update профиля у клиента нет с миграции
-- 20261014120000_rls_hardening; функция меняет строку auth.uid() и ничью
-- больше, время — сервера.

alter table public.profiles
  add column if not exists terms_accepted_at timestamptz,
  add column if not exists terms_version text
    constraint profiles_terms_version_check
      check (terms_version is null or char_length(terms_version) between 1 and 32);

create or replace function public.accept_terms(p_version text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.profiles;
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  if p_version is null or char_length(btrim(p_version)) not between 1 and 32 then
    raise exception 'Неизвестная версия соглашения' using errcode = '22023';
  end if;
  update public.profiles
     set terms_accepted_at = now(),
         terms_version = btrim(p_version)
   where id = auth.uid()
   returning * into v_row;
  if not found then
    raise exception 'Профиль не найден — войдите снова';
  end if;
  return jsonb_build_object(
    'terms_version', v_row.terms_version,
    'terms_accepted_at', v_row.terms_accepted_at
  );
end;
$$;

revoke execute on function public.accept_terms(text) from public, anon;
grant execute on function public.accept_terms(text) to authenticated;

-- app_status() — как в 20261031120000_mfa_auth, плюс версия и время принятия
-- соглашения вошедшим (null — не принимал)
create or replace function public.app_status()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'maintenance', s.maintenance,
    'message', s.maintenance_message,
    'notice_at', case when s.notice_at > now() then s.notice_at end,
    'notice_text', case when s.notice_at > now() then s.notice_text else '' end,
    'developer', public.is_developer(),
    'suspended', public.institution_suspended(),
    'must_change_password', coalesce(
      (select must_change_password from public.profiles where id = auth.uid()), false),
    'mfa_required', coalesce(public.mfa_required(auth.uid()), false),
    'mfa_ok', public.mfa_ok(),
    'terms_version', (select terms_version from public.profiles where id = auth.uid()),
    'terms_accepted_at', (select terms_accepted_at from public.profiles where id = auth.uid())
  )
  from public.app_settings s
$$;
