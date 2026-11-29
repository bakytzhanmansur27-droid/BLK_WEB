-- =============================================================================
-- «Telegram-дежурный»: цифры утренней и недельной сводки (GET
-- /api/cron/daily-report, секретным ключом). Только агрегаты: числа,
-- названия групп и учреждений — без ФИО, email, телефонов. Клиенту закрыто.
-- =============================================================================

-- Кто писал в Blink по дням (Алматы). ai_rate_events живёт ~25 ч, а пилоту
-- нужны цифры со старта — триггер переносит сюда «профиль × день» (+ число)
create table public.telegram_blink_days (
  day date not null,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  n int not null default 0 check (n >= 0),
  primary key (day, profile_id)
);

alter table public.telegram_blink_days enable row level security;
revoke all on public.telegram_blink_days from public, anon, authenticated;

create or replace function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage', 'institutions', 'ai_rate_events',
               'auth_login_attempts', 'certificate_verify_attempts',
               'telegram_alert_state', 'telegram_event_counts', 'telegram_blink_days']
$$;

create or replace function public.telegram_note_blink()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.feature = 'blink' then
    insert into public.telegram_blink_days (day, profile_id, n)
    values ((new.created_at at time zone 'Asia/Almaty')::date, new.profile_id, 1)
    on conflict (day, profile_id) do update set n = public.telegram_blink_days.n + 1;
  end if;
  return new;
end;
$$;

create trigger ai_rate_events_telegram
  after insert on public.ai_rate_events
  for each row execute function public.telegram_note_blink();

