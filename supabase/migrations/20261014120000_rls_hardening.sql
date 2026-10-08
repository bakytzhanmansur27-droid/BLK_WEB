-- =============================================================================
-- Аудит RLS перед пилотом: исправления.
--
--  1. Пути файлов: сдача — только {assignment_id}/{student_id}/<файл>,
--     материал — только {teacher_id}/<файл>. Иначе строка с чужим путём
--     открывала чужой файл через политики Storage «есть строка с этим путём».
--  2. submissions.submitted_at при записи студентом — время сервера.
--  3. Сдачу не перенести в другое задание или другому студенту; преподаватель
--     при проверке не меняет файл, дату и автора сдачи.
--  4. Прямая запись в attendance (не из RPC отметки) — всегда method = manual,
--     автор и время — сервера: правка не обходит аудит ручных изменений.
--  6. Тесты: ключи студенту — только после завершения теста (status =
--     finished); лимит времени проверяет сервер (start_test + 30 с на сеть).
--  7. Пропуск QR (отметка через обычную камеру) живёт 3 минуты (было 10).
--  8. Политика profiles «self: update» удалена: ник и настройки меняются
--     только RPC update_my_profile.
--  9. Студент не удаляет файл уже оценённой работы.
-- 10. Флаг blk.recalc действует только внутри триггера пересчёта итогов;
--     у anon/authenticated нет прав записи в audit_log даже без RLS.
-- 11. Функции-помощники RLS не вызываются без входа (anon).
-- 12. grades.updated_by — всегда тот, кто вошёл.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1–3. Сдачи
-- -----------------------------------------------------------------------------
create function public.submissions_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_path text[] := string_to_array(new.storage_path, '/');
begin
  -- Сервисный ключ, миграции, seed и админ — без ограничений
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if public.current_student_id() is not null then
    if tg_op = 'UPDATE'
       and (new.assignment_id is distinct from old.assignment_id
            or new.student_id is distinct from old.student_id) then
      raise exception 'Сдачу нельзя перенести в другое задание'
        using errcode = 'check_violation';
    end if;
    if coalesce(array_length(v_path, 1), 0) <> 3
       or v_path[1] <> new.assignment_id::text
       or v_path[2] <> new.student_id
       or v_path[3] = '' then
      raise exception 'Файл сдачи должен лежать в папке своего задания'
        using errcode = 'check_violation';
    end if;
    new.submitted_at := now();
    new.feedback := null;
    new.reviewed_at := null;
    return new;
  end if;

  -- Преподаватель проверяет: файл, дата и автор сдачи — как были
  if tg_op = 'UPDATE' then
    new.assignment_id := old.assignment_id;
    new.student_id := old.student_id;
    new.file_name := old.file_name;
    new.storage_path := old.storage_path;
    new.size_bytes := old.size_bytes;
    new.submitted_at := old.submitted_at;
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

create trigger submissions_guard
  before insert or update on public.submissions
  for each row execute function public.submissions_guard();

-- Материалы: файл — в папке своего преподавателя
create function public.materials_guard_path()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_path text[] := string_to_array(new.storage_path, '/');
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if coalesce(array_length(v_path, 1), 0) <> 2
     or v_path[1] <> new.teacher_id
     or v_path[2] = '' then
    raise exception 'Файл материала должен лежать в папке преподавателя'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger materials_guard_path
  before insert or update of storage_path, teacher_id on public.materials
  for each row execute function public.materials_guard_path();

-- -----------------------------------------------------------------------------
-- 4. Посещаемость: прямая запись = ручная правка
-- Не security definer: current_user — роль вызывающего. Из RPC отметки
-- (security definer) current_user — владелец функций, их записи не трогаем.
-- Имя сортируется раньше attendance_sync_status и attendance_validate_date.
-- -----------------------------------------------------------------------------
create function public.attendance_direct_write()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    new.method := 'manual';
    new.marked_by := auth.uid();
    new.marked_at := now();
    new.session_id := case when tg_op = 'UPDATE' then old.session_id end;
  end if;
  return new;
end;
$$;

create trigger attendance_direct_write
  before insert or update on public.attendance
  for each row execute function public.attendance_direct_write();

-- -----------------------------------------------------------------------------
-- 6. Тесты: время начала, лимит на сервере, ключи — после завершения
-- -----------------------------------------------------------------------------
create table public.test_attempts (
  test_id uuid not null references public.tests (id) on delete cascade,
  student_id text not null references public.students (id) on delete cascade,
  started_at timestamptz not null default now(),
  primary key (test_id, student_id)
);
create index on public.test_attempts (student_id);

-- Только через start_test / submit_test
alter table public.test_attempts enable row level security;
revoke all on public.test_attempts from public, anon, authenticated;
create policy "admin: read" on public.test_attempts
  for select to authenticated using ((select public.is_admin()));
grant select on public.test_attempts to authenticated;

/** Запас на сеть сверх лимита теста. */
create function public.test_time_grace()
returns interval
language sql immutable set search_path = ''
as $$ select interval '30 seconds' $$;

