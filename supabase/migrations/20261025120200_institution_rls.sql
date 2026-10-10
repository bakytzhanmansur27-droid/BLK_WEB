-- =============================================================================
-- Мультиарендность, этап 3: изоляция учреждений.
--
-- 1. RLS: restrictive «institution: own» на каждой таблице учреждения —
--    видно и меняется только своё учреждение (institution_id =
--    current_institution()), поверх прежних политик ролей. Профили: админ
--    видит и меняет только профили своего учреждения.
-- 2. Security definer функции обходят RLS — в каждой учреждение проверяется
--    явно: помощники RLS, QR-отметка, тесты, уведомления и рассылки,
--    привязка аккаунтов, журнал. Справочные функции триггеров получают
--    учреждение параметром (коды в двух учреждениях совпадают).
-- 3. Storage: restrictive «institution: own files» — файл принадлежит
--    учреждению по пути (file_institution()): материалы —
--    {institution_id}/{teacher_id}/…, сдачи — по заданию, фото — по профилю,
--    логотип — branding/{institution_id}/…; пути до мультиарендности
--    ({teacher_id}/…, logo/…) — только у учреждения с legacy_paths (№1).
-- 4. Приостановленное учреждение (institutions.status = suspended): любой
--    запрос PostgREST его пользователей — PT403 «Доступ приостановлен»
--    (check_request), app_status() сообщает suspended.
-- 5. dev_*: параметр p_institution (null — все учреждения).
-- Разработчик — без institution_id: политики учреждения отрезают его сами,
-- прежние restrictive-запреты «developer: …» остаются.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. RLS
-- -----------------------------------------------------------------------------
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
      'create policy "institution: own" on public.%I
         as restrictive for all to authenticated
         using (institution_id = (select public.current_institution()))
         with check (institution_id = (select public.current_institution()))',
      t
    );
  end loop;
end;
$$;

-- Профили: свой — всегда, остальные — только своего учреждения
create policy "institution: own profiles" on public.profiles
  as restrictive for all to authenticated
  using (id = (select auth.uid()) or institution_id = (select public.current_institution()))
  with check (id = (select auth.uid()) or institution_id = (select public.current_institution()));

-- -----------------------------------------------------------------------------
-- 2. Помощники RLS: всё — в учреждении вошедшего
-- -----------------------------------------------------------------------------
create or replace function public.current_student_id()
returns text
language sql stable security definer set search_path = ''
as $$
  select id from public.students
   where profile_id = auth.uid() and institution_id = public.current_institution()
$$;

create or replace function public.current_teacher_id()
returns text
language sql stable security definer set search_path = ''
as $$
  select id from public.teachers
   where profile_id = auth.uid() and institution_id = public.current_institution()
$$;

create or replace function public.current_student_group()
returns text
language sql stable security definer set search_path = ''
as $$
  select group_id from public.students
   where profile_id = auth.uid() and institution_id = public.current_institution()
$$;

create or replace function public.teaches_group(p_group_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.lessons
    where institution_id = public.current_institution()
      and group_id = p_group_id and teacher_id = public.current_teacher_id()
  ) or exists (
    select 1 from public.curriculum
    where institution_id = public.current_institution()
      and group_id = p_group_id and teacher_id = public.current_teacher_id()
  )
$$;

create or replace function public.teaches_subject(p_group_id text, p_subject_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.lessons
    where institution_id = public.current_institution()
      and group_id = p_group_id and subject_id = p_subject_id
      and teacher_id = public.current_teacher_id()
  ) or exists (
    select 1 from public.curriculum
    where institution_id = public.current_institution()
      and group_id = p_group_id and subject_id = p_subject_id
      and teacher_id = public.current_teacher_id()
  )
$$;

create or replace function public.student_group(p_student_id text)
returns text
language sql stable security definer set search_path = ''
as $$
  select group_id from public.students
   where institution_id = public.current_institution() and id = p_student_id
$$;

-- Учреждение приостановлено (для вошедшего)
create function public.institution_suspended()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select i.status = 'suspended'
      from public.profiles p join public.institutions i on i.id = p.institution_id
     where p.id = auth.uid()
  ), false)
$$;

-- -----------------------------------------------------------------------------
-- 3. Справочные функции триггеров: учреждение — параметром
-- -----------------------------------------------------------------------------
drop function public.student_profile(text);
drop function public.teacher_profile(text);
drop function public.subject_name(text);

