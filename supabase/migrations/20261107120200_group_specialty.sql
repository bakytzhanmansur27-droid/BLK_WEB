-- =============================================================================
-- Группа привязана к специальности: groups.specialty_id → specialties.
--
--   * перенос: каждая непустая groups.program становится специальностью
--     (без кода и срока — их дополнит админ; уровень — по типу учреждения),
--     если специальности с таким названием ещё нет, и группа ссылается на
--     неё; группы, их журнал и updated_at не меняются;
--   * groups.program остаётся до пилота (по умолчанию ''): старый клиент
--     читает и пишет её до деплоя, новый — не трогает; удалить колонку —
--     отдельной миграцией после пилота;
--   * удалить специальность с группами нельзя (ссылка — restrict);
--   * import_groups / import_students принимают specialty_id (и прежнюю
--     program — для старого клиента);
--   * cabinet_snapshot отдаёт groups.specialty_id.
--
-- ПОРЯДОК ВЫКАТА: после 20261107120100_specialties, до деплоя кода (новый
-- клиент читает groups.specialty_id). Проверки: db:verify-seed (перенос на
-- копии базы со старой схемой: специальность каждой группы = её прежняя
-- программа, журнал без изменений, старый клиент работает), разделы
-- specialties / tenants в scripts/rls-test.sql.
-- =============================================================================

-- Программа, которая не станет специальностью (длиннее 150, управляющие
-- символы) — остановиться, ничего не меняя
do $$
declare
  v text;
begin
  select string_agg(distinct program, ', ') into v
    from public.groups
   where btrim(program) <> ''
     and (char_length(btrim(regexp_replace(program, '\s+', ' ', 'g'))) > 150
          or program ~ '[[:cntrl:]]');
  if v is not null then
    raise exception 'Программы групп не подходят для справочника специальностей (длиннее 150 символов или управляющие символы): % — миграция остановлена, данные не изменены', v;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Колонка и ссылка
-- -----------------------------------------------------------------------------
alter table public.groups
  add column specialty_id uuid,
  add constraint groups_specialty_fkey foreign key (institution_id, specialty_id)
    references public.specialties (institution_id, id) on delete restrict;
create index groups_specialty_idx on public.groups (institution_id, specialty_id);

-- Новый клиент program не пишет
alter table public.groups alter column program set default '';

-- -----------------------------------------------------------------------------
-- 2. Перенос: программы → специальности → ссылки групп. Без триггеров:
--    иначе журнал получит строку на каждую специальность и группу
-- -----------------------------------------------------------------------------
alter table public.specialties disable trigger user;
insert into public.specialties (institution_id, name, level)
select distinct on (p.institution_id, lower(p.name))
       p.institution_id, p.name,
       case s.kind when 'college' then 'college' else 'bachelor' end
  from (select institution_id, btrim(regexp_replace(program, '\s+', ' ', 'g')) as name
          from public.groups) p
  left join public.institution_settings s on s.institution_id = p.institution_id
 where p.name <> ''
   and not exists (select 1 from public.specialties x
                    where x.institution_id = p.institution_id and lower(x.name) = lower(p.name))
 order by p.institution_id, lower(p.name), p.name;
alter table public.specialties enable trigger user;

alter table public.groups disable trigger user;
update public.groups g
   set specialty_id = (
     -- Одно название на двух уровнях — уровень типа учреждения
     select x.id from public.specialties x
       left join public.institution_settings s on s.institution_id = g.institution_id
      where x.institution_id = g.institution_id
        and lower(x.name) = lower(btrim(regexp_replace(g.program, '\s+', ' ', 'g')))
      order by (x.level = case s.kind when 'college' then 'college' else 'bachelor' end) desc,
               x.created_at, x.id
      limit 1)
 where btrim(g.program) <> '';
alter table public.groups enable trigger user;

-- -----------------------------------------------------------------------------
-- 3. Импорт групп: specialty_id (новый клиент) или program (старый)
-- -----------------------------------------------------------------------------
create or replace function public.import_groups(p_groups jsonb)
returns text[]
language plpgsql security invoker set search_path = ''
as $$
declare
  v_ids text[];