-- Студент начинает тест (повторно — то же время начала). Возвращает,
-- сколько секунд осталось по часам сервера.
create function public.start_test(p_test_id uuid)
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
  if not found or v_test.group_id is distinct from public.current_student_group() then
    raise exception 'Тест не найден';
  end if;
  if v_test.status <> 'active' then
    raise exception 'Тест не активен';
  end if;
  if exists (select 1 from public.test_results
              where test_id = p_test_id and student_id = v_student) then
    raise exception 'Тест уже сдан';
  end if;

  insert into public.test_attempts (test_id, student_id)
  values (p_test_id, v_student)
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

revoke execute on function public.start_test(uuid) from public, anon;
grant execute on function public.start_test(uuid) to authenticated;

-- Сдача: только после start_test; позже лимита + 30 с ответы не засчитываются
-- (результат сохраняется с баллом 0 и пометкой «время вышло»).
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
  if not found or v_test.group_id is distinct from public.current_student_group() then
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

  insert into public.test_results (test_id, student_id, answers, correct_count, total, score, timed_out)
  values (
    p_test_id, v_student, p_answers, v_correct, v_total,
    case when v_total = 0 then 0 else round(v_correct * 100.0 / v_total) end,
    p_timed_out or v_late
  )
  returning * into v_result;

  return v_result;
end;
$$;

-- Ключи: студенту — после сдачи и только когда тест завершён
create or replace function public.test_review(p_test_id uuid)
returns table (question_id uuid, correct_options smallint[])
language sql stable security definer set search_path = ''
as $$
  select k.question_id, k.correct_options
  from public.test_question_keys k
  join public.test_questions q on q.id = k.question_id
  where q.test_id = p_test_id
    and (
      (
        exists (
          select 1 from public.tests t
          where t.id = p_test_id and t.status = 'finished'
        )
        and exists (
          select 1 from public.test_results r
          where r.test_id = p_test_id and r.student_id = public.current_student_id()
        )
      )
      or exists (
        select 1 from public.tests t
        where t.id = p_test_id and t.teacher_id = public.current_teacher_id()
      )
      or public.is_admin()
    )
  order by q.position
$$;

-- -----------------------------------------------------------------------------
-- 7. Пропуск QR — 3 минуты
-- -----------------------------------------------------------------------------
create or replace function public.attendance_claim_ttl()
returns interval
language sql immutable set search_path = ''
as $$ select interval '3 minutes' $$;

-- -----------------------------------------------------------------------------
-- 8. profiles: свои ник и настройки — только через update_my_profile
-- -----------------------------------------------------------------------------
drop policy "self: update" on public.profiles;

-- -----------------------------------------------------------------------------
-- 9. Storage: файл оценённой работы студент не удаляет
-- -----------------------------------------------------------------------------
drop policy "submissions: student deletes own" on storage.objects;
create policy "submissions: student deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'submissions'
    and (storage.foldername(name))[2] = (select public.current_student_id())
    and not exists (
      select 1 from public.submissions s
      where s.storage_path = objects.name and s.status = 'graded'
    )
  );

-- -----------------------------------------------------------------------------
-- 10. Аудит: флаг пересчёта — только внутри триггера; записи в audit_log
-- из приложения нет даже на уровне прав
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_setting('blk.recalc', true) = 'on' and pg_trigger_depth() > 1 then
    return new;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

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
  insert into public.audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(),
    tg_op,
    tg_table_name,
    coalesce(v_new ->> 'id', v_old ->> 'id'),
    v_old,
    v_new
  );
  return coalesce(new, old);
end;
$$;

revoke insert, update, delete, truncate on public.audit_log from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 11. Помощники RLS и вычисления — только вошедшим (anon их не вызывает:
-- claim_attendance_token — security definer, выполняется от владельца)
-- -----------------------------------------------------------------------------
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.app_role()',
    'public.is_admin()',
    'public.current_student_id()',
    'public.current_teacher_id()',
    'public.current_student_group()',
    'public.teaches_group(text)',
    'public.teaches_subject(text, text)',
    'public.student_group(text)',
    'public.grade_final(smallint, smallint, smallint)',
    'public.slot_start(smallint)',
    'public.slot_end(smallint)',
    'public.lesson_starts_at(date, smallint)',
    'public.lesson_ends_at(date, smallint)',
    'public.lesson_conflicts(smallint, smallint, text, text, text, uuid)',
    'public.attendance_now()',
    'public.attendance_window()',
    'public.attendance_claim_ttl()',
    'public.attendance_open_before()',
    'public.test_time_grace()',
    'public.short_name(text)',
    'public.room_label(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 12. Ведомость: кто изменил — всегда вошедший (кроме пересчёта итогов)
-- -----------------------------------------------------------------------------
create function public.grades_set_updated_by()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if auth.uid() is not null
     and not (current_setting('blk.recalc', true) = 'on' and pg_trigger_depth() > 1) then
    new.updated_by := auth.uid();
  end if;
  return new;
end;
$$;

create trigger grades_set_updated_by
  before insert or update on public.grades
  for each row execute function public.grades_set_updated_by();
