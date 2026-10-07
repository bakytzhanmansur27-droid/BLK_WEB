-- =============================================================================
-- QR-посещаемость: запасной 6-значный код (если камера не сканирует).
--
-- 1. Код показывается под QR и меняется вместе с токеном (окно 5 секунд);
--    принимаются текущее и предыдущее окно. Код = первые 28 бит
--    sha256(secret:code:session:window) mod 10^6 — как attendanceCode()
--    в lib/data/attendance.ts.
-- 2. В коде нет id сессии: mark_attendance_code ищет открытую сегодня сессию
--    пары группы студента. Остальные правила — те же, что у QR (пара не
--    закончилась, сессия открыта, студент активен, «опоздал» после 15 минут,
--    повторная отметка — already). Общая часть — attendance_mark_student().
-- 3. Перебор: не больше 10 неверных кодов за 10 минут на студента
--    (attendance_code_attempts). Неверный код возвращается как
--    { "error": … }, а не исключением — иначе откатилась бы и запись попытки.
--
-- Тексты ошибок — QR_ERRORS / QR_CODE_ERRORS в lib/data/attendance.ts.
-- =============================================================================

create function public.attendance_code(p_secret text, p_session uuid, p_window bigint)
returns text
language sql immutable set search_path = ''
as $$
  select lpad(((('x' || left(encode(sha256(convert_to(
    p_secret || ':code:' || p_session::text || ':' || p_window::text,
    'UTF8')), 'hex'), 7))::bit(28)::int) % 1000000)::text, 6, '0')
$$;

revoke execute on function public.attendance_code(text, uuid, bigint) from public, anon, authenticated;

-- Неверные коды — только для ограничения перебора; клиенту не видны
create table public.attendance_code_attempts (
  id bigint generated always as identity primary key,
  student_id text not null references public.students (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index attendance_code_attempts_student_idx
  on public.attendance_code_attempts (student_id, created_at);
alter table public.attendance_code_attempts enable row level security;
revoke all on public.attendance_code_attempts from public, anon, authenticated;

-- Преподаватель: токен для QR + код того же окна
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
    'code', public.attendance_code(v_session.secret, v_session.id, v_window),
    'expires_at', to_timestamp((v_window + 1) * 5)
  );
end;
$$;

-- Отметить студента в открытой сессии (проверки группы и статуса, «опоздал»,
-- повторная отметка). p_scanned — момент скана (для пропуска — время выдачи).
create function public.attendance_mark_student(
  p_student public.students,
  p_session public.attendance_sessions,
  p_scanned timestamptz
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
  select * into v_lesson from public.lessons where id = p_session.lesson_id;
  if p_student.group_id <> v_lesson.group_id then
    raise exception 'Это не ваша группа';
  end if;
  if p_student.archived_at is not null or p_student.status <> 'active' then
    raise exception 'Ваша запись студента неактивна — обратитесь в деканат';
  end if;

  v_status := case
    when (p_scanned at time zone 'Asia/Almaty')::time
         > public.slot_start(v_lesson.slot) + interval '15 minutes'
      then 'late' else 'present' end;

  insert into public.attendance
    (lesson_id, date, student_id, status, method, session_id, marked_by, marked_at)
  values
    (v_lesson.id, p_session.date, p_student.id, v_status, 'qr', p_session.id, auth.uid(), p_scanned)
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

revoke execute on function public.attendance_mark_student(public.students, public.attendance_sessions, timestamptz)
  from public, anon, authenticated;

-- Отметка по QR — как в 20261011120000_attendance_time_rules, общая часть
-- вынесена в attendance_mark_student()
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

  v_result := public.attendance_mark_student(v_student, v_session, v_scanned);

  if v_claim.id is not null then
    update public.attendance_claims set used_at = coalesce(used_at, v_now), used_by = v_student.id
     where id = p_claim;
  end if;
  return v_result;
end;
$$;

-- Студент: отметиться кодом с экрана преподавателя
create function public.mark_attendance_code(p_code text)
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

  select * into v_student from public.students where profile_id = auth.uid();
  if not found then
    raise exception 'Отметиться по QR может только студент';
  end if;
  if v_code !~ '^\d{6}$' then
    raise exception 'Код — 6 цифр под QR на экране преподавателя';
  end if;

  delete from public.attendance_code_attempts
   where student_id = v_student.id and created_at < v_now - interval '1 day';
  if (select count(*) from public.attendance_code_attempts
       where student_id = v_student.id and created_at > v_now - interval '10 minutes') >= 10 then
    raise exception 'Слишком много неверных кодов — подождите 10 минут или отсканируйте QR';
  end if;

  -- Открытые сегодня сессии пар группы студента (закончившиеся уже закрыты)
  for v_session in
    select s.* from public.attendance_sessions s
      join public.lessons l on l.id = s.lesson_id
     where s.closed_at is null
       and s.date = v_today
       and l.group_id = v_student.group_id
       and v_now < public.lesson_ends_at(s.date, l.slot)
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
    insert into public.attendance_code_attempts (student_id, created_at)
    values (v_student.id, v_now);
    return jsonb_build_object('error', 'Неверный код — проверьте цифры на экране преподавателя');
  end if;

  return public.attendance_mark_student(v_student, v_found, v_now);
end;
$$;

revoke execute on function public.mark_attendance_code(text) from public, anon;
grant execute on function public.mark_attendance_code(text) to authenticated;
