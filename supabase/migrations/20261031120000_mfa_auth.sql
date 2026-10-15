-- =============================================================================
-- Вход и аккаунты: двухфакторная аутентификация (TOTP, Supabase MFA),
-- смена временного пароля только через сервер, лимит попыток входа.
--
-- 2FA обязательна админу учреждения и разработчику; преподавателю и студенту
-- — по желанию (если подключили — тоже обязательна при входе). Сессия без
-- второго фактора (aal1) у такого аккаунта:
--   * check_request() — PT401 «Нужен код двухфакторной аутентификации» на
--     любой запрос PostgREST, кроме /rpc/app_status (он отдаёт mfa_required и
--     mfa_ok — по ним proxy и клиент ведут на /auth/mfa);
--   * is_admin() = false — политики RLS админа не действуют и в Storage и
--     Realtime (они не проходят через check_request);
--   * require_developer() — 42501 (все dev_* RPC).
-- Настройка, вход с кодом и отключение — Auth API (GoTrue) из браузера,
-- сброс фактора — разработчик в /dev (POST /api/dev/mfa-reset).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Уровень сессии и проверка второго фактора
-- -----------------------------------------------------------------------------

-- aal из JWT вошедшего (aal1 — только пароль, aal2 — пароль + код)
create or replace function public.session_aal()
returns text
language sql stable set search_path = ''
as $$
  select nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal'
$$;

-- Нужен ли аккаунту второй фактор: admin / developer — всегда, остальным —
-- если подтверждённый фактор уже подключён
create or replace function public.mfa_required(p_uid uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles
                  where id = p_uid and role in ('admin', 'developer'))
      or exists (select 1 from auth.mfa_factors
                  where user_id = p_uid and status = 'verified')
$$;

-- Сессия вошедшего прошла второй фактор, если он нужен (без входа — true)
create or replace function public.mfa_ok()
returns boolean
language plpgsql stable security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.session_aal() = 'aal2' then
    return true;
  end if;
  return not public.mfa_required(auth.uid());
end;
$$;

revoke execute on function public.mfa_required(uuid) from public, anon, authenticated;
revoke execute on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;
grant execute on function public.session_aal() to authenticated;

-- Админ — только с пройденным вторым фактором
create or replace function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(public.app_role() = 'admin', false) and public.mfa_ok() $$;

create or replace function public.require_developer()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_developer() or not public.mfa_ok() then
    raise exception 'Нет доступа' using errcode = '42501';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. check_request: без второго фактора — только app_status
-- -----------------------------------------------------------------------------
create or replace function public.check_request()
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return; -- service_role, postgres
  end if;
  if current_setting('request.path', true) = '/rpc/app_status' then
    return;
  end if;
  if coalesce((select s.maintenance from public.app_settings s), false)
     and not exists (
       select 1 from public.profiles p
        where p.id = auth.uid() and p.is_developer
     ) then
    raise sqlstate 'PT503' using
      message = 'Идут технические работы',
      detail = 'maintenance';
  end if;
  if auth.uid() is not null then
    if public.institution_suspended() then
      raise sqlstate 'PT403' using
        message = 'Доступ приостановлен',
        detail = 'suspended';
    end if;
    if not public.mfa_ok() then
      raise sqlstate 'PT401' using
        message = 'Нужен код двухфакторной аутентификации',
        detail = 'mfa_required';
    end if;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. app_status: нужна ли 2FA и пройдена ли она в этой сессии
-- -----------------------------------------------------------------------------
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
    'mfa_ok', public.mfa_ok()
  )
  from public.app_settings s
$$;

-- -----------------------------------------------------------------------------
-- 4. Временный пароль снимает только сервер после настоящей смены пароля
--    (POST /api/auth/password, секретный ключ) — клиентский RPC убран
-- -----------------------------------------------------------------------------
drop function if exists public.password_changed();

-- -----------------------------------------------------------------------------
-- 5. Лимит попыток входа (POST /api/auth/login, секретный ключ)
--    Ключи — sha256 от IP и от пары «IP + email» (сырые адреса не храним).
--    Неудачи: пара — 5 за 15 мин, IP — 30 за 15 мин. Только email не
--    блокируется — иначе чужой мог бы закрыть вход любому аккаунту.
-- -----------------------------------------------------------------------------
create table public.auth_login_attempts (
  id bigint generated always as identity primary key,
  key text not null check (length(key) between 1 and 200),
  created_at timestamptz not null default now()
);
create index auth_login_attempts_key on public.auth_login_attempts (key, created_at desc);

alter table public.auth_login_attempts enable row level security;
revoke all on public.auth_login_attempts from anon, authenticated;

create or replace function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage', 'institutions', 'ai_rate_events',
               'auth_login_attempts']
$$;

-- Сколько секунд ждать (0 — можно). p_ip — ключ IP, p_pair — ключ «IP + email»
create or replace function public.login_throttle_check(p_ip text, p_pair text)
returns int
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_window interval := interval '15 minutes';
  v_n int;
  v_oldest timestamptz;
  v_wait int := 0;
begin
  select count(*), min(created_at) into v_n, v_oldest from public.auth_login_attempts
   where key = p_pair and created_at > now() - v_window;
  if v_n >= 5 then
    v_wait := greatest(v_wait, ceil(extract(epoch from v_oldest + v_window - now()))::int);
  end if;
  select count(*), min(created_at) into v_n, v_oldest from public.auth_login_attempts
   where key = p_ip and created_at > now() - v_window;
  if v_n >= 30 then
    v_wait := greatest(v_wait, ceil(extract(epoch from v_oldest + v_window - now()))::int);
  end if;
  return greatest(v_wait, 0);
end;
$$;

-- Итог попытки: неудача — отметка для IP и пары, успех — счётчик пары сброшен
create or replace function public.login_throttle_record(p_ip text, p_pair text, p_success boolean)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_success then
    delete from public.auth_login_attempts where key = p_pair;
  else
    insert into public.auth_login_attempts (key) values (p_ip), (p_pair);
  end if;
  delete from public.auth_login_attempts where created_at < now() - interval '1 day';
end;
$$;

revoke execute on function public.login_throttle_check(text, text) from public, anon, authenticated;
revoke execute on function public.login_throttle_record(text, text, boolean) from public, anon, authenticated;

-- Временный пароль: ставить и снимать отметку может только сервер (раньше
-- пользователь с правом update мог снять её сам, не меняя пароль)
create or replace function public.protect_profile_institution()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null
     and (new.institution_id is distinct from old.institution_id
          or new.must_change_password is distinct from old.must_change_password) then
    raise exception 'Учреждение аккаунта меняет только платформа' using errcode = '42501';
  end if;
  return new;
end;
$$;
