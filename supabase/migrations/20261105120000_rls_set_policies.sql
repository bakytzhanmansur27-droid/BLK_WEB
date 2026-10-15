-- =============================================================================
-- RLS без функций на каждой строке (нагрузочный тест, docs/load-test-report.md).
--
-- Разрешающие политики таблицы объединяются через OR, поэтому выражение
-- «преподавательской» политики считалось на КАЖДОЙ строке и для студента:
--   students — teaches_group(group_id): 2 подзапроса на строку;
--   grades   — teaches_subject(student_group(student_id), subject_id):
--              ~8 подзапросов на строку (≈ 60 тыс. на снимок студента при
--              600 студентах, CPU staging — 99% уже на 10–50 входах);
--   attendance / submissions / test_* — EXISTS на каждую строку.
--
-- Теперь:
--   * множества текущего преподавателя считаются ОДИН раз за запрос
--     (security definer функции my_teaching_* в (select …) → InitPlan /
--     hashed SubPlan), строка проверяется поиском в готовом множестве;
--   * всё «преподавательское» начинается с (select current_teacher_id()) is
--     not null — у студента и админа дальше не считается.
-- Кого пускает каждая политика — не меняется (scripts/rls-test.sql).
-- =============================================================================

-- Группы, где преподаватель ведёт пары или стоит в учебном плане (= teaches_group)
create function public.my_teaching_groups()
returns setof text
language sql stable security definer set search_path = ''
as $$
  select l.group_id from public.lessons l
   where l.institution_id = (select public.current_institution())
     and l.teacher_id = (select public.current_teacher_id())
  union
  select c.group_id from public.curriculum c
   where c.institution_id = (select public.current_institution())
     and c.teacher_id = (select public.current_teacher_id())
$$;

-- Студент × дисциплина, которые видит преподаватель в ведомости
-- (= teaches_subject(student_group(student_id), subject_id))
create function public.my_teaching_grade_keys()
returns table (student_id text, subject_id text)
language sql stable security definer set search_path = ''
as $$
  with scope as (
    select l.group_id, l.subject_id from public.lessons l
     where l.institution_id = (select public.current_institution())
       and l.teacher_id = (select public.current_teacher_id())
    union
    select c.group_id, c.subject_id from public.curriculum c
     where c.institution_id = (select public.current_institution())
       and c.teacher_id = (select public.current_teacher_id())
  )
  select s.id, scope.subject_id
    from scope
    join public.students s
      on s.institution_id = (select public.current_institution())
     and s.group_id = scope.group_id
$$;

-- Свои пары преподавателя (= EXISTS lessons … teacher_id = current_teacher_id())
create function public.my_lesson_ids()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select l.id from public.lessons l
   where l.institution_id = (select public.current_institution())
     and l.teacher_id = (select public.current_teacher_id())
$$;

revoke execute on function public.my_teaching_groups() from public, anon;
revoke execute on function public.my_teaching_grade_keys() from public, anon;
revoke execute on function public.my_lesson_ids() from public, anon;
grant execute on function public.my_teaching_groups() to authenticated;
grant execute on function public.my_teaching_grade_keys() to authenticated;
grant execute on function public.my_lesson_ids() to authenticated;

-- ---------- students
alter policy "teacher: students of own groups" on public.students
  using (
    (select public.current_teacher_id()) is not null
    and group_id in (select public.my_teaching_groups())
  );

-- ---------- grades
alter policy "teacher: read own subjects" on public.grades
  using (
    (select public.current_teacher_id()) is not null
    and (student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k)
  );
alter policy "teacher: insert own subjects" on public.grades
  with check (
    (select public.current_teacher_id()) is not null
    and (student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k)
  );
alter policy "teacher: update own subjects" on public.grades
  using (
    (select public.current_teacher_id()) is not null
    and (student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k)
  )
  with check (
    (select public.current_teacher_id()) is not null
    and (student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k)
  );

-- ---------- attendance (WITH CHECK — прежний: marked_by = вошедший и своя пара)
alter policy "teacher: own lessons" on public.attendance
  using (
    (select public.current_teacher_id()) is not null
    and lesson_id in (select public.my_lesson_ids())
  );

-- ---------- остальные «преподавательские» EXISTS: то же выражение, но сначала
-- проверка, что вошёл преподаватель (студенту подзапрос не считается)
do $$
declare
  p record;
begin
  for p in
    select tablename, policyname, qual
      from pg_policies
     where schemaname = 'public'
       and (tablename, policyname) in (
         ('submissions', 'teacher: review own assignments'),
         ('submissions', 'teacher: grade own assignments'),
         ('test_questions', 'teacher: own tests'),
         ('test_question_keys', 'teacher: own tests'),
         ('test_results', 'teacher: results of own tests'))
  loop
    execute format(
      'alter policy %I on public.%I using ((select public.current_teacher_id()) is not null and (%s))',
      p.policyname, p.tablename, p.qual);
  end loop;
end $$;