-- Действия людей за период: вход, QR, ручная отметка, открытие QR, тест,
-- тренировка, сдача, Blink. Одна строка — профиль и момент действия
create or replace function public.telegram_acts(p_from timestamptz, p_to timestamptz)
returns table (profile_id uuid, at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select e.profile_id, e.created_at from public.login_events e
   where e.created_at >= p_from and e.created_at < p_to
  union all
  select u.id, u.last_sign_in_at from auth.users u
   where u.last_sign_in_at >= p_from and u.last_sign_in_at < p_to
  union all
  select b.profile_id, (b.day::timestamp + interval '12 hours') at time zone 'Asia/Almaty'
    from public.telegram_blink_days b
   where b.day >= (p_from at time zone 'Asia/Almaty')::date
     and b.day < (p_to at time zone 'Asia/Almaty')::date
  union all
  select s.profile_id, a.marked_at from public.attendance a
    join public.students s on s.institution_id = a.institution_id and s.id = a.student_id
   where a.method = 'qr' and a.status in ('present', 'late') and s.profile_id is not null
     and a.marked_at >= p_from and a.marked_at < p_to
  union all
  select a.marked_by, a.marked_at from public.attendance a
   where a.method = 'manual' and a.marked_by is not null
     and a.marked_at >= p_from and a.marked_at < p_to
  union all
  select x.opened_by, x.started_at from public.attendance_sessions x
   where x.opened_by is not null and x.started_at >= p_from and x.started_at < p_to
  union all
  select s.profile_id, r.submitted_at from public.test_results r
    join public.students s on s.institution_id = r.institution_id and s.id = r.student_id
   where s.profile_id is not null and r.submitted_at >= p_from and r.submitted_at < p_to
  union all
  select s.profile_id, p.finished_at from public.exam_practice_attempts p
    join public.students s on s.institution_id = p.institution_id and s.id = p.student_id
   where s.profile_id is not null and p.finished_at >= p_from and p.finished_at < p_to
  union all
  select s.profile_id, m.submitted_at from public.submissions m
    join public.students s on s.institution_id = m.institution_id and s.id = m.student_id
   where s.profile_id is not null and m.submitted_at >= p_from and m.submitted_at < p_to
$$;

-- Вызов Blink в ai_usage (не «обработанная попытка» перед ответом запасной
-- модели — lib/ai/usage.ts handledAttempts) и ошибка ли он
create or replace function public.telegram_ai_call(u public.ai_usage)
returns boolean language sql immutable set search_path = '' as $$
  select not (u.fallback_used and u.model is not null and u.input_chars = 0
              and u.output_chars = 0 and u.status in ('quota_429', 'overloaded'))
$$;

-- Вся платформа за период: по учреждениям (активные по ролям, входы, QR,
-- тесты, Blink, топ-5 групп) и ошибки сервера по маршрутам
create or replace function public.telegram_platform_stats(p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inst jsonb;
  v_server jsonb;
begin
  with active as (
    select distinct p.id, p.institution_id, p.role::text as role
      from public.telegram_acts(p_from, p_to) a
      join public.profiles p on p.id = a.profile_id
     where p.institution_id is not null and p.role::text <> 'developer'
  ),
  group_events as (
    select s.institution_id, s.group_id, count(*) as n
      from public.attendance a
      join public.students s on s.institution_id = a.institution_id and s.id = a.student_id
     where a.method = 'qr' and a.status in ('present', 'late')
       and a.marked_at >= p_from and a.marked_at < p_to
     group by 1, 2
    union all
    select s.institution_id, s.group_id, count(*) from public.test_results r
      join public.students s on s.institution_id = r.institution_id and s.id = r.student_id
     where r.submitted_at >= p_from and r.submitted_at < p_to group by 1, 2
    union all
    select s.institution_id, s.group_id, count(*) from public.exam_practice_attempts x
      join public.students s on s.institution_id = x.institution_id and s.id = x.student_id
     where x.finished_at >= p_from and x.finished_at < p_to group by 1, 2
    union all
    select s.institution_id, s.group_id, count(*) from public.submissions m
      join public.students s on s.institution_id = m.institution_id and s.id = m.student_id
     where m.submitted_at >= p_from and m.submitted_at < p_to group by 1, 2
    union all
    select s.institution_id, s.group_id, sum(b.n) from public.telegram_blink_days b
      join public.students s on s.profile_id = b.profile_id
     where b.day >= (p_from at time zone 'Asia/Almaty')::date
       and b.day < (p_to at time zone 'Asia/Almaty')::date
     group by 1, 2
  ),
  groups_top as (
    select institution_id, group_id, sum(n)::int as n,
           row_number() over (partition by institution_id order by sum(n) desc, group_id) as rn
      from group_events group by 1, 2
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'name', i.name,
      'students', (select count(*) from active a where a.institution_id = i.id and a.role = 'student'),
      'teachers', (select count(*) from active a where a.institution_id = i.id and a.role = 'teacher'),
      'admins', (select count(*) from active a where a.institution_id = i.id and a.role = 'admin'),
      'logins', (select count(*) from public.login_events e
                  where e.institution_id = i.id and e.created_at >= p_from and e.created_at < p_to),
      'qr', (select count(*) from public.attendance a
              where a.institution_id = i.id and a.method = 'qr' and a.status in ('present', 'late')
                and a.marked_at >= p_from and a.marked_at < p_to),
      'tests', (select count(*) from public.test_results r
                 where r.institution_id = i.id and r.submitted_at >= p_from and r.submitted_at < p_to),
      'blink', (select count(*) from public.ai_usage u
                 where u.institution_id = i.id and u.feature = 'blink' and public.telegram_ai_call(u)
                   and u.created_at >= p_from and u.created_at < p_to),
      'blink_errors', (select count(*) from public.ai_usage u
                        where u.institution_id = i.id and u.feature = 'blink' and public.telegram_ai_call(u)
                          and u.status not in ('ok', 'fallback', 'blocked')
                          and u.created_at >= p_from and u.created_at < p_to),
      'top_groups', (select coalesce(jsonb_agg(jsonb_build_object('group', g.group_id, 'n', g.n)
                                               order by g.rn), '[]'::jsonb)
                       from groups_top g where g.institution_id = i.id and g.rn <= 5)
    ) order by i.name), '[]'::jsonb)
    into v_inst
    from public.institutions i;

  select coalesce(jsonb_agg(jsonb_build_object('route', label, 'n', n) order by n desc, label), '[]'::jsonb)
    into v_server
    from (select label, sum(n)::int as n from public.telegram_event_counts
           where kind = 'server_5xx' and bucket >= p_from and bucket < p_to
           group by label) c;

  return jsonb_build_object('institutions', v_inst, 'server_errors', v_server);
end;
$$;

