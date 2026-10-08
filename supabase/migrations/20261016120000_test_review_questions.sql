-- =============================================================================
-- Разбор теста одной RPC: вопросы, варианты, ответ студента и правильный ответ.
--
-- Баг: политика «student: questions of active tests» открывает test_questions
-- студенту, только пока тест активен. После «Завершить» вопросы не читались —
-- разбор был пустым (балл и «верно N из M» — из test_results — оставались).
-- Политику не расширяем: студент получает вопросы сданного им теста только
-- через test_review(); без результата вопросы завершённого теста не видны.
--
-- Кому что:
--   студент со сдачей  — все вопросы и свой ответ; ключи — только когда
--                        тест завершён (status = finished), до этого null;
--   автор теста, админ — вопросы и ключи, ответа нет (null);
--   остальные          — ничего.
-- =============================================================================

drop function if exists public.test_review(uuid);

create function public.test_review(p_test_id uuid)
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
  if not found then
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

revoke execute on function public.test_review(uuid) from public, anon;
grant execute on function public.test_review(uuid) to authenticated;