begin
  if not public.is_admin() then
    raise exception 'Импортировать может только администратор' using errcode = '42501';
  end if;
  with ins as (
    insert into public.groups (id, course, program, specialty_id, curator_id)
    select g ->> 'id',
           (g ->> 'course')::smallint,
           coalesce(g ->> 'program', ''),
           nullif(g ->> 'specialty_id', '')::uuid,
           nullif(g ->> 'curator_id', '')
      from jsonb_array_elements(coalesce(p_groups, '[]'::jsonb)) with ordinality x (g, n)
     order by n
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from ins;
  return v_ids;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Снимок кабинета: groups.specialty_id
-- -----------------------------------------------------------------------------
-- >>> cabinet_snapshot (scripts/gen-cabinet-snapshot.ts)
create or replace function public.cabinet_snapshot(p_keys text[] default null)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  -- Студент: свои строки — фильтром (индекс), RLS проверяет как обычно
  v_student text := (select public.current_student_id());
  v_group text := (select public.current_student_group());
  v_admin boolean := coalesce((select public.is_admin()), false);
  -- Преподаватель (не админ): явные фильтры teacherScope = его RLS
  v_teacher boolean := (select public.current_teacher_id()) is not null and not v_admin;
  v jsonb := '{}'::jsonb;
begin
  if (p_keys is null or 'institution' = any (p_keys)) then
    v := v || jsonb_build_object('institution', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select name, short_name, logo_path, accent, kind, bell, slots, grade_scale, weight_rk1, weight_rk2, weight_exam, final_formula, semester1_start, semester1_end, semester2_start, semester2_end, rk1_week, rk2_week, quality_score, attendance_min, updated_at, row_number() over () as _n
          from public.institution_settings) r));
  end if;
  if (p_keys is null or 'groups' = any (p_keys)) then
    v := v || jsonb_build_object('groups', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, course, specialty_id, curator_id, headman_id, row_number() over (order by created_at asc, id asc) as _n
          from public.groups
         order by created_at asc, id asc) r));
  end if;
  if (p_keys is null or 'rooms' = any (p_keys)) then
    v := v || jsonb_build_object('rooms', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, name, capacity, building, type, row_number() over (order by id asc) as _n
          from public.rooms
         order by id asc) r));
  end if;
  if (p_keys is null or 'subjects' = any (p_keys)) then
    v := v || jsonb_build_object('subjects', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, name, credits, row_number() over (order by id asc) as _n
          from public.subjects
         order by id asc) r));
  end if;
  if (p_keys is null or 'curriculum' = any (p_keys)) then
    v := v || jsonb_build_object('curriculum', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, group_id, semester, subject_id, teacher_id, hours, credits, row_number() over (order by group_id asc, semester asc, subject_id asc) as _n
          from public.curriculum
         where group_id = v_group
         order by group_id asc, semester asc, subject_id asc) r)
        when v_teacher then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, group_id, semester, subject_id, teacher_id, hours, credits, row_number() over (order by group_id asc, semester asc, subject_id asc) as _n
          from public.curriculum
         where group_id in (select public.my_teaching_groups())
         order by group_id asc, semester asc, subject_id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, group_id, semester, subject_id, teacher_id, hours, credits, row_number() over (order by group_id asc, semester asc, subject_id asc) as _n
          from public.curriculum
         order by group_id asc, semester asc, subject_id asc) r) end);
  end if;
  if (p_keys is null or 'students' = any (p_keys)) then
    v := v || jsonb_build_object('students', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, full_name, email, group_id, status, archived_at, avatar_path, row_number() over (order by created_at desc, id asc) as _n
          from public.students
         where id = v_student
         order by created_at desc, id asc) r)
        when v_teacher then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, full_name, email, group_id, status, archived_at, avatar_path, row_number() over (order by created_at desc, id asc) as _n
          from public.students
         where group_id in (select public.my_teaching_groups())
         order by created_at desc, id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, full_name, email, group_id, status, archived_at, avatar_path, row_number() over (order by created_at desc, id asc) as _n
          from public.students
         order by created_at desc, id asc) r) end);
  end if;
  if (p_keys is null or 'teachers' = any (p_keys)) then
    v := v || jsonb_build_object('teachers', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, full_name, email, department, position, status, archived_at, row_number() over (order by created_at desc, id asc) as _n
          from public.teachers
         order by created_at desc, id asc) r));
  end if;
  if (p_keys is null or 'departments' = any (p_keys)) then
    v := v || jsonb_build_object('departments', case when v_admin then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, name, row_number() over (order by name asc) as _n
          from public.departments
         order by name asc) r) else '[]'::jsonb end);
  end if;
  if (p_keys is null or 'specialties' = any (p_keys)) then
    v := v || jsonb_build_object('specialties', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, code, name, department_id, level, duration_months, row_number() over (order by name asc, level asc) as _n
          from public.specialties
         order by name asc, level asc) r));
  end if;
  if (p_keys is null or 'studentPrivate' = any (p_keys)) then
    v := v || jsonb_build_object('studentPrivate', case when v_admin then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select student_id, iin, row_number() over (order by student_id asc) as _n
          from public.student_private
         order by student_id asc) r) else '[]'::jsonb end);
  end if;
  if (p_keys is null or 'teacherPrivate' = any (p_keys)) then
    v := v || jsonb_build_object('teacherPrivate', case when v_admin then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select teacher_id, phone, row_number() over (order by teacher_id asc) as _n
          from public.teacher_private
         order by teacher_id asc) r) else '[]'::jsonb end);
  end if;
  if (p_keys is null or 'teacherSubjects' = any (p_keys)) then
    v := v || jsonb_build_object('teacherSubjects', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select teacher_id, subject_id, row_number() over (order by teacher_id asc, subject_id asc) as _n
          from public.teacher_subjects
         order by teacher_id asc, subject_id asc) r));
  end if;
  if (p_keys is null or 'lessons' = any (p_keys)) then
    v := v || jsonb_build_object('lessons', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, day, slot, group_id, subject_id, teacher_id, room_id, type, row_number() over (order by day asc, slot asc, group_id asc) as _n
          from public.lessons
         where (group_id = v_group or id in (select a.lesson_id from public.attendance a where a.student_id = v_student))
         order by day asc, slot asc, group_id asc) r)
        when v_teacher then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, day, slot, group_id, subject_id, teacher_id, room_id, type, row_number() over (order by day asc, slot asc, group_id asc) as _n
          from public.lessons
         where group_id in (select public.my_teaching_groups())
         order by day asc, slot asc, group_id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, day, slot, group_id, subject_id, teacher_id, room_id, type, row_number() over (order by day asc, slot asc, group_id asc) as _n
          from public.lessons
         order by day asc, slot asc, group_id asc) r) end);
  end if;
  if (p_keys is null or 'grades' = any (p_keys)) then
    v := v || jsonb_build_object('grades', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_at, row_number() over (order by student_id asc, subject_id asc, academic_year asc, semester asc) as _n
          from public.grades
         where student_id = v_student
         order by student_id asc, subject_id asc, academic_year asc, semester asc) r)
        when v_teacher then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_at, row_number() over (order by student_id asc, subject_id asc, academic_year asc, semester asc) as _n
          from public.grades
         where (student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k)
         order by student_id asc, subject_id asc, academic_year asc, semester asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_at, row_number() over (order by student_id asc, subject_id asc, academic_year asc, semester asc) as _n
          from public.grades
         order by student_id asc, subject_id asc, academic_year asc, semester asc) r) end);
  end if;
  if (p_keys is null or 'attendance' = any (p_keys)) then
    v := v || jsonb_build_object('attendance', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select lesson_id, date, student_id, present, status, method, score, marked_at, row_number() over (order by date asc, lesson_id asc, student_id asc) as _n
          from public.attendance
         where student_id = v_student
         order by date asc, lesson_id asc, student_id asc) r)
        when v_teacher then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select lesson_id, date, student_id, present, status, method, score, marked_at, row_number() over (order by date asc, lesson_id asc, student_id asc) as _n
          from public.attendance
         where lesson_id in (select public.my_lesson_ids())
         order by date asc, lesson_id asc, student_id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select lesson_id, date, student_id, present, status, method, score, marked_at, row_number() over (order by date asc, lesson_id asc, student_id asc) as _n
          from public.attendance
         order by date asc, lesson_id asc, student_id asc) r) end);
  end if;
  if (p_keys is null or 'notifications' = any (p_keys)) then
    v := v || jsonb_build_object('notifications', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, title, message, type, audience, group_id, status, created_at, row_number() over (order by created_at desc, id asc) as _n
          from public.notifications
         order by created_at desc, id asc) r));
  end if;
  if (p_keys is null or 'inbox' = any (p_keys)) then
    v := v || jsonb_build_object('inbox', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, kind, title, body, target, ref, key, notification_id, created_at, read_at, row_number() over (order by created_at desc, id asc) as _n
          from public.inbox
         order by created_at desc, id asc
         limit 200) r));
  end if;
  if (p_keys is null or 'audit' = any (p_keys)) then
    v := v || jsonb_build_object('audit', case when v_admin then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, action, table_name, record_id, old_data, new_data, created_at, row_number() over (order by id desc) as _n
          from public.audit_log
         order by id desc
         limit 30) r) else '[]'::jsonb end);
  end if;
  if (p_keys is null or 'materials' = any (p_keys)) then
    v := v || jsonb_build_object('materials', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, teacher_id, group_id, subject_id, assignment_id, category, name, storage_path, size_bytes, created_at, row_number() over (order by created_at desc, id asc) as _n
          from public.materials
         order by created_at desc, id asc) r));
  end if;
  if (p_keys is null or 'assignments' = any (p_keys)) then
    v := v || jsonb_build_object('assignments', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, subject_id, group_id, teacher_id, title, description, deadline, max_score, row_number() over (order by deadline asc, id asc) as _n
          from public.assignments
         order by deadline asc, id asc) r));
  end if;
  if (p_keys is null or 'submissions' = any (p_keys)) then
    v := v || jsonb_build_object('submissions', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, assignment_id, student_id, file_name, storage_path, size_bytes, status, grade, feedback, submitted_at, reviewed_at, row_number() over (order by submitted_at desc, id asc) as _n
          from public.submissions
         where student_id = v_student
         order by submitted_at desc, id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, assignment_id, student_id, file_name, storage_path, size_bytes, status, grade, feedback, submitted_at, reviewed_at, row_number() over (order by submitted_at desc, id asc) as _n
          from public.submissions
         order by submitted_at desc, id asc) r) end);
  end if;
  if (p_keys is null or 'tests' = any (p_keys)) then
    v := v || jsonb_build_object('tests', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, title, subject_id, group_id, teacher_id, time_limit_min, status, started_at, created_at, row_number() over (order by created_at desc, id asc) as _n
          from public.tests
         order by created_at desc, id asc) r));
  end if;
  if (p_keys is null or 'testQuestions' = any (p_keys)) then
    v := v || jsonb_build_object('testQuestions', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, test_id, position, text, options, row_number() over (order by test_id asc, position asc) as _n
          from public.test_questions
         order by test_id asc, position asc) r));
  end if;
  if (p_keys is null or 'testKeys' = any (p_keys)) then
    v := v || jsonb_build_object('testKeys', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select question_id, correct_options, row_number() over (order by question_id asc) as _n
          from public.test_question_keys
         order by question_id asc) r));
  end if;
  if (p_keys is null or 'testResults' = any (p_keys)) then
    v := v || jsonb_build_object('testResults', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, test_id, student_id, answers, correct_count, total, score, timed_out, submitted_at, row_number() over (order by submitted_at asc, id asc) as _n
          from public.test_results
         where student_id = v_student
         order by submitted_at asc, id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, test_id, student_id, answers, correct_count, total, score, timed_out, submitted_at, row_number() over (order by submitted_at asc, id asc) as _n
          from public.test_results
         order by submitted_at asc, id asc) r) end);
  end if;
  if (p_keys is null or 'deanRequests' = any (p_keys)) then
    v := v || jsonb_build_object('deanRequests', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, student_id, type, purpose, language, format, status, created_at, row_number() over (order by created_at desc, id desc) as _n
          from public.dean_requests
         order by created_at desc, id desc) r));
  end if;
  return v;
end;
$$;
-- <<< cabinet_snapshot
