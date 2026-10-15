-- =============================================================================
-- Тест: свой порядок вопросов и вариантов у каждого студента.
--
-- start_test при первом старте записывает в test_attempts.shuffle перестановку
-- [{ "q": id вопроса, "o": [исходные индексы вариантов в порядке показа] }, …]
-- в случайном порядке вопросов; start_test и test_attempt отдают её как
-- "order". Браузер (useTestSession) показывает тест в этом порядке, а ответы
-- хранит и отправляет в исходных индексах — submit_test, ключи (только на
-- сервере, test_question_keys) и разбор не меняются. Попытки, начатые до этой
-- миграции, — без перестановки (order = null, исходный порядок).
-- =============================================================================

alter table public.test_attempts add column shuffle jsonb;

-- Случайная перестановка вопросов и вариантов теста
create or replace function public.test_shuffle(p_test_id uuid)
returns jsonb
language sql volatile security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'q', q.id,
             'o', (select jsonb_agg(i order by random())
                     from generate_series(0, jsonb_array_length(q.options) - 1) i)
           ) order by random()), '[]'::jsonb)
    from public.test_questions q
   where q.test_id = p_test_id
$$;
revoke execute on function public.test_shuffle(uuid) from public, anon, authenticated;

create or replace function public.start_test(p_test_id uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_student text := public.current_student_id();
  v_test public.tests;
  v_started timestamptz;
  v_shuffle jsonb;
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

  insert into public.test_attempts (institution_id, test_id, student_id, shuffle)
  values (v_test.institution_id, p_test_id, v_student, public.test_shuffle(p_test_id))
  on conflict (test_id, student_id) do nothing;
  select started_at, shuffle into v_started, v_shuffle from public.test_attempts
   where test_id = p_test_id and student_id = v_student;

  return jsonb_build_object(
    'started_at', v_started,
    'remaining_sec', greatest(0, floor(extract(epoch from
      v_started + make_interval(mins => v_test.time_limit_min) - now())))::int,
    'order', v_shuffle
  );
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
  v_shuffle jsonb;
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

  select started_at, shuffle into v_started, v_shuffle from public.test_attempts
   where test_id = p_test_id and student_id = v_student;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'started_at', v_started,
    'remaining_sec', greatest(0, floor(extract(epoch from
      v_started + make_interval(mins => v_test.time_limit_min) - now())))::int,
    'order', v_shuffle
  );
end;
$$;
