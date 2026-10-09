-- =============================================================================
-- Черновики тестов (конструктор и «Создать с ИИ»).
--
-- Статус 'draft' был в схеме с начала (студент его не видит — политика
-- "student: own group" на tests и "student: questions of active tests"),
-- но publish_test() сразу создавал активный тест. Теперь:
--   save_test_draft()    — создать или переписать свой черновик целиком
--                          (вопросы и ключи одной транзакцией);
--   publish_test_draft() — черновик → активный, время запуска — сервера;
--   delete_test_draft()  — удалить свой черновик (опубликованные не трогает).
-- Функции security invoker: группу × дисциплину проверяет RLS «teacher: own»
-- (teaches_subject), как у publish_test().
-- =============================================================================

create function public.save_test_draft(
  p_test_id uuid, -- null — новый черновик
  p_title text,
  p_subject_id text,
  p_group_id text,
  p_time_limit smallint,
  p_questions jsonb
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_teacher text := public.current_teacher_id();
  v_test uuid;
  v_status public.test_status;
  v_question jsonb;
  v_question_id uuid;
  v_options int;
  v_position smallint := 0;
begin
  if v_teacher is null then
    raise exception 'Сохранять тесты могут только преподаватели' using errcode = '42501';
  end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then
    raise exception 'В тесте должен быть хотя бы один вопрос';
  end if;
  if jsonb_array_length(p_questions) > 100 then
    raise exception 'В тесте не больше 100 вопросов';
  end if;

  if p_test_id is null then
    insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status)
    values (trim(p_title), p_subject_id, p_group_id, v_teacher, p_time_limit, 'draft')
    returning id into v_test;
  else
    select status into v_status from public.tests
    where id = p_test_id and teacher_id = v_teacher
    for update;
    if not found then
      raise exception 'Черновик не найден';
    end if;
    if v_status <> 'draft' then
      raise exception 'Тест уже опубликован — изменить его нельзя';
    end if;
    update public.tests
    set title = trim(p_title), subject_id = p_subject_id, group_id = p_group_id,
        time_limit_min = p_time_limit
    where id = p_test_id;
    delete from public.test_questions where test_id = p_test_id; -- ключи — каскадом
    v_test := p_test_id;
  end if;

  for v_question in select value from jsonb_array_elements(p_questions) loop
    v_position := v_position + 1;
    v_options := jsonb_array_length(v_question -> 'options');
    if jsonb_typeof(v_question -> 'correct') <> 'array'
       or jsonb_array_length(v_question -> 'correct') = 0
       or exists (
         select 1 from jsonb_array_elements_text(v_question -> 'correct') c
         where c.value::int < 0 or c.value::int >= v_options
       ) then
      raise exception 'Вопрос %: отметьте правильный ответ среди вариантов', v_position;
    end if;

    insert into public.test_questions (test_id, position, text, options)
    values (v_test, v_position, trim(v_question ->> 'text'), v_question -> 'options')
    returning id into v_question_id;

    insert into public.test_question_keys (question_id, correct_options)
    select v_question_id, array_agg(distinct value::smallint order by value::smallint)
    from jsonb_array_elements_text(v_question -> 'correct');
  end loop;

  return v_test;
end;
$$;

revoke execute on function public.save_test_draft(uuid, text, text, text, smallint, jsonb) from public, anon;
grant execute on function public.save_test_draft(uuid, text, text, text, smallint, jsonb) to authenticated;

create function public.publish_test_draft(p_test_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if public.current_teacher_id() is null then
    raise exception 'Публиковать тесты могут только преподаватели' using errcode = '42501';
  end if;
  if not exists (select 1 from public.test_questions where test_id = p_test_id) then
    raise exception 'В тесте должен быть хотя бы один вопрос';
  end if;
  update public.tests
  set status = 'active', started_at = now()
  where id = p_test_id
    and teacher_id = public.current_teacher_id()
    and status = 'draft';
  if not found then
    raise exception 'Черновик не найден или уже опубликован';
  end if;
end;
$$;

revoke execute on function public.publish_test_draft(uuid) from public, anon;
grant execute on function public.publish_test_draft(uuid) to authenticated;

create function public.delete_test_draft(p_test_id uuid)
returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  delete from public.tests
  where id = p_test_id
    and teacher_id = public.current_teacher_id()
    and status = 'draft';
  if not found then
    raise exception 'Черновик не найден или уже опубликован';
  end if;
end;
$$;

revoke execute on function public.delete_test_draft(uuid) from public, anon;
grant execute on function public.delete_test_draft(uuid) to authenticated;
