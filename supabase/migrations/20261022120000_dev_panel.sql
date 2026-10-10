-- =============================================================================
-- Панель разработчика (/dev): состояние платформы без личных данных.
--
-- 1. profiles.is_developer — флаг владельца платформы. Не зависит от роли
--    (админ учреждения панель не видит). Ставится только SQL-запросом в
--    Supabase (без auth.uid()) — триггер profiles_protect_developer; через
--    приложение, update_my_profile и даже под админом — нельзя.
-- 2. app_settings — настройки платформы (одна строка): режим обслуживания и
--    текст, предупреждение о плановых работах. Уровень платформы, не
--    учреждения (при мультиарендности останется общей).
-- 3. check_request() — pgrst.db_pre_request: в режиме обслуживания PostgREST
--    отвечает 503 (PT503) на любой запрос anon/authenticated, кроме
--    разработчика и /rpc/app_status. service_role (push, ai_usage,
--    /api/admin/*) не проверяется. Один select из app_settings на запрос.
--    Аварийное отключение — в CLAUDE.md («Панель разработчика»).
-- 4. ai_usage — журнал вызовов Gemini из /api/ai/*: без user_id и текстов.
--    Клиенту закрыта полностью, пишет сервер секретным ключом.
-- 5. support_tickets — «Сообщить о проблеме»: пользователь видит только свои
--    (создаёт — create_support_ticket, не чаще 5 в час), разработчик — все
--    через dev_tickets() без profile_id; ответ — dev_reply_ticket() +
--    уведомление в ленту (kind support).
-- 6. dev_* — агрегаты для панели (security definer, только разработчику).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Флаг разработчика
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column is_developer boolean not null default false;

-- Менять флаг — только без auth.uid() (SQL Editor, сервисный ключ)
create function public.protect_profile_developer()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null
     and ((tg_op = 'INSERT' and new.is_developer)
          or (tg_op = 'UPDATE' and new.is_developer is distinct from old.is_developer)) then
    raise exception 'Флаг разработчика ставится только SQL-запросом в Supabase'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_developer
  before insert or update on public.profiles
  for each row execute function public.protect_profile_developer();

create function public.is_developer()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce(
    (select is_developer from public.profiles where id = auth.uid()),
    false
  )
$$;

-- Внутри dev_*: без флага — 42501 (PostgREST отдаёт 403)
create function public.require_developer()
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if not public.is_developer() then
    raise exception 'Нет доступа' using errcode = '42501';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Настройки платформы
-- -----------------------------------------------------------------------------
create table public.app_settings (
  id boolean primary key default true check (id),
  maintenance boolean not null default false,
  maintenance_message text not null default ''
    check (length(maintenance_message) <= 500),
  -- Предупреждение «плановые работы в HH:MM» (без блокировки)
  notice_at timestamptz,
  notice_text text not null default '' check (length(notice_text) <= 300),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.app_settings default values;

alter table public.app_settings enable row level security;
revoke all on public.app_settings from anon, authenticated;
-- check_request() выполняется с правами запроса: ему нужен только флаг
grant select (maintenance) on public.app_settings to anon, authenticated;
create policy "all: read maintenance flag" on public.app_settings
  for select to anon, authenticated using (true);

-- Состояние для приложения (proxy, баннер): режим, текст, предупреждение
-- (только будущее), разработчик ли вошедший
create function public.app_status()
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'maintenance', s.maintenance,
    'message', s.maintenance_message,
    'notice_at', case when s.notice_at > now() then s.notice_at end,
    'notice_text', case when s.notice_at > now() then s.notice_text else '' end,
    'developer', public.is_developer()
  )
  from public.app_settings s
$$;

-- -----------------------------------------------------------------------------
-- 3. Режим обслуживания в PostgREST (pgrst.db_pre_request)
-- -----------------------------------------------------------------------------
-- SECURITY INVOKER: current_user — роль запроса. Идёт на каждый запрос,
-- поэтому сначала дешёвые проверки, профиль — только в режиме обслуживания.
create function public.check_request()
returns void
language plpgsql stable set search_path = ''
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return; -- service_role, postgres
  end if;
  if not coalesce((select s.maintenance from public.app_settings s), false) then
    return;
  end if;
  if current_setting('request.path', true) = '/rpc/app_status' then
    return;
  end if;
  if exists (
    select 1 from public.profiles p
     where p.id = auth.uid() and p.is_developer
  ) then
    return;
  end if;
  raise sqlstate 'PT503' using
    message = 'Идут технические работы',
    detail = 'maintenance';
end;
$$;

-- Подключить к PostgREST (в Supabase — роль authenticator). Нет роли или
-- прав (локальная проверка) — пропускаем.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    alter role authenticator set pgrst.db_pre_request = 'public.check_request';
    notify pgrst, 'reload config';
  end if;
exception
  when insufficient_privilege then
    raise notice 'db_pre_request не установлен (%): режим обслуживания — только в proxy', sqlerrm;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Использование ИИ (без пользователя и текстов)
-- -----------------------------------------------------------------------------
create table public.ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  role text not null check (role in ('admin', 'teacher', 'student')),
  feature text not null check (feature in ('blink', 'generate-test')),
  model text check (length(model) <= 80),
  fallback_used boolean not null default false,
  -- ok | overloaded (500/503 после повтора и запасной) | limit (429) |
  -- network | unavailable | blocked | bad_response
  status text not null check (status in (
    'ok', 'overloaded', 'limit', 'network', 'unavailable', 'blocked', 'bad_response'
  )),
  latency_ms int not null check (latency_ms >= 0),
  input_chars int not null default 0 check (input_chars >= 0),
  output_chars int not null default 0 check (output_chars >= 0)
);

create index ai_usage_created on public.ai_usage (created_at desc);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
-- Политик нет: читает dev_ai_usage(), пишет service_role

-- -----------------------------------------------------------------------------
-- 5. Обращения в поддержку
-- -----------------------------------------------------------------------------
create table public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  profile_id uuid references public.profiles (id) on delete set null,
  role text not null check (role in ('admin', 'teacher', 'student')),
  message text not null check (length(message) between 5 and 2000),
  page text not null default '' check (length(page) <= 300),
  user_agent text not null default '' check (length(user_agent) <= 400),
  app_version text not null default '' check (length(app_version) <= 40),
  status text not null default 'new' check (status in ('new', 'in_progress', 'done')),
  dev_reply text check (length(dev_reply) between 1 and 1000),
  replied_at timestamptz,
  updated_at timestamptz not null default now()
);

create index support_tickets_profile on public.support_tickets (profile_id, created_at desc);
create index support_tickets_status on public.support_tickets (status, created_at desc);

alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from anon, authenticated;
grant select on public.support_tickets to authenticated;

create policy "self: own tickets" on public.support_tickets
  for select to authenticated
  using (profile_id = (select auth.uid()));

create function public.support_ticket_limit()
returns int language sql immutable set search_path = '' as $$ select 5 $$;

create function public.create_support_ticket(
  p_message text,
  p_page text default '',
  p_user_agent text default '',
  p_app_version text default ''
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_message text := btrim(coalesce(p_message, ''));
  v_id uuid;
begin
  select role::text into v_role from public.profiles where id = v_uid;
  if v_role is null then
    raise exception 'Войдите, чтобы отправить обращение' using errcode = '42501';
  end if;
  if length(v_message) < 5 then
    raise exception 'Опишите проблему подробнее — хотя бы несколько слов';
  end if;
  if length(v_message) > 2000 then
    raise exception 'Обращение — не длиннее 2000 символов';
  end if;
  if (select count(*) from public.support_tickets
       where profile_id = v_uid and created_at > now() - interval '1 hour')
     >= public.support_ticket_limit() then
    raise exception 'Слишком много обращений — попробуйте через час';
  end if;

  insert into public.support_tickets (profile_id, role, message, page, user_agent, app_version)
  values (
    v_uid, v_role, v_message,
    -- Без параметров адреса: в них бывают токены (QR, приглашения)
    left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 300),
    left(coalesce(p_user_agent, ''), 400),
    left(coalesce(p_app_version, ''), 40)
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Ответ разработчика попадает в ленту пользователя (не выключается)
alter table public.inbox drop constraint inbox_kind_check;
alter table public.inbox add constraint inbox_kind_check check (kind in (
  'grade', 'lesson_score', 'assignment_new', 'submission_reviewed',
  'test_published', 'test_review', 'absent', 'deadline',
  'submission_new', 'announcement', 'support'
));

-- -----------------------------------------------------------------------------
-- 6. RPC панели (только разработчику, только агрегаты)
-- -----------------------------------------------------------------------------

-- Здоровье: pg_cron, pg_net, очередь push, размер базы
create function public.dev_health()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_cron jsonb;
  v_cron_recent jsonb;
  v_net jsonb;
  v_push jsonb;
begin
  perform public.require_developer();

  if to_regclass('cron.job_run_details') is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
             'job', j.jobname,
             'schedule', j.schedule,
             'active', j.active,
             'last_status', d.status,
             'last_start', d.start_time,
             'last_end', d.end_time,
             'last_message', left(d.return_message, 200),
             'runs_24h', (select count(*) from cron.job_run_details r
                           where r.jobid = j.jobid and r.start_time > now() - interval '24 hours'),
             'failed_24h', (select count(*) from cron.job_run_details r
                             where r.jobid = j.jobid and r.status = 'failed'
                               and r.start_time > now() - interval '24 hours')
           ) order by j.jobname), '[]')
      into v_cron
      from cron.job j
      left join lateral (
        select * from cron.job_run_details r
         where r.jobid = j.jobid order by r.start_time desc limit 1
      ) d on true;

    select coalesce(jsonb_agg(x order by x ->> 'start' desc), '[]')
      into v_cron_recent
      from (
        select jsonb_build_object(
                 'job', j.jobname,
                 'status', r.status,
                 'start', r.start_time,
                 'end', r.end_time,
                 'message', left(r.return_message, 200)
               ) as x
          from cron.job_run_details r
          left join cron.job j on j.jobid = r.jobid
         order by r.start_time desc
         limit 20
      ) t;
  end if;

  if to_regclass('net._http_response') is not null then
    select coalesce(jsonb_agg(jsonb_build_object('code', code, 'count', n) order by n desc), '[]')
      into v_net
      from (
        select coalesce(status_code::text,
                        case when timed_out then 'timeout' else 'error' end) as code,
               count(*) as n
          from net._http_response
         where created > now() - interval '24 hours'
         group by 1
      ) t;
  end if;

  select jsonb_build_object(
           'waiting', count(*) filter (where push_pending and push_claimed_at is null),
           'sending', count(*) filter (where push_pending
                                         and push_claimed_at >= now() - public.push_lease()),
           -- Брали, но не отправили (временный сбой) — ждут повтора
           'retry', count(*) filter (where push_pending
                                       and push_claimed_at < now() - public.push_lease()),
           'sent_24h', count(*) filter (where push_sent_at > now() - interval '24 hours'),
           'oldest_waiting', min(created_at) filter (where push_pending),
           'subscriptions', (select count(*) from public.push_subscriptions),
           'subscribed_users', (select count(distinct profile_id) from public.push_subscriptions)
         )
    into v_push
    from public.inbox;

  return jsonb_build_object(
    'checked_at', now(),
    'db_size', pg_database_size(current_database()),
    'cron', v_cron,
    'cron_recent', v_cron_recent,
    'net', v_net,
    'push', v_push
  );
end;
$$;

-- Использование: роли, активность, действия по дням за 14 дней (Алматы)
create function public.dev_usage()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_from timestamptz := ((v_today - 13)::timestamp at time zone 'Asia/Almaty');
  v_roles jsonb;
  v_active_24h bigint;
  v_active_7d bigint;
  v_days jsonb;
begin
  perform public.require_developer();

  select coalesce(jsonb_object_agg(role, n), '{}') into v_roles
    from (select role::text as role, count(*) as n from public.profiles group by 1) t;

  -- Активность: обновление сессии (auth.sessions), иначе последний вход
  if to_regclass('auth.sessions') is not null then
    with seen as (
      select user_id as id, max(updated_at) as at from auth.sessions group by 1
      union all
      select id, last_sign_in_at from auth.users
    )
    select count(distinct id) filter (where at > now() - interval '24 hours'),
           count(distinct id) filter (where at > now() - interval '7 days')
      into v_active_24h, v_active_7d
      from seen;
  else
    select count(*) filter (where last_sign_in_at > now() - interval '24 hours'),
           count(*) filter (where last_sign_in_at > now() - interval '7 days')
      into v_active_24h, v_active_7d
      from auth.users;
  end if;

  with days as (
    select generate_series(v_today - 13, v_today, interval '1 day')::date as d
  ),
  g as (select (updated_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.grades where updated_at >= v_from group by 1),
  a as (select (marked_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.attendance where marked_at >= v_from group by 1),
  s as (select (submitted_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.submissions where submitted_at >= v_from group by 1),
  t as (select (submitted_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.test_results where submitted_at >= v_from group by 1),
  i as (select (created_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.inbox where created_at >= v_from group by 1),
  p as (select (push_sent_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.inbox where push_sent_at >= v_from group by 1)
  select jsonb_agg(jsonb_build_object(
           'date', days.d,
           'grades', coalesce(g.n, 0),
           'attendance', coalesce(a.n, 0),
           'submissions', coalesce(s.n, 0),
           'tests', coalesce(t.n, 0),
           'notifications', coalesce(i.n, 0),
           'push', coalesce(p.n, 0)
         ) order by days.d)
    into v_days
    from days
    left join g on g.d = days.d
    left join a on a.d = days.d
    left join s on s.d = days.d
    left join t on t.d = days.d
    left join i on i.d = days.d
    left join p on p.d = days.d;

  return jsonb_build_object(
    'roles', v_roles,
    'developers', (select count(*) from public.profiles where is_developer),
    'active_24h', v_active_24h,
    'active_7d', v_active_7d,
    'days', v_days
  );
end;
$$;

-- ИИ: по дням за 14 дней, по функциям и моделям за сутки
create function public.dev_ai_usage()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_from timestamptz := ((v_today - 13)::timestamp at time zone 'Asia/Almaty');
  v_days jsonb;
  v_last24 jsonb;
  v_features jsonb;
  v_models jsonb;
begin
  perform public.require_developer();

  with days as (
    select generate_series(v_today - 13, v_today, interval '1 day')::date as d
  ),
  u as (
    select (created_at at time zone 'Asia/Almaty')::date as d,
           count(*) as requests,
           count(*) filter (where status <> 'ok') as errors,
           count(*) filter (where status = 'overloaded') as overloaded,
           count(*) filter (where fallback_used) as fallback,
           round(avg(latency_ms)) as latency
      from public.ai_usage where created_at >= v_from group by 1
  )
  select jsonb_agg(jsonb_build_object(
           'date', days.d,
           'requests', coalesce(u.requests, 0),
           'errors', coalesce(u.errors, 0),
           'overloaded', coalesce(u.overloaded, 0),
           'fallback', coalesce(u.fallback, 0),
           'latency_ms', u.latency
         ) order by days.d)
    into v_days
    from days left join u on u.d = days.d;

  select jsonb_build_object(
           'requests', count(*),
           'errors', count(*) filter (where status <> 'ok'),
           'overloaded', count(*) filter (where status = 'overloaded'),
           'limit', count(*) filter (where status = 'limit'),
           'fallback', count(*) filter (where fallback_used),
           'latency_ms', round(avg(latency_ms)),
           'latency_p95_ms', percentile_disc(0.95) within group (order by latency_ms),
           'input_chars', coalesce(sum(input_chars), 0),
           'output_chars', coalesce(sum(output_chars), 0)
         )
    into v_last24
    from public.ai_usage where created_at > now() - interval '24 hours';

  select coalesce(jsonb_agg(jsonb_build_object(
           'feature', feature, 'requests', n, 'errors', e, 'latency_ms', l
         ) order by feature), '[]')
    into v_features
    from (select feature, count(*) as n, count(*) filter (where status <> 'ok') as e,
                 round(avg(latency_ms)) as l
            from public.ai_usage where created_at > now() - interval '24 hours'
           group by feature) t;

  select coalesce(jsonb_agg(jsonb_build_object('model', model, 'requests', n) order by n desc), '[]')
    into v_models
    from (select coalesce(model, '—') as model, count(*) as n
            from public.ai_usage where created_at > now() - interval '24 hours'
           group by 1) t;

  return jsonb_build_object(
    'last24', v_last24,
    'features', v_features,
    'models', v_models,
    'days', v_days
  );
end;
$$;

-- Обращения: роль и текст, без автора
create function public.dev_tickets(p_status text default null, p_limit int default 200)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_developer();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', t.id,
             'created_at', t.created_at,
             'role', t.role,
             'message', t.message,
             'page', t.page,
             'user_agent', t.user_agent,
             'app_version', t.app_version,
             'status', t.status,
             'dev_reply', t.dev_reply,
             'replied_at', t.replied_at,
             'updated_at', t.updated_at
           ) order by t.created_at desc), '[]')
      from (
        select * from public.support_tickets
         where p_status is null or status = p_status
         order by created_at desc
         limit least(greatest(coalesce(p_limit, 200), 1), 500)
      ) t
  );
end;
$$;

create function public.dev_set_ticket_status(p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_developer();
  if p_status not in ('new', 'in_progress', 'done') then
    raise exception 'Неизвестный статус обращения';
  end if;
  update public.support_tickets
     set status = p_status, updated_at = now()
   where id = p_id;
  if not found then
    raise exception 'Обращение не найдено';
  end if;
end;
$$;

-- Ответ: виден в «Мои обращения» + уведомление автору
create function public.dev_reply_ticket(p_id uuid, p_text text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_text text := btrim(coalesce(p_text, ''));
  v_row public.support_tickets;
begin
  perform public.require_developer();
  if v_text = '' then
    raise exception 'Напишите ответ';
  end if;
  if length(v_text) > 1000 then
    raise exception 'Ответ — не длиннее 1000 символов';
  end if;
  update public.support_tickets
     set dev_reply = v_text,
         replied_at = now(),
         status = case when status = 'new' then 'in_progress' else status end,
         updated_at = now()
   where id = p_id
   returning * into v_row;
  if not found then
    raise exception 'Обращение не найдено';
  end if;
  perform public.notify(
    v_row.profile_id, 'support', 'Ответ на ваше обращение', v_text, 'support',
    jsonb_build_object('ticket_id', v_row.id), 'support:' || v_row.id, 'merge'
  );
end;
$$;

-- Режим обслуживания и предупреждение
create function public.dev_set_maintenance(
  p_on boolean,
  p_message text default '',
  p_notice_at timestamptz default null,
  p_notice_text text default ''
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.require_developer();
  update public.app_settings
     set maintenance = coalesce(p_on, false),
         maintenance_message = left(btrim(coalesce(p_message, '')), 500),
         notice_at = p_notice_at,
         notice_text = left(btrim(coalesce(p_notice_text, '')), 300),
         updated_by = auth.uid(),
         updated_at = now()
   where id;
  return public.app_status();
end;
$$;

-- -----------------------------------------------------------------------------
-- Права
-- -----------------------------------------------------------------------------
revoke execute on function public.protect_profile_developer() from public, anon, authenticated;
revoke execute on function public.require_developer() from public, anon, authenticated;
revoke execute on function public.support_ticket_limit() from public, anon;

revoke execute on function public.is_developer() from public, anon;
revoke execute on function public.app_status() from public, anon;
revoke execute on function public.create_support_ticket(text, text, text, text) from public, anon;
revoke execute on function public.dev_health() from public, anon;
revoke execute on function public.dev_usage() from public, anon;
revoke execute on function public.dev_ai_usage() from public, anon;
revoke execute on function public.dev_tickets(text, int) from public, anon;
revoke execute on function public.dev_set_ticket_status(uuid, text) from public, anon;
revoke execute on function public.dev_reply_ticket(uuid, text) from public, anon;
revoke execute on function public.dev_set_maintenance(boolean, text, timestamptz, text) from public, anon;

grant execute on function public.is_developer() to authenticated;
grant execute on function public.app_status() to authenticated;
grant execute on function public.create_support_ticket(text, text, text, text) to authenticated;
grant execute on function public.dev_health() to authenticated;
grant execute on function public.dev_usage() to authenticated;
grant execute on function public.dev_ai_usage() to authenticated;
grant execute on function public.dev_tickets(text, int) to authenticated;
grant execute on function public.dev_set_ticket_status(uuid, text) to authenticated;
grant execute on function public.dev_reply_ticket(uuid, text) to authenticated;
grant execute on function public.dev_set_maintenance(boolean, text, timestamptz, text) to authenticated;

-- check_request — SECURITY INVOKER, его вызывает PostgREST под ролью запроса
revoke execute on function public.check_request() from public;
grant execute on function public.check_request() to anon, authenticated;

-- -----------------------------------------------------------------------------
-- pg_cron: журнал ИИ — 180 дней
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'ai-usage-cleanup', '30 3 * * *',
      $job$delete from public.ai_usage where created_at < now() - interval '180 days'$job$
    );
  end if;
exception
  when others then
    raise notice 'pg_cron недоступен (%), журнал ИИ не чистится автоматически', sqlerrm;
end;
$$;