create function public.student_profile(p_institution uuid, p_student_id text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select profile_id from public.students
   where institution_id = p_institution and id = p_student_id
     and status = 'active' and archived_at is null
$$;

create function public.teacher_profile(p_institution uuid, p_teacher_id text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select profile_id from public.teachers
   where institution_id = p_institution and id = p_teacher_id and archived_at is null
$$;

create function public.subject_name(p_institution uuid, p_subject_id text)
returns text
language sql stable security definer set search_path = ''
as $$
  select coalesce((select name from public.subjects
                    where institution_id = p_institution and id = p_subject_id),
                  p_subject_id)
$$;

-- Время пар — из настроек учреждения пары
drop function public.lesson_starts_at(date, smallint);
drop function public.lesson_ends_at(date, smallint);
drop function public.slot_start(smallint);
drop function public.slot_end(smallint);

create function public.slot_start(p_institution uuid, p_slot smallint)
returns time
language sql stable security definer set search_path = ''
as $$
  select (slots -> p_slot ->> 'start')::time from public.institution_settings
   where institution_id = p_institution
$$;

create function public.slot_end(p_institution uuid, p_slot smallint)
returns time
language sql stable security definer set search_path = ''
as $$
  select (slots -> p_slot ->> 'end')::time from public.institution_settings
   where institution_id = p_institution
$$;

create function public.lesson_starts_at(p_institution uuid, p_date date, p_slot smallint)
returns timestamptz
language sql stable set search_path = ''
as $$ select (p_date + public.slot_start(p_institution, p_slot)) at time zone 'Asia/Almaty' $$;

create function public.lesson_ends_at(p_institution uuid, p_date date, p_slot smallint)
returns timestamptz
language sql stable set search_path = ''
as $$ select (p_date + public.slot_end(p_institution, p_slot)) at time zone 'Asia/Almaty' $$;

-- Конфликты расписания — в пределах учреждения
drop function public.lesson_conflicts(smallint, smallint, text, text, text, uuid);

create function public.lesson_conflicts(
  p_institution uuid, p_day smallint, p_slot smallint, p_group_id text,
  p_teacher_id text, p_room_id text, p_ignore_id uuid default null
)
returns setof text
language sql stable set search_path = ''
as $$
  with same_time as (
    select l.group_id, l.teacher_id, l.room_id,
           s.name as subject,
           public.short_name(t.full_name) as teacher,
           public.room_label(r.name) as room,
           r.name as room_name
    from public.lessons l
    join public.subjects s on s.institution_id = l.institution_id and s.id = l.subject_id
    join public.teachers t on t.institution_id = l.institution_id and t.id = l.teacher_id
    join public.rooms r on r.institution_id = l.institution_id and r.id = l.room_id
    where l.institution_id = p_institution
      and l.day = p_day and l.slot = p_slot
      and l.id is distinct from p_ignore_id
  ),
  me as (
    select (select name from public.rooms
             where institution_id = p_institution and id = p_room_id) as room_name,
           (select capacity from public.rooms
             where institution_id = p_institution and id = p_room_id) as capacity,
           (select count(*) from public.students
             where institution_id = p_institution and group_id = p_group_id
               and status = 'active') as students
  )
  select format('%s в это время ведёт %s у %s, %s', teacher, subject, group_id, room)
    from same_time where teacher_id = p_teacher_id and group_id <> p_group_id
  union all
  select format('Аудитория %s занята: %s у %s (%s)', room_name, subject, group_id, teacher)
    from same_time where room_id = p_room_id and group_id <> p_group_id
  union all
  select format('У %s в это время уже есть пара: %s, %s', group_id, subject, room)
    from same_time where group_id = p_group_id
  union all
  select format('Аудитория %s мала для %s: мест %s, студентов %s', me.room_name, p_group_id, me.capacity, me.students)
    from me where me.capacity < me.students
$$;

create or replace function public.check_lesson_conflicts()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_conflicts text;
begin
  if new.conflict_ack then
    return new;
  end if;
  select string_agg(c, '; ') into v_conflicts
  from public.lesson_conflicts(
    new.institution_id, new.day, new.slot, new.group_id, new.teacher_id, new.room_id, new.id
  ) as c;
  if v_conflicts is not null then
    raise exception 'Конфликт расписания: %', v_conflicts
      using hint = 'Сохраните с conflict_ack = true, чтобы подтвердить';
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Справочники и люди: триггеры — в пределах учреждения строки
-- -----------------------------------------------------------------------------
create or replace function public.clear_moved_headman()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.groups set headman_id = null
   where institution_id = new.institution_id
     and headman_id = new.id and id <> new.group_id;
  return new;
end;
$$;

create or replace function public.validate_group_headman()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.headman_id is not null and not exists (
    select 1 from public.students
    where institution_id = new.institution_id
      and id = new.headman_id and group_id = new.id
  ) then
    raise exception 'Староста должен быть студентом группы %', new.id;
  end if;
  return new;
end;
$$;

create or replace function public.protect_teacher_archive()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_lessons int;
begin
  if new.archived_at is not null and old.archived_at is null then
    select count(*) into v_lessons from public.lessons
     where institution_id = new.institution_id and teacher_id = new.id;
    if v_lessons > 0 then
      raise exception 'У преподавателя % пар в расписании — сначала переназначьте их', v_lessons;
    end if;
  end if;
  return new;
end;
$$;

-- Журнал: запись — в учреждение строки
create or replace function public.write_audit_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if current_setting('blk.recalc', true) = 'on' and pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  insert into public.audit_log
    (actor_id, action, table_name, record_id, old_data, new_data, institution_id)
  values (
    auth.uid(),
    tg_op,
    tg_table_name,
    case tg_table_name
      when 'student_private' then coalesce(v_new ->> 'student_id', v_old ->> 'student_id')
      when 'teacher_private' then coalesce(v_new ->> 'teacher_id', v_old ->> 'teacher_id')
      else coalesce(v_new ->> 'id', v_old ->> 'id')
    end,
    v_old,
    v_new,
    coalesce(v_new ->> 'institution_id', v_old ->> 'institution_id')::uuid
  );
  return coalesce(new, old);
end;
$$;

create or replace function public.log_export(p_table text, p_ids text[], p_format text default 'xlsx')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Только администратор может выгружать списки';
  end if;
  if p_table not in ('students', 'teachers', 'analytics') then
    raise exception 'Неизвестный список: %', p_table;
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data, institution_id)
  values (
    auth.uid(), 'EXPORT', p_table, null,
    jsonb_build_object('ids', to_jsonb(p_ids), 'count', cardinality(p_ids), 'format', p_format),
    public.current_institution()
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Материалы: путь {institution_id}/{teacher_id}/<файл>
--    (до мультиарендности — {teacher_id}/<файл>, только у legacy_paths)
-- -----------------------------------------------------------------------------
create or replace function public.materials_guard_path()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_path text[] := string_to_array(new.storage_path, '/');
  v_legacy boolean := coalesce(
    (select legacy_paths from public.institutions where id = new.institution_id), false);
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if not (
       (coalesce(array_length(v_path, 1), 0) = 3
        and v_path[1] = new.institution_id::text
        and v_path[2] = new.teacher_id
        and v_path[3] <> '')
    or (v_legacy
        and coalesce(array_length(v_path, 1), 0) = 2
        and v_path[1] = new.teacher_id
        and v_path[2] <> '')
  ) then
    raise exception 'Файл материала должен лежать в папке преподавателя'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create or replace function public.materials_sync_assignment()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_assignment public.assignments;
begin
  if new.assignment_id is not null then
    select * into v_assignment from public.assignments
     where institution_id = new.institution_id and id = new.assignment_id;
    if v_assignment.teacher_id is distinct from new.teacher_id then
      raise exception 'Материал можно прикрепить только к своему заданию';
    end if;
    new.group_id := v_assignment.group_id;
    new.subject_id := v_assignment.subject_id;
  elsif new.subject_id is null then
    new.subject_id := (
      select l.subject_id from public.lessons l
      where l.institution_id = new.institution_id
        and l.teacher_id = new.teacher_id
        and (new.group_id is null or l.group_id = new.group_id)
      group by l.subject_id
      order by count(*) desc, l.subject_id
      limit 1
    );
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. QR-отметка: пара, сессия и студент — одного учреждения
-- -----------------------------------------------------------------------------
create or replace function public.audit_attendance_session(
  p_action text, p_session public.attendance_sessions, p_extra jsonb default '{}'::jsonb
)
returns void
language sql security definer set search_path = ''
as $$
  select public.audit_attendance_session(p_action, p_session, p_extra, auth.uid())
$$;

create or replace function public.audit_attendance_session(
  p_action text, p_session public.attendance_sessions, p_extra jsonb, p_actor uuid
)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data, institution_id)
  select p_actor, p_action, 'attendance_sessions', p_session.id::text,
         (to_jsonb(p_session) - 'secret')
           || jsonb_build_object('group_id', l.group_id, 'subject_id', l.subject_id, 'slot', l.slot)
           || p_extra,
         p_session.institution_id
    from public.lessons l
   where l.institution_id = p_session.institution_id and l.id = p_session.lesson_id
$$;

create or replace function public.attendance_mark_student(
  p_student public.students, p_session public.attendance_sessions, p_scanned timestamptz
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_lesson public.lessons;
  v_status public.attendance_status;
  v_row public.attendance;
  v_already boolean := false;
begin
  select * into v_lesson from public.lessons
   where institution_id = p_session.institution_id and id = p_session.lesson_id;
  if p_student.institution_id is distinct from v_lesson.institution_id
     or p_student.group_id <> v_lesson.group_id then
    raise exception 'Это не ваша группа';
  end if;
  if p_student.archived_at is not null or p_student.status <> 'active' then
    raise exception 'Ваша запись студента неактивна — обратитесь в деканат';
  end if;

  v_status := case
    when (p_scanned at time zone 'Asia/Almaty')::time
         > public.slot_start(v_lesson.institution_id, v_lesson.slot) + interval '15 minutes'
      then 'late' else 'present' end;

  insert into public.attendance
    (institution_id, lesson_id, date, student_id, status, method, session_id, marked_by, marked_at)
  values
    (v_lesson.institution_id, v_lesson.id, p_session.date, p_student.id, v_status, 'qr',
     p_session.id, auth.uid(), p_scanned)
  on conflict (lesson_id, date, student_id) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.attendance
     where lesson_id = v_lesson.id and date = p_session.date and student_id = p_student.id;
    -- Уже отмечен присутствующим — показываем ту же отметку, а не ошибку.
    -- «Отсутствовал»/«уваж.» поставил преподаватель — решает он.
    if v_row.status not in ('present', 'late') then
      raise exception 'Преподаватель уже поставил отметку на этой паре — обратитесь к нему';
    end if;
    v_already := true;
  end if;

  return jsonb_build_object(
    'subject', public.subject_name(v_lesson.institution_id, v_lesson.subject_id),
    'group', v_lesson.group_id,
    'slot', v_lesson.slot,
    'start', to_char(public.slot_start(v_lesson.institution_id, v_lesson.slot), 'HH24:MI'),
    'status', v_row.status,
    'marked_at', v_row.marked_at,
    'already', v_already
  );
end;
$$;

create or replace function public.attendance_session_by_token(p_token text)
returns public.attendance_sessions
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(coalesce(p_token, ''), '.');
  v_now timestamptz := public.attendance_now();
  v_current bigint := public.attendance_window();
  v_window bigint;
  v_session public.attendance_sessions;
begin
  if coalesce(array_length(v_parts, 1), 0) <> 3
     or v_parts[1] !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or v_parts[2] !~ '^\d{1,15}$' then
    raise exception 'Это не QR посещаемости Blvck.App';
  end if;
  v_window := v_parts[2]::bigint;

  select * into v_session from public.attendance_sessions where id = v_parts[1]::uuid;
  if not found
     or v_parts[3] <> public.attendance_sign(v_session.secret, v_session.id, v_window) then
    raise exception 'Неверный QR-код — отсканируйте код с экрана преподавателя';
  end if;
  if v_now >= public.lesson_ends_at(v_session.institution_id, v_session.date,
       (select slot from public.lessons
         where institution_id = v_session.institution_id and id = v_session.lesson_id)) then
    raise exception 'Пара уже закончилась — обратитесь к преподавателю';
  end if;
  if v_session.closed_at is not null
     or v_session.date <> (v_now at time zone 'Asia/Almaty')::date then
    raise exception 'Отметка на эту пару уже закрыта';
  end if;
  if v_window not in (v_current, v_current - 1) then
    raise exception 'QR устарел — отсканируйте ещё раз';
  end if;
  return v_session;
end;
$$;

create or replace function public.claim_attendance_token(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
  v_id uuid;
begin
  perform public.close_expired_attendance_sessions();
  v_session := public.attendance_session_by_token(p_token);
  insert into public.attendance_claims (institution_id, session_id, created_at)
  values (v_session.institution_id, v_session.id, public.attendance_now())
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.finish_attendance_session(
  p_session public.attendance_sessions, p_auto boolean
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_lesson public.lessons;
  v_session public.attendance_sessions;
  v_actor uuid := case when p_auto then null else auth.uid() end;
  v_absent int;
  v_counts jsonb;
begin
  select * into v_lesson from public.lessons
   where institution_id = p_session.institution_id and id = p_session.lesson_id;

  update public.attendance_sessions
     set closed_at = case
           when p_auto then greatest(started_at,
             least(public.attendance_now(),
                   public.lesson_ends_at(institution_id, date, v_lesson.slot)))
           else greatest(started_at, public.attendance_now()) end,
         auto_closed = p_auto
   where id = p_session.id and closed_at is null
   returning * into v_session;
  if v_session.id is null then
    -- Уже закрыта параллельно
    select * into v_session from public.attendance_sessions where id = p_session.id;
    return public.attendance_session_counts(v_session)
      || jsonb_build_object('auto_absent', 0, 'auto_closed', v_session.auto_closed);
  end if;

  insert into public.attendance
    (institution_id, lesson_id, date, student_id, status, method, session_id, marked_by)
  select v_lesson.institution_id, v_lesson.id, v_session.date, s.id,
         'absent'::public.attendance_status, 'qr'::public.attendance_method,
         v_session.id, v_actor
    from public.students s
   where s.institution_id = v_lesson.institution_id
     and s.group_id = v_lesson.group_id
     and s.status = 'active'
     and s.archived_at is null
  on conflict (lesson_id, date, student_id) do nothing;
  get diagnostics v_absent = row_count;

  v_counts := public.attendance_session_counts(v_session)
    || jsonb_build_object('auto_absent', v_absent);
  perform public.audit_attendance_session('UPDATE', v_session, v_counts, v_actor);
  return v_counts || jsonb_build_object('auto_closed', p_auto);
end;
$$;

-- Закрытие закончившихся — служебное, по всем учреждениям (pg_cron и RPC)
create or replace function public.close_expired_attendance_sessions()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
  v_count int := 0;
begin
  for v_session in
    select s.* from public.attendance_sessions s
      join public.lessons l on l.institution_id = s.institution_id and l.id = s.lesson_id
     where s.closed_at is null
       and public.attendance_now() >= public.lesson_ends_at(s.institution_id, s.date, l.slot)
     for update of s skip locked
  loop
    perform public.finish_attendance_session(v_session, true);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function public.own_open_session(p_session_id uuid)
returns public.attendance_sessions
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
begin
  perform public.close_expired_attendance_sessions();
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found
     or v_session.institution_id is distinct from public.current_institution()
     or v_session.teacher_id is distinct from public.current_teacher_id() then
    raise exception 'Сессия отметки не найдена';
  end if;
  if v_session.auto_closed then
    raise exception 'Пара закончилась — отметка завершена автоматически';
  end if;
  if v_session.closed_at is not null then
    raise exception 'Отметка на эту пару уже завершена';
  end if;
  return v_session;
end;
$$;

create or replace function public.close_attendance_session(p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
begin
  perform public.close_expired_attendance_sessions();
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found
     or v_session.institution_id is distinct from public.current_institution()
     or v_session.teacher_id is distinct from public.current_teacher_id() then
    raise exception 'Сессия отметки не найдена';
  end if;
  if v_session.closed_at is not null then
    if v_session.auto_closed then
      return public.attendance_session_counts(v_session)
        || jsonb_build_object('auto_absent', 0, 'auto_closed', true);
    end if;
    raise exception 'Отметка на эту пару уже завершена';
  end if;
  return public.finish_attendance_session(v_session, false);
end;
$$;

create or replace function public.open_attendance_session(p_lesson_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_teacher text := public.current_teacher_id();
  v_now timestamptz := public.attendance_now();
  v_today date := (v_now at time zone 'Asia/Almaty')::date;
  v_lesson public.lessons;
  v_session public.attendance_sessions;
begin
  perform public.close_expired_attendance_sessions();

  select * into v_lesson from public.lessons
   where institution_id = public.current_institution() and id = p_lesson_id;
  if not found then
    raise exception 'Пара не найдена';
  end if;
  if v_teacher is null or v_lesson.teacher_id <> v_teacher then
    raise exception 'Отмечать посещаемость может только преподаватель этой пары';
  end if;
  if v_lesson.day <> extract(isodow from v_today)::int - 1 then
    raise exception 'Эта пара не сегодня — отметка по QR доступна только в день занятия';
  end if;
  if v_now < public.lesson_starts_at(v_lesson.institution_id, v_today, v_lesson.slot)
             - public.attendance_open_before() then
    raise exception 'Пара ещё не началась — отметку по QR можно открыть за 10 минут до начала';
  end if;
  if v_now >= public.lesson_ends_at(v_lesson.institution_id, v_today, v_lesson.slot) then
    raise exception 'Пара уже закончилась — отметка по QR недоступна';
  end if;

  select * into v_session from public.attendance_sessions
   where lesson_id = p_lesson_id and date = v_today and closed_at is null;
  if not found then
    insert into public.attendance_sessions
      (institution_id, lesson_id, teacher_id, date, started_at, opened_by)
    values (v_lesson.institution_id, p_lesson_id, v_teacher, v_today, v_now, auth.uid())
    returning * into v_session;
    perform public.audit_attendance_session('INSERT', v_session, '{}'::jsonb, auth.uid());
  end if;

  return jsonb_build_object(
    'id', v_session.id,
    'lesson_id', v_session.lesson_id,
    'date', v_session.date,
    'started_at', v_session.started_at,
    'ends_at', public.lesson_ends_at(v_session.institution_id, v_session.date, v_lesson.slot)
  );
end;
$$;

create or replace function public.mark_attendance_code(p_code text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students;
  v_now timestamptz := public.attendance_now();
  v_today date := (v_now at time zone 'Asia/Almaty')::date;
  v_current bigint := public.attendance_window();
  v_code text := regexp_replace(coalesce(p_code, ''), '\s', '', 'g');
  v_session public.attendance_sessions;
  v_found public.attendance_sessions;
  v_any boolean := false;
  v_stale boolean := false;
begin
  perform public.close_expired_attendance_sessions();

  select * into v_student from public.students
   where profile_id = auth.uid() and institution_id = public.current_institution();
  if not found then
    raise exception 'Отметиться по QR может только студент';
  end if;
  if v_code !~ '^\d{6}$' then
    raise exception 'Код — 6 цифр под QR на экране преподавателя';
  end if;

  delete from public.attendance_code_attempts
   where institution_id = v_student.institution_id and student_id = v_student.id
     and created_at < v_now - interval '1 day';
  if (select count(*) from public.attendance_code_attempts
       where institution_id = v_student.institution_id and student_id = v_student.id
         and created_at > v_now - interval '10 minutes') >= 10 then
    raise exception 'Слишком много неверных кодов — подождите 10 минут или отсканируйте QR';
  end if;

  -- Открытые сегодня сессии пар группы студента (закончившиеся уже закрыты)
  for v_session in
    select s.* from public.attendance_sessions s
      join public.lessons l on l.institution_id = s.institution_id and l.id = s.lesson_id
     where s.closed_at is null
       and s.date = v_today
       and l.institution_id = v_student.institution_id
       and l.group_id = v_student.group_id
       and v_now < public.lesson_ends_at(l.institution_id, s.date, l.slot)
  loop
    v_any := true;
    if v_code in (public.attendance_code(v_session.secret, v_session.id, v_current),
                  public.attendance_code(v_session.secret, v_session.id, v_current - 1)) then
      v_found := v_session;
      exit;
    end if;
    -- Код этой сессии, но чуть старше (до минуты) — просто не успели ввести
    if exists (select 1 from generate_series(v_current - 12, v_current - 2) w
                where public.attendance_code(v_session.secret, v_session.id, w) = v_code) then
      v_stale := true;
    end if;
  end loop;

  if not v_any then
    raise exception 'Сейчас у вашей группы нет открытой отметки — если пара закончилась, обратитесь к преподавателю';
  end if;
  if v_found.id is null then
    if v_stale then
      raise exception 'Код устарел — введите новый с экрана преподавателя';
    end if;
    insert into public.attendance_code_attempts (institution_id, student_id, created_at)
    values (v_student.institution_id, v_student.id, v_now);
    return jsonb_build_object('error', 'Неверный код — проверьте цифры на экране преподавателя');
  end if;

  return public.attendance_mark_student(v_student, v_found, v_now);
end;
$$;

create or replace function public.mark_attendance_qr(p_token text, p_claim uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students;
  v_session public.attendance_sessions;
  v_claim public.attendance_claims;
  v_now timestamptz := public.attendance_now();
  v_scanned timestamptz := v_now;
  v_result jsonb;
begin
  perform public.close_expired_attendance_sessions();

  select * into v_student from public.students
   where profile_id = auth.uid() and institution_id = public.current_institution();
  if not found then
    raise exception 'Отметиться по QR может только студент';
  end if;

  -- Свежий токен главнее; пропуск — только если токен уже не годится
  -- (кроме «пара закончилась» — тогда не поможет и пропуск)
  begin
    v_session := public.attendance_session_by_token(p_token);
  exception
    when raise_exception then
      if p_claim is null or sqlerrm like 'Пара уже закончилась%' then
        raise;
      end if;
  end;

  if v_session.id is null then
    select * into v_claim from public.attendance_claims where id = p_claim for update;
    if not found or v_claim.created_at < v_now - public.attendance_claim_ttl()
       or v_claim.institution_id is distinct from v_student.institution_id
       or (v_claim.used_at is not null and v_claim.used_by is distinct from v_student.id) then
      raise exception 'QR устарел — отсканируйте ещё раз';
    end if;
    select * into v_session from public.attendance_sessions
     where institution_id = v_claim.institution_id and id = v_claim.session_id;
    if v_now >= public.lesson_ends_at(v_session.institution_id, v_session.date,
         (select slot from public.lessons
           where institution_id = v_session.institution_id and id = v_session.lesson_id)) then
      raise exception 'Пара уже закончилась — обратитесь к преподавателю';
    end if;
    if v_session.closed_at is not null
       or v_session.date <> (v_now at time zone 'Asia/Almaty')::date then
      raise exception 'Отметка на эту пару уже закрыта';
    end if;
    v_scanned := v_claim.created_at;
  end if;

  v_result := public.attendance_mark_student(v_student, v_session, v_scanned);

  if v_claim.id is not null then
    update public.attendance_claims set used_at = coalesce(used_at, v_now), used_by = v_student.id
     where id = p_claim;
  end if;
  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Тесты: тест — учреждения студента / преподавателя
-- -----------------------------------------------------------------------------
create or replace function public.start_test(p_test_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student text := public.current_student_id();
  v_test public.tests;
  v_started timestamptz;
begin
  if v_student is null then
    raise exception 'Сдавать тесты могут только студенты';
  end if;
  select * into v_test from public.tests where id = p_test_id;
  if not found
     or v_test.institution_id is distinct from public.current_institution()
     or v_test.group_id is distinct from public.current_student_group() then
    raise exception 'Тест не найден';
  end if;
  if v_test.status <> 'active' then
    raise exception 'Тест не активен';
  end if;
  if exists (select 1 from public.test_results
              where test_id = p_test_id and student_id = v_student) then
    raise exception 'Тест уже сдан';
  end if;

  insert into public.test_attempts (institution_id, test_id, student_id)
  values (v_test.institution_id, p_test_id, v_student)
  on conflict (test_id, student_id) do nothing;
  select started_at into v_started from public.test_attempts
   where test_id = p_test_id and student_id = v_student;

  return jsonb_build_object(
    'started_at', v_started,
    'remaining_sec', greatest(0, floor(extract(epoch from
      v_started + make_interval(mins => v_test.time_limit_min) - now())))::int
  );
end;
$$;

create or replace function public.submit_test(p_test_id uuid, p_answers jsonb, p_timed_out boolean default false)
returns public.test_results
language plpgsql security definer set search_path = ''
as $$
declare
  v_student text := public.current_student_id();
  v_test public.tests;
  v_started timestamptz;
  v_late boolean;
  v_total smallint;
  v_correct smallint;
  v_result public.test_results;
begin
  if v_student is null then
    raise exception 'Сдавать тесты могут только студенты';
  end if;

  select * into v_test from public.tests where id = p_test_id;
  if not found
     or v_test.institution_id is distinct from public.current_institution()
     or v_test.group_id is distinct from public.current_student_group() then
    raise exception 'Тест не найден';
  end if;
  if v_test.status <> 'active' then
    raise exception 'Тест не активен';
  end if;

  select started_at into v_started from public.test_attempts
   where test_id = p_test_id and student_id = v_student;
  if not found then
    raise exception 'Тест не начат — обновите страницу и начните тест';
  end if;
  v_late := now() > v_started + make_interval(mins => v_test.time_limit_min)
                    + public.test_time_grace();

  select count(*),
         count(*) filter (
           where (
             select coalesce(array_agg(value::smallint order by value::smallint), '{}')
             from jsonb_array_elements_text(p_answers -> q.id::text)
           ) = (select array_agg(o order by o) from unnest(k.correct_options) o)
         )
    into v_total, v_correct
  from public.test_questions q
  join public.test_question_keys k on k.question_id = q.id
  where q.test_id = p_test_id;

  if v_late then
    v_correct := 0;
  end if;

  insert into public.test_results
    (institution_id, test_id, student_id, answers, correct_count, total, score, timed_out)
  values (
    v_test.institution_id, p_test_id, v_student, p_answers, v_correct, v_total,
    case when v_total = 0 then 0 else round(v_correct * 100.0 / v_total) end,
    p_timed_out or v_late
  )
  returning * into v_result;

  return v_result;
end;
$$;

create or replace function public.test_attempt(p_test_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_student text := public.current_student_id();
  v_test public.tests;
  v_started timestamptz;
begin
  if v_student is null then
    return null;
  end if;
  select * into v_test from public.tests where id = p_test_id;
  if not found
     or v_test.institution_id is distinct from public.current_institution()
     or v_test.group_id is distinct from public.current_student_group()
     or v_test.status <> 'active' then
    return null;
  end if;
  if exists (select 1 from public.test_results
              where test_id = p_test_id and student_id = v_student) then
    return null;
  end if;

  select started_at into v_started from public.test_attempts
   where test_id = p_test_id and student_id = v_student;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'started_at', v_started,
    'remaining_sec', greatest(0, floor(extract(epoch from
      v_started + make_interval(mins => v_test.time_limit_min) - now())))::int
  );
end;
$$;

create or replace function public.test_review(p_test_id uuid)
returns table (
  question_id uuid,
  question_position smallint,
  question_text text,
  question_options jsonb,
  answer smallint[],
  correct_options smallint[]
)
language plpgsql stable security definer set search_path = ''
as $$
#variable_conflict use_column
declare
  v_test public.tests;
  v_answers jsonb;
  v_keys boolean;
begin
  select * into v_test from public.tests where id = p_test_id;
  if not found or v_test.institution_id is distinct from public.current_institution() then
    return;
  end if;

  if v_test.teacher_id = public.current_teacher_id() or public.is_admin() then
    v_keys := true;
    v_answers := null;
  else
    select r.answers into v_answers from public.test_results r
     where r.test_id = p_test_id and r.student_id = public.current_student_id();
    if not found then
      return;
    end if;
    v_keys := v_test.status = 'finished';
  end if;

  return query
  select q.id,
         q.position,
         q.text,
         q.options,
         case when v_answers is null then null else (
           select coalesce(array_agg(a.value::smallint order by a.value::smallint), '{}')
           from jsonb_array_elements_text(
             case when jsonb_typeof(v_answers -> q.id::text) = 'array'
                  then v_answers -> q.id::text else '[]'::jsonb end
           ) a
         ) end,
         case when v_keys then k.correct_options end
  from public.test_questions q
  left join public.test_question_keys k on k.question_id = q.id
  where q.test_id = p_test_id
  order by q.position;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Уведомления: получатели — только учреждения строки
-- -----------------------------------------------------------------------------
create or replace function public.notifications_fanout()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.inbox (profile_id, kind, title, body, target, ref, notification_id)
  select p.profile_id, 'announcement', left(new.title, 160), left(new.message, 600),
         'announcement', jsonb_build_object('level', new.type), new.id
    from (
      select s.profile_id from public.students s
       where s.institution_id = new.institution_id
         and s.status = 'active' and s.archived_at is null
         and (new.audience::text in ('all_students', 'everyone')
              or (new.audience::text = 'group' and s.group_id = new.group_id))
      union
      select t.profile_id from public.teachers t
       where t.institution_id = new.institution_id
         and t.status = 'active' and t.archived_at is null
         and new.audience::text in ('teachers', 'everyone')
    ) p
    join public.profiles pr
      on pr.id = p.profile_id and pr.role <> 'developer'
     and pr.institution_id = new.institution_id
   where p.profile_id is distinct from new.author_id;
  return null;
end;
$$;

create or replace function public.announcement_stats()
returns table (notification_id uuid, recipients int, read_count int)
language sql stable security definer set search_path = ''
as $$
  select i.notification_id, count(*)::int, count(i.read_at)::int
    from public.inbox i
    join public.notifications n on n.id = i.notification_id
   where n.institution_id = public.current_institution()
     and (public.is_admin() or n.author_id = auth.uid())
   group by i.notification_id
$$;

create or replace function public.assignments_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
begin
  if tg_op = 'DELETE' then
    delete from public.inbox where ref ->> 'assignment_id' = old.id::text;
    return null;
  end if;
  v_subject := public.subject_name(new.institution_id, new.subject_id);
  for v_profile in
    select profile_id from public.students
     where institution_id = new.institution_id
       and group_id = new.group_id and status = 'active' and archived_at is null
       and profile_id is not null
  loop
    perform public.notify(
      v_profile, 'assignment_new',
      'Новое задание: ' || v_subject,
      new.title || ' · сдать до ' || public.notify_when(new.deadline),
      'assignments',
      jsonb_build_object('assignment_id', new.id, 'subject_id', new.subject_id),
      'assignment:' || new.id, 'once'
    );
  end loop;
  return null;
end;
$$;

create or replace function public.attendance_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_lesson public.lessons;
  v_subject text;
  v_when text;
  v_ref jsonb;
  v_score_key text := format('score:%s:%s', new.lesson_id, new.date);
  v_absent_key text := format('absent:%s:%s', new.lesson_id, new.date);
begin
  if new.date < (now() at time zone 'Asia/Almaty')::date - 14 then
    return null;
  end if;
  v_profile := public.student_profile(new.institution_id, new.student_id);
  if v_profile is null then
    return null;
  end if;
  select * into v_lesson from public.lessons
   where institution_id = new.institution_id and id = new.lesson_id;
  v_subject := public.subject_name(new.institution_id, v_lesson.subject_id);
  v_when := to_char(new.date, 'DD.MM') || ', ' || (v_lesson.slot + 1) || '-я пара';
  v_ref := jsonb_build_object('subject_id', v_lesson.subject_id,
                              'lesson_id', new.lesson_id, 'date', new.date);

  -- Балл за занятие
  if new.score is distinct from (case when tg_op = 'UPDATE' then old.score end) then
    if new.score is null then
      perform public.unnotify(v_profile, v_score_key);
    else
      perform public.notify(
        v_profile, 'lesson_score',
        'Оценка за занятие: ' || v_subject,
        new.score || ' баллов · ' || v_when,
        'grades', v_ref, v_score_key, 'merge'
      );
    end if;
  end if;

  -- Отсутствие
  if new.status = 'absent'
     and (tg_op = 'INSERT' or old.status is distinct from 'absent') then
    perform public.notify(
      v_profile, 'absent',
      'Отмечено отсутствие',
      v_subject || ' · ' || v_when,
      'attendance', v_ref, v_absent_key, 'merge'
    );
  elsif tg_op = 'UPDATE' and old.status = 'absent' and new.status <> 'absent' then
    -- Исправили на «был» / «уваж.» — уведомление об отсутствии больше неправда
    perform public.unnotify(v_profile, v_absent_key, false);
  end if;
  return null;
end;
$$;

create or replace function public.grades_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
  v_point text;
  v_label text;
  v_new smallint;
  v_old smallint;
  v_key text;
begin
  if current_setting('blk.recalc', true) = 'on' then
    return null;
  end if;
  v_profile := public.student_profile(new.institution_id, new.student_id);
  if v_profile is null then
    return null;
  end if;
  v_subject := public.subject_name(new.institution_id, new.subject_id);

  foreach v_point in array array['rk1', 'rk2', 'exam'] loop
    v_new := (to_jsonb(new) ->> v_point)::smallint;
    v_old := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> v_point)::smallint end;
    continue when v_new is not distinct from v_old;
    v_key := format('grade:%s:%s:%s', new.subject_id, new.semester, v_point);
    if v_new is null then
      perform public.unnotify(v_profile, v_key);
      continue;
    end if;
    v_label := case v_point when 'rk1' then 'РК1' when 'rk2' then 'РК2' else 'Экзамен' end;
    perform public.notify(
      v_profile, 'grade',
      'Новая оценка: ' || v_subject,
      v_label || ' — ' || v_new
        || coalesce(' · итог ' || new.final, ''),
      'grades',
      jsonb_build_object('subject_id', new.subject_id),
      v_key, 'merge'
    );
  end loop;
  return null;
end;
$$;

create or replace function public.submissions_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.assignments;
  v_subject text;
  v_profile uuid;
  v_waiting int;
  v_name text;
begin
  select * into v_assignment from public.assignments
   where institution_id = new.institution_id and id = new.assignment_id;
  v_subject := public.subject_name(new.institution_id, v_assignment.subject_id);

  -- Проверка (submissions_guard ставит reviewed_at при каждой записи преподавателя)
  if tg_op = 'UPDATE' and new.reviewed_at is not null
     and new.reviewed_at is distinct from old.reviewed_at
     and new.status in ('graded', 'returned') then
    v_profile := public.student_profile(new.institution_id, new.student_id);
    perform public.notify(
      v_profile, 'submission_reviewed',
      case new.status when 'graded' then 'Работа проверена: ' else 'Работа на доработке: ' end
        || v_subject,
      v_assignment.title || ' · ' ||
        case new.status
          when 'graded' then new.grade || ' из ' || v_assignment.max_score
          else left(coalesce(new.feedback, ''), 200)
        end,
      'assignments',
      jsonb_build_object('assignment_id', new.assignment_id, 'subject_id', v_assignment.subject_id),
      'review:' || new.id, 'merge'
    );
  end if;

  -- Новая сдача или пересдача
  if new.status = 'submitted'
     and (tg_op = 'INSERT' or new.submitted_at is distinct from old.submitted_at) then
    v_profile := public.teacher_profile(new.institution_id, v_assignment.teacher_id);
    select count(*) into v_waiting from public.submissions
     where assignment_id = new.assignment_id and status = 'submitted';
    select full_name into v_name from public.students
     where institution_id = new.institution_id and id = new.student_id;
    perform public.notify(
      v_profile, 'submission_new',
      'Новые работы: ' || v_assignment.title,
      case when v_waiting > 1
        then 'Ждут проверки: ' || v_waiting || ' · последняя — ' || coalesce(v_name, new.student_id)
        else coalesce(v_name, new.student_id) || ' · ' || v_assignment.group_id
      end,
      'review',
      jsonb_build_object('assignment_id', new.assignment_id, 'subject_id', v_assignment.subject_id),
      'submissions:' || new.assignment_id, 'merge'
    );
  end if;
  return null;
end;
$$;

create or replace function public.tests_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
begin
  if tg_op = 'DELETE' then
    delete from public.inbox where ref ->> 'test_id' = old.id::text;
    return null;
  end if;
  v_subject := public.subject_name(new.institution_id, new.subject_id);

  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    for v_profile in
      select profile_id from public.students
       where institution_id = new.institution_id
         and group_id = new.group_id and status = 'active' and archived_at is null
         and profile_id is not null
    loop
      perform public.notify(
        v_profile, 'test_published',
        'Новый тест: ' || v_subject,
        new.title || ' · ' || new.time_limit_min || ' мин',
        'test',
        jsonb_build_object('test_id', new.id, 'subject_id', new.subject_id),
        'test:' || new.id, 'once'
      );
    end loop;
  end if;

  if tg_op = 'UPDATE' and new.status = 'finished' and old.status <> 'finished' then
    for v_profile in
      select public.student_profile(new.institution_id, r.student_id) from public.test_results r
       where r.test_id = new.id
    loop
      perform public.notify(
        v_profile, 'test_review',
        'Разбор теста открыт',
        new.title || ' · ' || v_subject,
        'test-review',
        jsonb_build_object('test_id', new.id, 'subject_id', new.subject_id),
        'test-review:' || new.id, 'once'
      );
    end loop;
  end if;
  return null;
end;
$$;

create or replace function public.notify_deadlines()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_n int := 0;
begin
  for v_row in
    select a.id, a.institution_id, a.title, a.deadline, a.subject_id, s.profile_id
      from public.assignments a
      join public.students s
        on s.institution_id = a.institution_id and s.group_id = a.group_id
       and s.status = 'active' and s.archived_at is null
       and s.profile_id is not null
     where a.deadline > now() and a.deadline <= now() + interval '24 hours'
       and not exists (
         select 1 from public.submissions sub
          where sub.assignment_id = a.id and sub.student_id = s.id
            and sub.status <> 'returned'
       )
       and not exists (
         select 1 from public.inbox i
          where i.profile_id = s.profile_id and i.key = 'deadline:' || a.id
       )
  loop
    perform public.notify(
      v_row.profile_id, 'deadline',
      'Сдать до ' || public.notify_when(v_row.deadline) || ': '
        || public.subject_name(v_row.institution_id, v_row.subject_id),
      v_row.title || ' — работа ещё не сдана',
      'assignments',
      jsonb_build_object('assignment_id', v_row.id, 'subject_id', v_row.subject_id),
      'deadline:' || v_row.id, 'once'
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Аккаунты: привязка — только в учреждении профиля
-- -----------------------------------------------------------------------------
create or replace function public.link_person(p_user_id uuid, p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_role public.user_role;
  v_inst uuid;
  v_teacher public.teachers;
  v_student public.students;
begin
  if p_email is null then
    return;
  end if;
  select role, institution_id into v_role, v_inst from public.profiles where id = p_user_id;
  -- Разработчик платформы — вне учреждения
  if v_role = 'developer' then
    return;
  end if;
  -- Аккаунт без учреждения (создан не приглашением): привязываем, только
  -- если email однозначно указывает на одно учреждение
  if v_inst is null then
    select min(x.institution_id::text)::uuid into v_inst
      from (select institution_id from public.teachers
             where lower(email) = lower(p_email) and profile_id is null
            union
            select institution_id from public.students
             where lower(email) = lower(p_email) and profile_id is null) x
    having count(*) = 1;
    if v_inst is null then
      return;
    end if;
  end if;

  select * into v_teacher from public.teachers
  where institution_id = v_inst and lower(email) = lower(p_email) and profile_id is null
  limit 1;
  if v_teacher.id is null then
    select * into v_student from public.students
    where institution_id = v_inst and lower(email) = lower(p_email) and profile_id is null
    limit 1;
  end if;
  if v_teacher.id is null and v_student.id is null then
    return;
  end if;

  if v_teacher.id is not null then
    update public.teachers set profile_id = p_user_id
     where institution_id = v_inst and id = v_teacher.id;
  else
    update public.students set profile_id = p_user_id
     where institution_id = v_inst and id = v_student.id;
  end if;

  -- Админа не понижаем
  update public.profiles
     set institution_id = v_inst,
         role = case
                  when role = 'admin' then role
                  when v_teacher.id is not null then 'teacher'::public.user_role
                  else 'student'::public.user_role
                end,
         full_name = case
                       when full_name = '' then coalesce(v_teacher.full_name, v_student.full_name)
                       else full_name
                     end
   where id = p_user_id;
end;
$$;

revoke execute on function public.link_person(uuid, text) from public, anon, authenticated;

-- Временный пароль сменён — флаг снимает сам пользователь
create function public.password_changed()
returns void
language sql security definer set search_path = ''
as $$
  update public.profiles set must_change_password = false
   where id = auth.uid() and must_change_password
$$;

-- -----------------------------------------------------------------------------
-- 10. Обращения: с учреждением автора (для фильтра панели)
-- -----------------------------------------------------------------------------
create or replace function public.create_support_ticket(
  p_message text, p_page text default '', p_user_agent text default '', p_app_version text default ''
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_inst uuid;
  v_message text := btrim(coalesce(p_message, ''));
  v_id uuid;
begin
  select role::text, institution_id into v_role, v_inst from public.profiles where id = v_uid;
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

  insert into public.support_tickets
    (profile_id, institution_id, role, message, page, user_agent, app_version)
  values (
    v_uid, v_inst, v_role, v_message,
    -- Без параметров адреса: в них бывают токены (QR, приглашения)
    left(split_part(split_part(coalesce(p_page, ''), '?', 1), '#', 1), 300),
    left(coalesce(p_user_agent, ''), 400),
    left(coalesce(p_app_version, ''), 40)
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 11. Приостановка учреждения и статус приложения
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
  if auth.uid() is not null and public.institution_suspended() then
    raise sqlstate 'PT403' using
      message = 'Доступ приостановлен',
      detail = 'suspended';
  end if;
end;
$$;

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
      (select must_change_password from public.profiles where id = auth.uid()), false)
  )
  from public.app_settings s
$$;

-- -----------------------------------------------------------------------------
-- 12. Storage: файл — учреждения по пути
-- -----------------------------------------------------------------------------
create function public.file_institution(p_bucket text, p_name text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_folders text[] := string_to_array(p_name, '/');
  v_first text := case when array_length(v_folders, 1) > 1 then v_folders[1] end;
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_legacy uuid := (select id from public.institutions where legacy_paths
                     order by created_at limit 1);
begin
  if p_bucket = 'submissions' then
    -- {assignment_id}/{student_id}/<файл>
    if v_first ~ v_uuid then
      return (select institution_id from public.assignments where id = v_first::uuid);
    end if;
    return null;
  elsif p_bucket = 'avatars' then
    -- {profile_id}/<файл>
    if v_first ~ v_uuid then
      return (select institution_id from public.profiles where id = v_first::uuid);
    end if;
    return null;
  elsif p_bucket in ('materials', 'branding') then
    -- {institution_id}/… ; до мультиарендности — без папки учреждения
    if v_first ~ v_uuid and exists (select 1 from public.institutions where id = v_first::uuid) then
      return v_first::uuid;
    end if;
    return v_legacy;
  end if;
  return null;
end;
$$;

revoke execute on function public.file_institution(text, text) from public, anon;
grant execute on function public.file_institution(text, text) to authenticated;

create policy "institution: own files" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id not in ('materials', 'submissions', 'avatars', 'branding')
         or public.file_institution(bucket_id, name) = (select public.current_institution()))
  with check (bucket_id not in ('materials', 'submissions', 'avatars', 'branding')
              or public.file_institution(bucket_id, name) = (select public.current_institution()));

-- Материалы: папка преподавателя — {institution_id}/{teacher_id}/ (или прежняя {teacher_id}/)
drop policy "materials: read" on storage.objects;
drop policy "materials: teacher deletes own" on storage.objects;
drop policy "materials: teacher uploads to own folder" on storage.objects;

create policy "materials: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'materials' and (
      (storage.foldername(name))[1] = (select public.current_teacher_id())
      or (storage.foldername(name))[2] = (select public.current_teacher_id())
      or exists (select 1 from public.materials m where m.storage_path = objects.name)
    )
  );
create policy "materials: teacher deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'materials' and (
      (storage.foldername(name))[1] = (select public.current_teacher_id())
      or (storage.foldername(name))[2] = (select public.current_teacher_id())
    )
  );
create policy "materials: teacher uploads to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = (select public.current_institution())::text
    and (storage.foldername(name))[2] = (select public.current_teacher_id())
  );

-- Логотип: branding/{institution_id}/…
drop policy "branding: admin uploads" on storage.objects;
create policy "branding: admin uploads" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'branding' and (select public.is_admin())
    and (storage.foldername(name))[1] = (select public.current_institution())::text
  );

-- -----------------------------------------------------------------------------
-- 13. Панель разработчика: p_institution (null — все учреждения)
-- -----------------------------------------------------------------------------
drop function public.dev_health();
drop function public.dev_usage();
drop function public.dev_ai_usage();
drop function public.dev_tickets(text, int);

create function public.dev_health(p_institution uuid default null)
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
           'waiting', count(*) filter (where i.push_pending and i.push_claimed_at is null),
           'sending', count(*) filter (where i.push_pending
                                         and i.push_claimed_at >= now() - public.push_lease()),
           -- Брали, но не отправили (временный сбой) — ждут повтора
           'retry', count(*) filter (where i.push_pending
                                       and i.push_claimed_at < now() - public.push_lease()),
           'sent_24h', count(*) filter (where i.push_sent_at > now() - interval '24 hours'),
           'oldest_waiting', min(i.created_at) filter (where i.push_pending),
           'subscriptions', (select count(*) from public.push_subscriptions s
                               join public.profiles p on p.id = s.profile_id
                              where p_institution is null or p.institution_id = p_institution),
           'subscribed_users', (select count(distinct s.profile_id) from public.push_subscriptions s
                                  join public.profiles p on p.id = s.profile_id
                                 where p_institution is null or p.institution_id = p_institution)
         )
    into v_push
    from public.inbox i
    join public.profiles p on p.id = i.profile_id
   where p_institution is null or p.institution_id = p_institution;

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

create function public.dev_usage(p_institution uuid default null)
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
            from public.profiles
           where role <> 'developer'
             and (p_institution is null or institution_id = p_institution)
           group by 1) t;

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
      join public.profiles p on p.id = s.id and p.role <> 'developer'
     where p_institution is null or p.institution_id = p_institution;
  else
    select count(*) filter (where u.last_sign_in_at > now() - interval '24 hours'),
           count(*) filter (where u.last_sign_in_at > now() - interval '7 days')
      into v_active_24h, v_active_7d
      from auth.users u
      join public.profiles p on p.id = u.id and p.role <> 'developer'
     where p_institution is null or p.institution_id = p_institution;
  end if;

  with days as (
    select generate_series(v_today - 13, v_today, interval '1 day')::date as d
  ),
  g as (select (updated_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.grades
         where updated_at >= v_from and (p_institution is null or institution_id = p_institution)
         group by 1),
  a as (select (marked_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.attendance
         where marked_at >= v_from and (p_institution is null or institution_id = p_institution)
         group by 1),
  s as (select (submitted_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.submissions
         where submitted_at >= v_from and (p_institution is null or institution_id = p_institution)
         group by 1),
  t as (select (submitted_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.test_results
         where submitted_at >= v_from and (p_institution is null or institution_id = p_institution)
         group by 1),
  i as (select (i.created_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.inbox i join public.profiles p on p.id = i.profile_id
         where i.created_at >= v_from and (p_institution is null or p.institution_id = p_institution)
         group by 1),
  p as (select (i.push_sent_at at time zone 'Asia/Almaty')::date as d, count(*) as n
          from public.inbox i join public.profiles p on p.id = i.profile_id
         where i.push_sent_at >= v_from and (p_institution is null or p.institution_id = p_institution)
         group by 1)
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

create function public.dev_ai_usage(p_institution uuid default null)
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

  with usage as (
    select * from public.ai_usage
     where p_institution is null or institution_id = p_institution
  ),
  days as (
    select generate_series(v_today - 13, v_today, interval '1 day')::date as d
  ),
  u as (
    select (created_at at time zone 'Asia/Almaty')::date as d,
           count(*) as requests,
           count(*) filter (where status <> 'ok') as errors,
           count(*) filter (where status = 'overloaded') as overloaded,
           count(*) filter (where fallback_used) as fallback,
           round(avg(latency_ms)) as latency
      from usage where created_at >= v_from group by 1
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
    from public.ai_usage
   where created_at > now() - interval '24 hours'
     and (p_institution is null or institution_id = p_institution);

  select coalesce(jsonb_agg(jsonb_build_object(
           'feature', feature, 'requests', n, 'errors', e, 'latency_ms', l
         ) order by feature), '[]')
    into v_features
    from (select feature, count(*) as n, count(*) filter (where status <> 'ok') as e,
                 round(avg(latency_ms)) as l
            from public.ai_usage
           where created_at > now() - interval '24 hours'
             and (p_institution is null or institution_id = p_institution)
           group by feature) t;

  select coalesce(jsonb_agg(jsonb_build_object('model', model, 'requests', n) order by n desc), '[]')
    into v_models
    from (select coalesce(model, '—') as model, count(*) as n
            from public.ai_usage
           where created_at > now() - interval '24 hours'
             and (p_institution is null or institution_id = p_institution)
           group by 1) t;

  return jsonb_build_object(
    'last24', v_last24,
    'features', v_features,
    'models', v_models,
    'days', v_days
  );
end;
$$;

create function public.dev_tickets(
  p_status text default null, p_limit int default 200, p_institution uuid default null
)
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
             'institution_id', t.institution_id,
             'institution', i.name,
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
         where (p_status is null or status = p_status)
           and (p_institution is null or institution_id = p_institution)
         order by created_at desc
         limit least(greatest(coalesce(p_limit, 200), 1), 500)
      ) t
      left join public.institutions i on i.id = t.institution_id
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 14. Права на функции
-- -----------------------------------------------------------------------------
do $$
declare
  f text;
begin
  -- Только для триггеров и других функций
  foreach f in array array[
    'public.student_profile(uuid, text)',
    'public.teacher_profile(uuid, text)',
    'public.subject_name(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  -- Вошедшим (политики, RPC)
  foreach f in array array[
    'public.institution_suspended()',
    'public.password_changed()',
    'public.slot_start(uuid, smallint)',
    'public.slot_end(uuid, smallint)',
    'public.lesson_starts_at(uuid, date, smallint)',
    'public.lesson_ends_at(uuid, date, smallint)',
    'public.lesson_conflicts(uuid, smallint, smallint, text, text, text, uuid)',
    'public.dev_health(uuid)',
    'public.dev_usage(uuid)',
    'public.dev_ai_usage(uuid)',
    'public.dev_tickets(text, int, uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
