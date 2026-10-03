-- =============================================================================
-- Посещаемость по QR.
--
-- Преподаватель открывает сессию отметки на своей паре (open_attendance_session),
-- экран показывает QR со ссылкой {SITE_URL}/m/attend?t=<токен>. Токен меняется
-- каждые 15 секунд: «<id сессии>.<окно>.<подпись>», где окно = epoch / 15,
-- подпись — sha256 от секрета сессии и окна. Принимаются текущее и предыдущее
-- окно, чтобы не было обрыва на границе.
--
-- Студент отмечается ТОЛЬКО через mark_attendance_qr (security definer):
-- напрямую писать в attendance ему по-прежнему нельзя (у него только select).
-- Позже 15 минут от начала пары — статус late. Завершение сессии
-- (close_attendance_session) ставит не отметившимся absent.
--
-- Существующая таблица attendance расширяется: status, method, session_id.
-- Поле present остаётся (его читают приложение и seed) и всегда равно
-- status in (present, late) — синхронизирует триггер.
-- =============================================================================

create type public.attendance_status as enum ('present', 'late', 'absent', 'excused');
create type public.attendance_method as enum ('qr', 'manual');

-- Время начала пары по индексу слота — как SLOTS в lib/data/calendar.ts
create function public.slot_start(p_slot smallint)
returns time
language sql immutable set search_path = ''
as $$
  select (array['08:30', '10:00', '11:30', '13:30', '15:00', '16:30']::time[])[p_slot + 1]
$$;

-- -----------------------------------------------------------------------------
-- Сессии отметки
-- -----------------------------------------------------------------------------
create table public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  teacher_id text not null references public.teachers (id),
  date date not null,
  started_at timestamptz not null default now(),
  closed_at timestamptz,
  -- Секрет для подписи токенов; читают только функции ниже
  secret text not null
    default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  opened_by uuid references public.profiles (id) on delete set null,
  check (closed_at is null or closed_at >= started_at)
);

-- Одна открытая сессия на пару в день
create unique index attendance_sessions_one_open
  on public.attendance_sessions (lesson_id, date) where closed_at is null;
create index on public.attendance_sessions (lesson_id, date);

alter table public.attendance_sessions enable row level security;

create policy "admin: read" on public.attendance_sessions
  for select to authenticated using ((select public.is_admin()));
create policy "teacher: own" on public.attendance_sessions
  for select to authenticated
  using (teacher_id = (select public.current_teacher_id()));
-- Создание и закрытие — только через функции; секрет не отдаём даже в select
revoke all on public.attendance_sessions from anon, authenticated;
grant select (id, lesson_id, teacher_id, date, started_at, closed_at, opened_by)
  on public.attendance_sessions to authenticated;

-- -----------------------------------------------------------------------------
-- attendance: статус, способ отметки, сессия
-- -----------------------------------------------------------------------------
alter table public.attendance
  add column id uuid not null default gen_random_uuid() unique,
  add column status public.attendance_status,
  add column method public.attendance_method not null default 'manual',
  add column session_id uuid references public.attendance_sessions (id) on delete set null;

update public.attendance
   set status = case when present then 'present' else 'absent' end::public.attendance_status;
alter table public.attendance alter column status set not null;
alter table public.attendance alter column present set default false;

create index on public.attendance (session_id);

-- status ↔ present: старые вставки (только present) получают статус,
-- новые (только status) — present. Опоздавший считается присутствовавшим.
create function public.attendance_sync_status()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.status is null then
      new.status := case when new.present then 'present' else 'absent' end;
    end if;
  elsif new.status is not distinct from old.status
        and new.present is distinct from old.present then
    new.status := case when new.present then 'present' else 'absent' end;
  end if;
  new.present := new.status in ('present', 'late');
  return new;
end;
$$;

create trigger attendance_sync_status
  before insert or update on public.attendance
  for each row execute function public.attendance_sync_status();

