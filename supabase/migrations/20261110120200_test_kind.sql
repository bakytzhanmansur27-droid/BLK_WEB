-- =============================================================================
-- Тип теста: обычный / РК1 / РК2 / экзамен / сессия.
--
--   * tests.kind — regular | rk1 | rk2 | exam | session (TEST_KIND_TO_DB в
--     lib/data/supabase-map.ts), по умолчанию regular;
--   * преподаватель выбирает тип в конструкторе, мастере «Создать с ИИ» и на
--     карточке опубликованного теста; клиент пишет тип отдельным update после
--     publish_test / save_test_draft (RPC не меняются);
--   * результат теста с типом РК1 / РК2 / экзамен / сессия — подсказка с
--     «Подставить» в колонке ведомости (сессия — в «Экзамен»), считает клиент
--     (testKindScore), в ведомость сам не пишется;
--   * менять тип может только автор теста: обновление и так закрыто RLS
--     («teacher: own» — свои тесты), а триггер tests_kind_guard не даёт
--     сменить тип и админу («admin: all») — только сервер / SQL Editor;
--   * cabinet_snapshot отдаёт tests.kind (студенту — метка у теста).
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода. Код, выкаченный раньше, не
-- ломается: тесты читаются без колонки (newColumns в supabase.ts, тип —
-- «Обычный»), обычный тест создаётся как раньше; тест с другим типом
-- создаётся, но тип не сохранится («Функция появится после обновления базы
-- данных»).
-- Проверки: раздел test_kind в scripts/rls-test.sql, db:verify-seed.
-- =============================================================================

alter table public.tests
  add column kind text not null default 'regular'
    constraint tests_kind_value check (kind in ('regular', 'rk1', 'rk2', 'exam', 'session'));

-- Тип меняет только автор: клиентский запрос (роль anon / authenticated, в
-- том числе внутри SECURITY DEFINER) — только преподаватель-автор теста
create function public.tests_kind_guard()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind
     and current_setting('role', true) in ('anon', 'authenticated')
     and old.teacher_id is distinct from (select public.current_teacher_id()) then
    raise exception 'Тип теста меняет только автор' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger tests_kind_guard before update of kind on public.tests
  for each row execute function public.tests_kind_guard();

-- -----------------------------------------------------------------------------
-- Снимок кабинета: tests.kind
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
        from (select id, group_id, semester, subject_id, teacher_id, hours, credits, control, row_number() over (order by group_id asc, semester asc, subject_id asc) as _n
          from public.curriculum
         where group_id = v_group
         order by group_id asc, semester asc, subject_id asc) r)
        when v_teacher then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, group_id, semester, subject_id, teacher_id, hours, credits, control, row_number() over (order by group_id asc, semester asc, subject_id asc) as _n
          from public.curriculum
         where group_id in (select public.my_teaching_groups())
         order by group_id asc, semester asc, subject_id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, group_id, semester, subject_id, teacher_id, hours, credits, control, row_number() over (order by group_id asc, semester asc, subject_id asc) as _n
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
  if (p_keys is null or 'studentFunding' = any (p_keys)) then
    v := v || jsonb_build_object('studentFunding', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select student_id, funding, row_number() over (order by student_id asc) as _n
          from public.student_funding
         where student_id = v_student
         order by student_id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select student_id, funding, row_number() over (order by student_id asc) as _n
          from public.student_funding
         order by student_id asc) r) end);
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
  if (p_keys is null or 'modules' = any (p_keys)) then
    v := v || jsonb_build_object('modules', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, teacher_id, group_id, subject_id, title, description, checkpoint, position, hidden, created_at, row_number() over (order by position asc, created_at asc, id asc) as _n
          from public.modules
         where group_id = v_group
         order by position asc, created_at asc, id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, teacher_id, group_id, subject_id, title, description, checkpoint, position, hidden, created_at, row_number() over (order by position asc, created_at asc, id asc) as _n
          from public.modules
         order by position asc, created_at asc, id asc) r) end);
  end if;
  if (p_keys is null or 'moduleVideos' = any (p_keys)) then
    v := v || jsonb_build_object('moduleVideos', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, module_id, teacher_id, title, youtube_id, created_at, row_number() over (order by created_at asc, id asc) as _n
          from public.module_videos
         order by created_at asc, id asc) r));
  end if;
  if (p_keys is null or 'materials' = any (p_keys)) then
    v := v || jsonb_build_object('materials', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, teacher_id, group_id, subject_id, assignment_id, module_id, category, name, storage_path, size_bytes, created_at, row_number() over (order by created_at desc, id asc) as _n
          from public.materials
         order by created_at desc, id asc) r));
  end if;
  if (p_keys is null or 'assignments' = any (p_keys)) then
    v := v || jsonb_build_object('assignments', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, module_id, subject_id, group_id, teacher_id, title, description, deadline, max_score, row_number() over (order by deadline asc, id asc) as _n
          from public.assignments
         order by deadline asc, id asc) r));
  end if;
  if (p_keys is null or 'submissions' = any (p_keys)) then
    v := v || jsonb_build_object('submissions', case when v_student is not null then (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, assignment_id, student_id, file_name, storage_path, size_bytes, answer, status, grade, feedback, submitted_at, reviewed_at, row_number() over (order by submitted_at desc, id asc) as _n
          from public.submissions
         where student_id = v_student
         order by submitted_at desc, id asc) r)
        else (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, assignment_id, student_id, file_name, storage_path, size_bytes, answer, status, grade, feedback, submitted_at, reviewed_at, row_number() over (order by submitted_at desc, id asc) as _n
          from public.submissions
         order by submitted_at desc, id asc) r) end);
  end if;
  if (p_keys is null or 'tests' = any (p_keys)) then
    v := v || jsonb_build_object('tests', (select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (select id, title, subject_id, group_id, teacher_id, time_limit_min, status, kind, started_at, created_at, row_number() over (order by created_at desc, id asc) as _n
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
