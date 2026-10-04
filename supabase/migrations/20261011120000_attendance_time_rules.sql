-- =============================================================================
-- QR-посещаемость: правила по времени (пояс Asia/Almaty).
--
-- 1. Открыть сессию можно только во время пары: за 10 минут до начала и до
--    конца по расписанию (slot_start / slot_end = SLOTS в lib/data/calendar.ts).
-- 2. Сессия закрывается сама в момент окончания пары: не отметившиеся — absent,
--    как при «Завершить». Закрывает close_expired_attendance_sessions():
--    pg_cron раз в минуту (если расширение есть) и в начале каждой RPC отметки —
--    так правило работает и без cron.
-- 3. После окончания пары отметиться по QR нельзя (и по пропуску тоже):
--    «Пара уже закончилась — обратитесь к преподавателю». Ручная правка
--    журнала (saveAttendance) не меняется.
-- 4. Токен меняется каждые 5 секунд (было 15); принимаются текущее и
--    предыдущее окно.
--
-- Текущее время для этих правил — attendance_now() (сценарии проверки
-- подменяют её, чтобы не зависеть от часов).
-- Тексты ошибок — QR_ERRORS / QR_OPEN_ERRORS в lib/data/attendance.ts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Время
-- -----------------------------------------------------------------------------
create function public.attendance_now()
returns timestamptz
language sql stable set search_path = ''
as $$ select now() $$;

-- Конец пары по индексу слота — как SLOTS в lib/data/calendar.ts
create function public.slot_end(p_slot smallint)
returns time
language sql immutable set search_path = ''
as $$
  select (array['09:50', '11:20', '12:50', '14:50', '16:20', '17:50']::time[])[p_slot + 1]
$$;

-- Начало и конец пары в конкретный день (по Алматы) → момент времени
create function public.lesson_starts_at(p_date date, p_slot smallint)
returns timestamptz
language sql immutable set search_path = ''
as $$ select (p_date + public.slot_start(p_slot)) at time zone 'Asia/Almaty' $$;

create function public.lesson_ends_at(p_date date, p_slot smallint)
returns timestamptz
language sql immutable set search_path = ''
as $$ select (p_date + public.slot_end(p_slot)) at time zone 'Asia/Almaty' $$;

/** За сколько до начала пары можно открыть отметку. */
create function public.attendance_open_before()
returns interval
language sql immutable set search_path = ''
as $$ select interval '10 minutes' $$;

-- Окно токена — 5 секунд
create or replace function public.attendance_window()
returns bigint
language sql stable set search_path = ''
as $$ select floor(extract(epoch from public.attendance_now()) / 5)::bigint $$;

-- -----------------------------------------------------------------------------
-- Как закрыли сессию: вручную или автоматически по окончании пары
-- -----------------------------------------------------------------------------
alter table public.attendance_sessions
  add column auto_closed boolean not null default false;
grant select (auto_closed) on public.attendance_sessions to authenticated;

-- Журнал действий: с явным автором (у автозакрытия автора нет)
create function public.audit_attendance_session(
  p_action text,
  p_session public.attendance_sessions,
  p_extra jsonb,
  p_actor uuid
)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data)
  select p_actor, p_action, 'attendance_sessions', p_session.id::text,
         (to_jsonb(p_session) - 'secret')
           || jsonb_build_object('group_id', l.group_id, 'subject_id', l.subject_id, 'slot', l.slot)
           || p_extra
    from public.lessons l
   where l.id = p_session.lesson_id
$$;

revoke execute on function public.audit_attendance_session(text, public.attendance_sessions, jsonb, uuid)
  from public, anon, authenticated;

-- Итог по паре за день сессии
create function public.attendance_session_counts(p_session public.attendance_sessions)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
           'present', count(*) filter (where status = 'present'),
           'late', count(*) filter (where status = 'late'),
           'absent', count(*) filter (where status = 'absent'),
           'excused', count(*) filter (where status = 'excused'))
    from public.attendance
   where lesson_id = p_session.lesson_id and date = p_session.date
$$;

revoke execute on function public.attendance_session_counts(public.attendance_sessions)
  from public, anon, authenticated;

