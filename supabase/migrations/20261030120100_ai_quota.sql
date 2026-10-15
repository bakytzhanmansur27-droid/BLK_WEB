-- =============================================================================
-- Лимиты ИИ в базе (вместо памяти инстанса — на Vercel их несколько).
--
-- take_ai_quota(feature) — до вызова Gemini из /api/ai/* (lib/ai/quota.ts),
-- под сессией пользователя: роль — из profiles, не из параметров. Удачная
-- проверка сразу записывает вызов. Лимиты:
--   blink      — студент 30 в час и 100 за сутки, преподаватель 60 / 200,
--                не чаще раза в 3 с (BLINK_COOLDOWN_SEC);
--   generate   — преподаватель, не чаще раза в 10 с (GENERATE_COOLDOWN_SEC);
--   regenerate — преподаватель, не чаще раза в 3 с (REGENERATE_COOLDOWN_SEC).
-- Окна скользящие (последний час / последние 24 ч).
-- =============================================================================

create table public.ai_rate_events (
  id bigint generated always as identity primary key,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  feature text not null check (feature in ('blink', 'generate', 'regenerate')),
  created_at timestamptz not null default now()
);
create index ai_rate_events_profile_feature
  on public.ai_rate_events (profile_id, feature, created_at desc);

-- Только через take_ai_quota
alter table public.ai_rate_events enable row level security;
revoke all on public.ai_rate_events from anon, authenticated;

-- Платформенная таблица (как ai_usage): без institution_id, вне политик учреждения
create or replace function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage', 'institutions', 'ai_rate_events']
$$;

create or replace function public.take_ai_quota(p_feature text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_cooldown int;
  v_per_hour int;
  v_per_day int;
  v_now timestamptz := now();
  v_last timestamptz;
  v_count int;
  v_oldest timestamptz;
begin
  if v_uid is null then
    raise exception 'Войдите в аккаунт' using errcode = '42501';
  end if;
  select p.role::text into v_role from public.profiles p
   where p.id = v_uid and p.institution_id is not null;

  if p_feature = 'blink' and v_role = 'student' then
    v_cooldown := 3; v_per_hour := 30; v_per_day := 100;
  elsif p_feature = 'blink' and v_role = 'teacher' then
    v_cooldown := 3; v_per_hour := 60; v_per_day := 200;
  elsif p_feature = 'generate' and v_role = 'teacher' then
    v_cooldown := 10;
  elsif p_feature = 'regenerate' and v_role = 'teacher' then
    v_cooldown := 3;
  else
    raise exception 'Нет доступа' using errcode = '42501';
  end if;

  -- Параллельные запросы одного пользователя — по очереди
  perform pg_advisory_xact_lock(hashtext('ai_quota:' || v_uid::text || ':' || p_feature));

  select max(created_at) into v_last from public.ai_rate_events
   where profile_id = v_uid and feature = p_feature;
  if v_last is not null and v_last > v_now - make_interval(secs => v_cooldown) then
    return jsonb_build_object('ok', false, 'reason', 'cooldown', 'retry_after',
      greatest(1, ceil(extract(epoch from v_last + make_interval(secs => v_cooldown) - v_now)))::int);
  end if;

  if v_per_hour is not null then
    select count(*), min(created_at) into v_count, v_oldest from public.ai_rate_events
     where profile_id = v_uid and feature = p_feature and created_at > v_now - interval '1 hour';
    if v_count >= v_per_hour then
      return jsonb_build_object('ok', false, 'reason', 'hour', 'retry_after',
        greatest(1, ceil(extract(epoch from v_oldest + interval '1 hour' - v_now)))::int);
    end if;
  end if;

  if v_per_day is not null then
    select count(*), min(created_at) into v_count, v_oldest from public.ai_rate_events
     where profile_id = v_uid and feature = p_feature and created_at > v_now - interval '24 hours';
    if v_count >= v_per_day then
      return jsonb_build_object('ok', false, 'reason', 'day', 'retry_after',
        greatest(1, ceil(extract(epoch from v_oldest + interval '24 hours' - v_now)))::int);
    end if;
  end if;

  insert into public.ai_rate_events (profile_id, feature, created_at)
  values (v_uid, p_feature, v_now);
  -- Старше суток для лимитов не нужны
  delete from public.ai_rate_events
   where profile_id = v_uid and created_at < v_now - interval '25 hours';
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.take_ai_quota(text) from public, anon;
grant execute on function public.take_ai_quota(text) to authenticated;