-- Аудит ручных изменений (QR-отметки не логируем — их сотни за пару)
create trigger audit_manual_insert
  after insert on public.attendance
  for each row when (new.method = 'manual')
  execute function public.write_audit_log();
create trigger audit_manual_update
  after update on public.attendance
  for each row when (
    new.method = 'manual'
    and (old.status is distinct from new.status or old.score is distinct from new.score)
  )
  execute function public.write_audit_log();

-- -----------------------------------------------------------------------------
-- Токены
-- -----------------------------------------------------------------------------
create function public.attendance_window()
returns bigint
language sql stable set search_path = ''
as $$ select floor(extract(epoch from now()) / 15)::bigint $$;

create function public.attendance_sign(p_secret text, p_session uuid, p_window bigint)
returns text
language sql immutable set search_path = ''
as $$
  select left(encode(sha256(convert_to(
    p_secret || ':' || p_session::text || ':' || p_window::text || ':' || p_secret,
    'UTF8')), 'hex'), 24)
$$;

revoke execute on function public.attendance_sign(text, uuid, bigint) from public, anon, authenticated;

-- Запись в журнал действий без секрета сессии
create function public.audit_attendance_session(
  p_action text,
  p_session public.attendance_sessions,
  p_extra jsonb default '{}'
)
returns void
language sql security definer set search_path = ''
as $$
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data)
  select auth.uid(), p_action, 'attendance_sessions', p_session.id::text,
         (to_jsonb(p_session) - 'secret')
           || jsonb_build_object('group_id', l.group_id, 'subject_id', l.subject_id, 'slot', l.slot)
           || p_extra
    from public.lessons l
   where l.id = p_session.lesson_id
$$;

revoke execute on function public.audit_attendance_session(text, public.attendance_sessions, jsonb)
  from public, anon, authenticated;

-- Сессия преподавателя (проверка владельца и что она открыта сегодня)
create function public.own_open_session(p_session_id uuid)
returns public.attendance_sessions
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions;
begin
  select * into v_session from public.attendance_sessions where id = p_session_id;
  if not found or v_session.teacher_id is distinct from public.current_teacher_id() then
    raise exception 'Сессия отметки не найдена';
  end if;
  if v_session.closed_at is not null then
    raise exception 'Отметка на эту пару уже завершена';
  end if;
  return v_session;
end;
$$;

