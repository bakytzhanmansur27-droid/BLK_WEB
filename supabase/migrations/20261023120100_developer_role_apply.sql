-- =============================================================================
-- Разработчик — отдельная роль вне учреждения (после 20261023120000_developer_role).
--
-- 1. Аккаунты с is_developer = true переводятся на role = 'developer';
--    дальше роль и флаг совпадают всегда (check profiles_developer_role).
--    Назначить/снять — только SQL-запросом (без auth.uid()): триггер
--    profiles_protect_developer теперь стережёт и роль; админ учреждения
--    не может ни сделать кого-то разработчиком, ни понизить разработчика.
-- 2. Данные учреждения разработчику закрыты: restrictive-политика
--    «developer: no institution data» на всех таблицах public, кроме
--    платформенных и своих (profiles, inbox, push_subscriptions,
--    support_tickets, app_settings, ai_usage), и на storage.objects.
--    Агрегаты — только через dev_* (security definer).
-- 3. Профиль разработчика не виден учреждению (restrictive на profiles).
-- 4. Разработчик не считается в dev_usage() (роли, активные) и не пишет
--    обращения. Объявления «всем» он и так не получает: notifications_fanout
--    рассылает только студентам и преподавателям с аккаунтом.
-- При мультиарендности: у разработчика нет institution_id — политики
-- учреждения отрежут его без особых правил.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Перевод аккаунтов и связь роли с флагом
-- -----------------------------------------------------------------------------
update public.profiles set role = 'developer' where is_developer and role <> 'developer';

alter table public.profiles
  add constraint profiles_developer_role check ((role = 'developer') = is_developer);

create or replace function public.protect_profile_developer()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null
     and ((tg_op = 'INSERT' and (new.is_developer or new.role = 'developer'))
          or (tg_op = 'UPDATE'
              and (new.is_developer is distinct from old.is_developer
                   or (new.role = 'developer') is distinct from (old.role = 'developer')))) then
    raise exception 'Флаг разработчика ставится только SQL-запросом в Supabase'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Данные учреждения — не разработчику
-- -----------------------------------------------------------------------------
-- Платформенные и личные таблицы, где разработчик видит своё (или ничего)
create function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage']
$$;

do $$
declare
  t text;
begin
  for t in
    select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and c.relname <> all (public.platform_tables())
  loop
    execute format(
      'create policy "developer: no institution data" on public.%I
         as restrictive for all to authenticated
         using (not (select public.is_developer()))
         with check (not (select public.is_developer()))',
      t
    );
  end loop;
end;
$$;

-- Файлы учреждения (сдачи, материалы, фото); логотип — публичный бакет по ссылке
create policy "developer: no institution files" on storage.objects
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- -----------------------------------------------------------------------------
-- 3. Профиль разработчика учреждению не виден (ни админу)
-- -----------------------------------------------------------------------------
create policy "developer: hidden from institution" on public.profiles
  as restrictive for all to authenticated
  using (role <> 'developer' or id = (select auth.uid()))
  with check (role <> 'developer' or id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- 4. Статистика и обращения — без разработчиков
-- -----------------------------------------------------------------------------
create or replace function public.dev_usage()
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
    from (select role::text as role, count(*) as n
            from public.profiles where role <> 'developer' group by 1) t;

  -- Активность: обновление сессии (auth.sessions), иначе последний вход
  if to_regclass('auth.sessions') is not null then
    with seen as (
      select user_id as id, max(updated_at) as at from auth.sessions group by 1
      union all
      select id, last_sign_in_at from auth.users
    )
    select count(distinct s.id) filter (where s.at > now() - interval '24 hours'),
           count(distinct s.id) filter (where s.at > now() - interval '7 days')
      into v_active_24h, v_active_7d
      from seen s
      join public.profiles p on p.id = s.id and p.role <> 'developer';
  else
    select count(*) filter (where u.last_sign_in_at > now() - interval '24 hours'),
           count(*) filter (where u.last_sign_in_at > now() - interval '7 days')
      into v_active_24h, v_active_7d
      from auth.users u
      join public.profiles p on p.id = u.id and p.role <> 'developer';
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
    'active_24h', v_active_24h,
    'active_7d', v_active_7d,
    'days', v_days
  );
end;
$$;

create or replace function public.create_support_ticket(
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
  if v_role = 'developer' then
    raise exception 'Обращения отправляют пользователи учреждения';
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

revoke execute on function public.platform_tables() from public, anon;
