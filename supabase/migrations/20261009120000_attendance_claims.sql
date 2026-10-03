-- =============================================================================
-- Отметка по QR через обычную камеру, когда студент ещё не вошёл.
--
-- Токен в QR живёт 15–30 секунд, а вход занимает дольше. Поэтому proxy
-- (ещё до входа) проверяет свежий токен функцией claim_attendance_token и
-- получает одноразовый «пропуск» на 10 минут. Пропуск хранится в httpOnly-
-- куке этого браузера (не в ссылке — переслать нельзя). После входа
-- mark_attendance_qr(токен, пропуск) отмечает студента; время для «опоздал»
-- — момент сканирования (выдачи пропуска).
--
-- Повторный скан, если студент уже отмечен присутствующим/опоздавшим, —
-- не ошибка: возвращается его отметка с already = true («✓ Отмечено»).
-- =============================================================================

create table public.attendance_claims (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_at timestamptz,
  used_by text references public.students (id) on delete set null
);
create index on public.attendance_claims (session_id);

-- Только через функции ниже
alter table public.attendance_claims enable row level security;
revoke all on public.attendance_claims from anon, authenticated;

/** Сколько живёт пропуск. */
create function public.attendance_claim_ttl()
returns interval
language sql immutable set search_path = ''
as $$ select interval '10 minutes' $$;

-- Проверка токена из QR: формат, подпись, сессия открыта сегодня, окно свежее.
-- Тексты ошибок — QR_ERRORS в lib/data/attendance.ts.
create function public.attendance_session_by_token(p_token text)
returns public.attendance_sessions
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_parts text[] := string_to_array(coalesce(p_token, ''), '.');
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
  if v_session.closed_at is not null
     or v_session.date <> (now() at time zone 'Asia/Almaty')::date then
    raise exception 'Отметка на эту пару уже закрыта';
  end if;
  if v_window not in (v_current, v_current - 1) then
    raise exception 'QR устарел — отсканируйте ещё раз';
  end if;
  return v_session;
end;
$$;

revoke execute on function public.attendance_session_by_token(text) from public, anon, authenticated;

-- До входа: свежий токен → одноразовый пропуск (uuid). Вызывает proxy.
create function public.claim_attendance_token(p_token text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_session public.attendance_sessions := public.attendance_session_by_token(p_token);
  v_id uuid;
begin
  insert into public.attendance_claims (session_id) values (v_session.id)
  returning id into v_id;
  return v_id;
end;
$$;

revoke execute on function public.claim_attendance_token(text) from public;
grant execute on function public.claim_attendance_token(text) to anon, authenticated;

-- Отметка студента: по свежему токену или по пропуску (после входа).
drop function public.mark_attendance_qr(text);

create function public.mark_attendance_qr(p_token text, p_claim uuid default null)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students;
  v_session public.attendance_sessions;
  v_claim public.attendance_claims;
  v_lesson public.lessons;
  v_scanned timestamptz := now();
  v_status public.attendance_status;
  v_row public.attendance;
  v_already boolean := false;
begin
  select * into v_student from public.students where profile_id = auth.uid();
  if not found then
    raise exception 'Отметиться по QR может только студент';
  end if;

  -- Свежий токен главнее; пропуск — только если токен уже не годится
  begin
    v_session := public.attendance_session_by_token(p_token);
  exception
    when raise_exception then
      if p_claim is null then
        raise;
      end if;
  end;

  if v_session.id is null then
    select * into v_claim from public.attendance_claims where id = p_claim for update;
    if not found or v_claim.created_at < now() - public.attendance_claim_ttl()
       or (v_claim.used_at is not null and v_claim.used_by is distinct from v_student.id) then
      raise exception 'QR устарел — отсканируйте ещё раз';
    end if;
    select * into v_session from public.attendance_sessions where id = v_claim.session_id;
    if v_session.closed_at is not null
       or v_session.date <> (now() at time zone 'Asia/Almaty')::date then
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
    update public.attendance_claims set used_at = coalesce(used_at, now()), used_by = v_student.id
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

revoke execute on function public.mark_attendance_qr(text, uuid) from public, anon;
grant execute on function public.mark_attendance_qr(text, uuid) to authenticated;