-- Пилотная группа (код без учёта регистра, во всех учреждениях) за период;
-- signed_in и invited — на сейчас, остальное — за [p_from, p_to)
create or replace function public.telegram_pilot_stats(p_group text, p_from timestamptz, p_to timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v jsonb;
begin
  with grp as (
    select g.institution_id, g.id from public.groups g where lower(g.id) = lower(trim(p_group))
  ),
  st as (
    select s.institution_id, s.id, s.profile_id from public.students s
      join grp on grp.institution_id = s.institution_id and grp.id = s.group_id
     where s.archived_at is null
  ),
  gl as (
    select l.institution_id, l.id, l.teacher_id from public.lessons l
      join grp on grp.institution_id = l.institution_id and grp.id = l.group_id
  ),
  acts as (
    select a.profile_id, (a.at at time zone 'Asia/Almaty')::date as day
      from public.telegram_acts(p_from, p_to) a
  ),
  marks as (
    select a.lesson_id, a.date, a.student_id, a.method::text as method, a.status::text as status
      from public.attendance a
      join st on st.institution_id = a.institution_id and st.id = a.student_id
     where a.marked_at >= p_from and a.marked_at < p_to
  ),
  tch as (
    select distinct t.profile_id from public.teachers t
      join gl on gl.institution_id = t.institution_id and gl.teacher_id = t.id
  )
  select jsonb_build_object(
    'groups', (select count(*) from grp),
    'students', (select count(*) from st),
    'invited', (select count(*) from st where st.profile_id is not null),
    'signed_in', (select count(*) from st join auth.users u on u.id = st.profile_id
                   where u.last_sign_in_at is not null),
    'active', (select count(distinct st.id) from st join acts on acts.profile_id = st.profile_id),
    'returning', (select count(*) from (
                    select st.id from st join acts on acts.profile_id = st.profile_id
                     group by st.id having count(distinct acts.day) >= 2) r),
    'qr_lessons', (select count(*) from public.attendance_sessions x
                    join gl on gl.institution_id = x.institution_id and gl.id = x.lesson_id
                   where x.started_at >= p_from and x.started_at < p_to),
    'qr_students', (select count(distinct student_id) from marks
                     where method = 'qr' and status in ('present', 'late')),
    'qr_marks', (select count(*) from marks where method = 'qr' and status in ('present', 'late')),
    'present_marks', (select count(*) from marks where status in ('present', 'late')),
    'tests', (select count(*) from public.test_results r
               join st on st.institution_id = r.institution_id and st.id = r.student_id
              where r.submitted_at >= p_from and r.submitted_at < p_to),
    'prep_students', (select count(distinct x.student_id) from public.exam_practice_attempts x
                       join st on st.institution_id = x.institution_id and st.id = x.student_id
                      where x.finished_at >= p_from and x.finished_at < p_to),
    'practice', (select count(*) from public.exam_practice_attempts x
                  join st on st.institution_id = x.institution_id and st.id = x.student_id
                 where x.finished_at >= p_from and x.finished_at < p_to),
    'blink_students', (select count(distinct b.profile_id) from public.telegram_blink_days b
                        join st on st.profile_id = b.profile_id
                       where b.day >= (p_from at time zone 'Asia/Almaty')::date
                         and b.day < (p_to at time zone 'Asia/Almaty')::date),
    'blink_requests', (select coalesce(sum(b.n), 0) from public.telegram_blink_days b
                        join st on st.profile_id = b.profile_id
                       where b.day >= (p_from at time zone 'Asia/Almaty')::date
                         and b.day < (p_to at time zone 'Asia/Almaty')::date),
    -- ai_usage без пользователя: доля ошибок — по студентам учреждения пилота
    'blink_calls', (select count(*) from public.ai_usage u
                     where u.institution_id in (select institution_id from grp)
                       and u.feature = 'blink' and u.role = 'student' and public.telegram_ai_call(u)
                       and u.created_at >= p_from and u.created_at < p_to),
    'blink_errors', (select count(*) from public.ai_usage u
                      where u.institution_id in (select institution_id from grp)
                        and u.feature = 'blink' and u.role = 'student' and public.telegram_ai_call(u)
                        and u.status not in ('ok', 'fallback', 'blocked')
                        and u.created_at >= p_from and u.created_at < p_to),
    'teachers', (select count(*) from tch),
    'teachers_active', (select count(*) from tch where tch.profile_id in (select profile_id from acts)),
    'lessons_marked', (select count(*) from (select distinct lesson_id, date from marks) m)
  ) into v;
  return v;
end;
$$;

revoke execute on function public.telegram_note_blink() from public, anon, authenticated;
revoke execute on function public.telegram_acts(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.telegram_ai_call(public.ai_usage) from public, anon, authenticated;
revoke execute on function public.telegram_platform_stats(timestamptz, timestamptz) from public, anon, authenticated;
revoke execute on function public.telegram_pilot_stats(text, timestamptz, timestamptz) from public, anon, authenticated;