revoke execute on function public.own_open_session(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC для приложения
-- -----------------------------------------------------------------------------

-- Преподаватель: открыть (или продолжить открытую) отметку на своей паре сегодня
create function public.open_attendance_session(p_lesson_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_teacher text := public.current_teacher_id();
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_lesson public.lessons;
  v_session public.attendance_sessions;
begin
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

  select * into v_session from public.attendance_sessions
   where lesson_id = p_lesson_id and date = v_today and closed_at is null;
  if not found then
    insert into public.attendance_sessions (lesson_id, teacher_id, date, opened_by)
    values (p_lesson_id, v_teacher, v_today, auth.uid())
    returning * into v_session;
    perform public.audit_attendance_session('INSERT', v_session);
  end if;

  return jsonb_build_object(
    'id', v_session.id,
    'lesson_id', v_session.lesson_id,
    'date', v_session.date,
    'started_at', v_session.started_at
  );
end;
$$;

-- Преподаватель: текущий токен для QR (вызывается каждые 15 секунд)
create function public.attendance_token(p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions := public.own_open_session(p_session_id);
  v_window bigint := public.attendance_window();
begin
  if v_session.date <> (now() at time zone 'Asia/Almaty')::date then
    raise exception 'Сессия отметки устарела — завершите её и начните заново';
  end if;
  return jsonb_build_object(
    'token', v_session.id::text || '.' || v_window::text || '.'
             || public.attendance_sign(v_session.secret, v_session.id, v_window),
    'expires_at', to_timestamp((v_window + 1) * 15)
  );
end;
$$;

-- Студент: отметиться по токену из QR
create function public.mark_attendance_qr(p_token text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(coalesce(p_token, ''), '.');
  v_now timestamp := now() at time zone 'Asia/Almaty';
  v_current bigint := public.attendance_window();
  v_window bigint;
  v_student public.students;
  v_session public.attendance_sessions;
  v_lesson public.lessons;
  v_status public.attendance_status;
  v_row public.attendance;
begin
  select * into v_student from public.students where profile_id = auth.uid();
  if not found then
    raise exception 'Отметиться по QR может только студент';
  end if;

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
  if v_session.closed_at is not null or v_session.date <> v_now::date then
    raise exception 'Отметка на эту пару уже закрыта';
  end if;
  if v_window not in (v_current, v_current - 1) then
    raise exception 'QR устарел — отсканируйте ещё раз';
  end if;

  select * into v_lesson from public.lessons where id = v_session.lesson_id;
  if v_student.group_id <> v_lesson.group_id then
    raise exception 'Это не ваша группа';
  end if;
  if v_student.archived_at is not null or v_student.status <> 'active' then
    raise exception 'Ваша запись студента неактивна — обратитесь в деканат';
  end if;

  v_status := case
    when v_now::time > public.slot_start(v_lesson.slot) + interval '15 minutes'
      then 'late' else 'present' end;

  insert into public.attendance
    (lesson_id, date, student_id, status, method, session_id, marked_by)
  values
    (v_lesson.id, v_session.date, v_student.id, v_status, 'qr', v_session.id, auth.uid())
  on conflict (lesson_id, date, student_id) do nothing
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Вы уже отмечены';
  end if;

  return jsonb_build_object(
    'subject', (select name from public.subjects where id = v_lesson.subject_id),
    'group', v_lesson.group_id,
    'slot', v_lesson.slot,
    'start', to_char(public.slot_start(v_lesson.slot), 'HH24:MI'),
    'status', v_row.status,
    'marked_at', v_row.marked_at
  );
end;
$$;

-- Преподаватель: завершить отметку. Не отметившиеся (активные студенты
-- группы) получают absent; method = 'qr' — итог сессии, а не ручная правка.
create function public.close_attendance_session(p_session_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions := public.own_open_session(p_session_id);
  v_lesson public.lessons;
  v_absent int;
  v_counts jsonb;
begin
  select * into v_lesson from public.lessons where id = v_session.lesson_id;

  update public.attendance_sessions set closed_at = now()
   where id = v_session.id
   returning * into v_session;

  insert into public.attendance
    (lesson_id, date, student_id, status, method, session_id, marked_by)
  select v_lesson.id, v_session.date, s.id,
         'absent'::public.attendance_status, 'qr'::public.attendance_method,
         v_session.id, auth.uid()
    from public.students s
   where s.group_id = v_lesson.group_id
     and s.status = 'active'
     and s.archived_at is null
  on conflict (lesson_id, date, student_id) do nothing;
  get diagnostics v_absent = row_count;

  select jsonb_build_object(
           'present', count(*) filter (where status = 'present'),
           'late', count(*) filter (where status = 'late'),
           'absent', count(*) filter (where status = 'absent'),
           'excused', count(*) filter (where status = 'excused'),
           'auto_absent', v_absent)
    into v_counts
    from public.attendance
   where lesson_id = v_lesson.id and date = v_session.date;

  perform public.audit_attendance_session('UPDATE', v_session, v_counts);
  return v_counts;
end;
$$;

revoke execute on function public.open_attendance_session(uuid) from public, anon;
revoke execute on function public.attendance_token(uuid) from public, anon;
revoke execute on function public.mark_attendance_qr(text) from public, anon;
revoke execute on function public.close_attendance_session(uuid) from public, anon;
grant execute on function public.open_attendance_session(uuid) to authenticated;
grant execute on function public.attendance_token(uuid) to authenticated;
grant execute on function public.mark_attendance_qr(text) to authenticated;
grant execute on function public.close_attendance_session(uuid) to authenticated;