-- Закрыть открытую сессию: не отметившиеся (активные студенты группы) — absent
-- с method = 'qr' (итог сессии, а не ручная правка). p_auto — по окончании
-- пары: closed_at = конец пары, автора нет.
create function public.finish_attendance_session(
  p_session public.attendance_sessions,
  p_auto boolean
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
  select * into v_lesson from public.lessons where id = p_session.lesson_id;

  update public.attendance_sessions
     set closed_at = case
           when p_auto then greatest(started_at,
             least(public.attendance_now(), public.lesson_ends_at(date, v_lesson.slot)))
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
    (lesson_id, date, student_id, status, method, session_id, marked_by)
  select v_lesson.id, v_session.date, s.id,
         'absent'::public.attendance_status, 'qr'::public.attendance_method,
         v_session.id, v_actor
    from public.students s
   where s.group_id = v_lesson.group_id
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

revoke execute on function public.finish_attendance_session(public.attendance_sessions, boolean)
  from public, anon, authenticated;

-- Закрыть все сессии, чья пара уже закончилась. Возвращает, сколько закрыто.
-- Безопасно вызывать кому угодно и сколько угодно раз.
create function public.close_expired_attendance_sessions()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
  v_count int := 0;
begin
  for v_session in
    select s.* from public.attendance_sessions s
      join public.lessons l on l.id = s.lesson_id
     where s.closed_at is null
       and public.attendance_now() >= public.lesson_ends_at(s.date, l.slot)
     for update of s skip locked
  loop
    perform public.finish_attendance_session(v_session, true);
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke execute on function public.close_expired_attendance_sessions() from public, anon;
grant execute on function public.close_expired_attendance_sessions() to authenticated;

-- Сессия преподавателя: своя и открытая (закончившиеся пары сначала закрываются)
create or replace function public.own_open_session(p_session_id uuid)
returns public.attendance_sessions
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
begin
  perform public.close_expired_attendance_sessions();
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found or v_session.teacher_id is distinct from public.current_teacher_id() then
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

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------

-- Преподаватель: открыть (или продолжить открытую) отметку — только во время пары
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

  select * into v_lesson from public.lessons where id = p_lesson_id;
  if not found then
    raise exception 'Пара не найдена';
  end if;
  if v_teacher is null or v_lesson.teacher_id <> v_teacher then
    raise exception 'Отмечать посещаемость может только преподаватель этой пары';
  end if;
  if v_lesson.day <> extract(isodow from v_today)::int - 1 then
    raise exception 'Эта пара не сегодня — отметка по QR доступна только в день занятия';
  end if;
  if v_now < public.lesson_starts_at(v_today, v_lesson.slot) - public.attendance_open_before() then
    raise exception 'Пара ещё не началась — отметку по QR можно открыть за 10 минут до начала';
  end if;
  if v_now >= public.lesson_ends_at(v_today, v_lesson.slot) then
    raise exception 'Пара уже закончилась — отметка по QR недоступна';
  end if;

  select * into v_session from public.attendance_sessions
   where lesson_id = p_lesson_id and date = v_today and closed_at is null;
  if not found then
    insert into public.attendance_sessions (lesson_id, teacher_id, date, started_at, opened_by)
    values (p_lesson_id, v_teacher, v_today, v_now, auth.uid())
    returning * into v_session;
    perform public.audit_attendance_session('INSERT', v_session, '{}'::jsonb, auth.uid());
  end if;

  return jsonb_build_object(
    'id', v_session.id,
    'lesson_id', v_session.lesson_id,
    'date', v_session.date,
    'started_at', v_session.started_at,
    'ends_at', public.lesson_ends_at(v_session.date, v_lesson.slot)
  );
end;
$$;

-- Преподаватель: текущий токен для QR (вызывается каждые 5 секунд)
create or replace function public.attendance_token(p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions := public.own_open_session(p_session_id);
  v_window bigint := public.attendance_window();
begin
  if v_session.date <> (public.attendance_now() at time zone 'Asia/Almaty')::date then
    raise exception 'Сессия отметки устарела — завершите её и начните заново';
  end if;
  return jsonb_build_object(
    'token', v_session.id::text || '.' || v_window::text || '.'
             || public.attendance_sign(v_session.secret, v_session.id, v_window),
    'expires_at', to_timestamp((v_window + 1) * 5)
  );
end;
$$;

-- Преподаватель: «Завершить». Если пара уже закончилась и сессию закрыло
-- автоматически — не ошибка: возвращается итог (auto_closed = true).
create or replace function public.close_attendance_session(p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
begin
  perform public.close_expired_attendance_sessions();
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found or v_session.teacher_id is distinct from public.current_teacher_id() then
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

-- Проверка токена: формат, подпись, пара не закончилась, сессия открыта, окно свежее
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
  if v_now >= public.lesson_ends_at(v_session.date,
       (select slot from public.lessons where id = v_session.lesson_id)) then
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

-- До входа: свежий токен → одноразовый пропуск (uuid). Вызывает proxy.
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
  insert into public.attendance_claims (session_id, created_at)
  values (v_session.id, public.attendance_now())
  returning id into v_id;
  return v_id;
end;
$$;

-- Отметка студента: по свежему токену или по пропуску (после входа).
-- После окончания пары — нельзя ни так, ни так.
create or replace function public.mark_attendance_qr(p_token text, p_claim uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students;
  v_session public.attendance_sessions;
  v_claim public.attendance_claims;
  v_lesson public.lessons;
  v_now timestamptz := public.attendance_now();
  v_scanned timestamptz := v_now;
  v_status public.attendance_status;
  v_row public.attendance;
  v_already boolean := false;
begin
  perform public.close_expired_attendance_sessions();

  select * into v_student from public.students where profile_id = auth.uid();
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
       or (v_claim.used_at is not null and v_claim.used_by is distinct from v_student.id) then
      raise exception 'QR устарел — отсканируйте ещё раз';
    end if;
    select * into v_session from public.attendance_sessions where id = v_claim.session_id;
    if v_now >= public.lesson_ends_at(v_session.date,
         (select slot from public.lessons where id = v_session.lesson_id)) then
      raise exception 'Пара уже закончилась — обратитесь к преподавателю';
    end if;
    if v_session.closed_at is not null
       or v_session.date <> (v_now at time zone 'Asia/Almaty')::date then
      raise exception 'Отметка на эту пару уже закрыта';
    end if;
    v_scanned := v_claim.created_at;
  end if;

  select * into v_lesson from public.lessons where id = v_session.lesson_id;
  if v_student.group_id <> v_lesson.group_id then
    raise exception 'Это не ваша группа';
  end if;
  if v_student.archived_at is not null or v_student.status <> 'active' then
    raise exception 'Ваша запись студента неактивна — обратитесь в деканат';
  end if;

  v_status := case
    when (v_scanned at time zone 'Asia/Almaty')::time
         > public.slot_start(v_lesson.slot) + interval '15 minutes'
      then 'late' else 'present' end;

  insert into public.attendance
    (lesson_id, date, student_id, status, method, session_id, marked_by, marked_at)
  values
    (v_lesson.id, v_session.date, v_student.id, v_status, 'qr', v_session.id, auth.uid(), v_scanned)
  on conflict (lesson_id, date, student_id) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.attendance
     where lesson_id = v_lesson.id and date = v_session.date and student_id = v_student.id;
    -- Уже отмечен присутствующим — показываем ту же отметку, а не ошибку.
    -- «Отсутствовал»/«уваж.» поставил преподаватель — решает он.
    if v_row.status not in ('present', 'late') then
      raise exception 'Преподаватель уже поставил отметку на этой паре — обратитесь к нему';
    end if;
    v_already := true;
  end if;

  if v_claim.id is not null then
    update public.attendance_claims set used_at = coalesce(used_at, v_now), used_by = v_student.id
     where id = p_claim;
  end if;

  return jsonb_build_object(
    'subject', (select name from public.subjects where id = v_lesson.subject_id),
    'group', v_lesson.group_id,
    'slot', v_lesson.slot,
    'start', to_char(public.slot_start(v_lesson.slot), 'HH24:MI'),
    'status', v_row.status,
    'marked_at', v_row.marked_at,
    'already', v_already
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- pg_cron: закрывать закончившиеся пары раз в минуту, даже если никто не
-- открывает приложение. Если расширения нет (локальная проверка, тариф без
-- cron) — правило всё равно работает через RPC выше.
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'close-expired-attendance-sessions',
      '* * * * *',
      'select public.close_expired_attendance_sessions()'
    );
  end if;
exception
  when others then
    raise notice 'pg_cron недоступен (%), автозакрытие — только через RPC', sqlerrm;
end;
$$;
