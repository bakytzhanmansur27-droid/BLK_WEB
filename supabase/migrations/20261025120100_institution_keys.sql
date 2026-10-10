-- =============================================================================
-- Мультиарендность, этап 2: составные ключи (institution_id, id).
--
-- Коды справочников и людей остаются («CS-2401», «402», «algo», «ST-24002»,
-- «T-001») и уникальны в пределах учреждения: у двух учреждений может быть
-- своя группа CS-2401. Все ссылки на них — составные (institution_id, …):
-- ссылка не может уйти в чужое учреждение. У событийных таблиц (uuid)
-- первичный ключ прежний, плюс unique (institution_id, id) — на него
-- ссылаются дочерние таблицы, так что вопрос теста, отметка или сдача
-- всегда в том же учреждении, что тест, пара или задание.
-- Email, ИИН и название дисциплины уникальны в пределах учреждения.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Снять внешние ключи таблиц учреждения на справочники, людей и события
--    (ссылки на profiles, institutions, auth.users остаются)
-- -----------------------------------------------------------------------------
do $$
declare
  r record;
begin
  for r in
    select c.conrelid::regclass as tbl, c.conname
      from pg_constraint c
     where c.contype = 'f'
       and c.connamespace = 'public'::regnamespace
       and c.conrelid::regclass::text <> all (
             select 'public.' || t from unnest(public.platform_tables()) t
             union all select t from unnest(public.platform_tables()) t)
       and c.confrelid in (
             'public.groups'::regclass, 'public.rooms'::regclass,
             'public.subjects'::regclass, 'public.students'::regclass,
             'public.teachers'::regclass, 'public.lessons'::regclass,
             'public.assignments'::regclass, 'public.tests'::regclass,
             'public.test_questions'::regclass, 'public.notifications'::regclass,
             'public.attendance_sessions'::regclass)
  loop
    execute format('alter table %s drop constraint %I', r.tbl, r.conname);
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Первичные и уникальные ключи
-- -----------------------------------------------------------------------------
alter table public.groups drop constraint groups_pkey,
  add primary key (institution_id, id);
alter table public.rooms drop constraint rooms_pkey,
  add primary key (institution_id, id);
alter table public.subjects drop constraint subjects_pkey,
  drop constraint subjects_name_key,
  add primary key (institution_id, id),
  add constraint subjects_name_key unique (institution_id, name);
alter table public.students drop constraint students_pkey,
  drop constraint students_email_key,
  add primary key (institution_id, id),
  add constraint students_email_key unique (institution_id, email);
alter table public.teachers drop constraint teachers_pkey,
  drop constraint teachers_email_key,
  add primary key (institution_id, id),
  add constraint teachers_email_key unique (institution_id, email);

alter table public.teacher_subjects drop constraint teacher_subjects_pkey,
  add primary key (institution_id, teacher_id, subject_id);
alter table public.curriculum drop constraint curriculum_group_id_subject_id_semester_key,
  add constraint curriculum_group_id_subject_id_semester_key
    unique (institution_id, group_id, subject_id, semester);
alter table public.grades drop constraint grades_student_id_subject_id_semester_key,
  add constraint grades_student_id_subject_id_semester_key
    unique (institution_id, student_id, subject_id, semester);
alter table public.student_private drop constraint student_private_pkey,
  drop constraint student_private_iin_key,
  add primary key (institution_id, student_id),
  add constraint student_private_iin_key unique (institution_id, iin);
alter table public.teacher_private drop constraint teacher_private_pkey,
  add primary key (institution_id, teacher_id);

-- Цели составных ссылок у uuid-таблиц
alter table public.lessons add constraint lessons_institution_id_key unique (institution_id, id);
alter table public.assignments add constraint assignments_institution_id_key unique (institution_id, id);
alter table public.tests add constraint tests_institution_id_key unique (institution_id, id);
alter table public.test_questions add constraint test_questions_institution_id_key unique (institution_id, id);
alter table public.notifications add constraint notifications_institution_id_key unique (institution_id, id);
alter table public.attendance_sessions add constraint attendance_sessions_institution_id_key unique (institution_id, id);

-- -----------------------------------------------------------------------------
-- 3. Внешние ключи — составные (те же правила on update / on delete)
-- -----------------------------------------------------------------------------
alter table public.groups
  add constraint groups_curator_id_fkey foreign key (institution_id, curator_id)
    references public.teachers (institution_id, id) on delete set null (curator_id),
  add constraint groups_headman_id_fkey foreign key (institution_id, headman_id)
    references public.students (institution_id, id) on delete set null (headman_id);

alter table public.students
  add constraint students_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade;

alter table public.teacher_subjects
  add constraint teacher_subjects_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id) on delete cascade,
  add constraint teacher_subjects_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id) on delete cascade;

alter table public.curriculum
  add constraint curriculum_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  add constraint curriculum_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id),
  add constraint curriculum_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id) on delete set null (teacher_id);

alter table public.lessons
  add constraint lessons_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  add constraint lessons_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id),
  add constraint lessons_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id),
  add constraint lessons_room_id_fkey foreign key (institution_id, room_id)
    references public.rooms (institution_id, id);

alter table public.grades
  add constraint grades_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade,
  add constraint grades_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id);

alter table public.attendance
  add constraint attendance_lesson_id_fkey foreign key (institution_id, lesson_id)
    references public.lessons (institution_id, id) on delete cascade,
  add constraint attendance_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade,
  add constraint attendance_session_id_fkey foreign key (institution_id, session_id)
    references public.attendance_sessions (institution_id, id) on delete set null (session_id);

alter table public.assignments
  add constraint assignments_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  add constraint assignments_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id),
  add constraint assignments_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id);

alter table public.materials
  add constraint materials_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id) on delete cascade,
  add constraint materials_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id),
  add constraint materials_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  add constraint materials_assignment_id_fkey foreign key (institution_id, assignment_id)
    references public.assignments (institution_id, id) on delete set null (assignment_id);

alter table public.submissions
  add constraint submissions_assignment_id_fkey foreign key (institution_id, assignment_id)
    references public.assignments (institution_id, id) on delete cascade,
  add constraint submissions_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade;

alter table public.tests
  add constraint tests_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  add constraint tests_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id),
  add constraint tests_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id);

alter table public.test_questions
  add constraint test_questions_test_id_fkey foreign key (institution_id, test_id)
    references public.tests (institution_id, id) on delete cascade;

alter table public.test_question_keys
  add constraint test_question_keys_question_id_fkey foreign key (institution_id, question_id)
    references public.test_questions (institution_id, id) on delete cascade;

alter table public.test_results
  add constraint test_results_test_id_fkey foreign key (institution_id, test_id)
    references public.tests (institution_id, id) on delete cascade,
  add constraint test_results_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade;

alter table public.test_attempts
  add constraint test_attempts_test_id_fkey foreign key (institution_id, test_id)
    references public.tests (institution_id, id) on delete cascade,
  add constraint test_attempts_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade;

alter table public.notifications
  add constraint notifications_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade;

alter table public.notification_reads
  add constraint notification_reads_notification_id_fkey foreign key (institution_id, notification_id)
    references public.notifications (institution_id, id) on delete cascade;

alter table public.dean_requests
  add constraint dean_requests_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade;

alter table public.attendance_sessions
  add constraint attendance_sessions_lesson_id_fkey foreign key (institution_id, lesson_id)
    references public.lessons (institution_id, id) on delete cascade,
  add constraint attendance_sessions_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id);

alter table public.attendance_claims
  add constraint attendance_claims_session_id_fkey foreign key (institution_id, session_id)
    references public.attendance_sessions (institution_id, id) on delete cascade,
  add constraint attendance_claims_used_by_fkey foreign key (institution_id, used_by)
    references public.students (institution_id, id) on delete set null (used_by);

alter table public.attendance_code_attempts
  add constraint attendance_code_attempts_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade;

alter table public.student_private
  add constraint student_private_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade;

alter table public.teacher_private
  add constraint teacher_private_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id) on delete cascade;

-- -----------------------------------------------------------------------------
-- 4. Индексы: ссылки и поля политик — с учреждением впереди
-- -----------------------------------------------------------------------------
drop index if exists public.students_group_id_idx;
drop index if exists public.curriculum_teacher_id_idx;
drop index if exists public.lessons_group_id_idx;
drop index if exists public.lessons_teacher_id_idx;
drop index if exists public.lessons_day_slot_idx;
drop index if exists public.grades_subject_id_idx;
drop index if exists public.attendance_student_id_idx;
drop index if exists public.assignments_group_id_idx;
drop index if exists public.assignments_teacher_id_idx;
drop index if exists public.materials_teacher_id_idx;
drop index if exists public.materials_group_id_idx;
drop index if exists public.submissions_student_id_idx;
drop index if exists public.tests_group_id_idx;
drop index if exists public.tests_teacher_id_idx;
drop index if exists public.test_results_student_id_idx;
drop index if exists public.notifications_group_id_idx;
drop index if exists public.dean_requests_student_id_idx;
drop index if exists public.groups_curator_id_idx;
drop index if exists public.groups_headman_id_idx;
drop index if exists public.test_attempts_student_id_idx;
drop index if exists public.attendance_code_attempts_student_idx;

create index students_group_id_idx on public.students (institution_id, group_id);
create index curriculum_teacher_id_idx on public.curriculum (institution_id, teacher_id);
create index lessons_group_id_idx on public.lessons (institution_id, group_id);
create index lessons_teacher_id_idx on public.lessons (institution_id, teacher_id);
create index lessons_day_slot_idx on public.lessons (institution_id, day, slot);
create index grades_subject_id_idx on public.grades (institution_id, subject_id);
create index attendance_student_id_idx on public.attendance (institution_id, student_id);
create index assignments_group_id_idx on public.assignments (institution_id, group_id);
create index assignments_teacher_id_idx on public.assignments (institution_id, teacher_id);
create index materials_teacher_id_idx on public.materials (institution_id, teacher_id);
create index materials_group_id_idx on public.materials (institution_id, group_id);
create index submissions_student_id_idx on public.submissions (institution_id, student_id);
create index tests_group_id_idx on public.tests (institution_id, group_id);
create index tests_teacher_id_idx on public.tests (institution_id, teacher_id);
create index test_results_student_id_idx on public.test_results (institution_id, student_id);
create index notifications_group_id_idx on public.notifications (institution_id, group_id);
create index dean_requests_student_id_idx on public.dean_requests (institution_id, student_id);
create index groups_curator_id_idx on public.groups (institution_id, curator_id);
create index groups_headman_id_idx on public.groups (institution_id, headman_id);
create index test_attempts_student_id_idx on public.test_attempts (institution_id, student_id);
create index attendance_code_attempts_student_idx
  on public.attendance_code_attempts (institution_id, student_id, created_at);
create index attendance_sessions_teacher_id_idx on public.attendance_sessions (institution_id, teacher_id);
create index materials_subject_id_idx on public.materials (institution_id, subject_id);
create index lessons_room_id_idx on public.lessons (institution_id, room_id);
create index lessons_subject_id_idx on public.lessons (institution_id, subject_id);
create index teacher_subjects_subject_id_idx on public.teacher_subjects (institution_id, subject_id);
