-- =============================================================================
-- Семестры в ведомости: grades.academic_year + grades.semester.
--
-- До этого ведомость всегда писала semester = 1 (CURRENT_SEMESTER), а номер
-- семестра 1/2 повторяется каждый год. Теперь:
--   * academic_year — учебный год (год начала 1-го семестра в настройках
--     учреждения); существующие строки получают год из настроек — оценки,
--     итоги, авторы и даты не меняются;
--   * current_term() — текущий семестр учреждения (как activeTerm() в
--     lib/data/calendar.ts): 2-й — с даты его начала (Алматы), иначе 1-й;
--   * преподаватель пишет только в текущий семестр, а в прошлый — ещё
--     grade_grace_days() дней после начала нового (экзамены сессии);
--     админ и сервер — в любой (триггер grades_term);
--   * ключ уведомления об оценке — с учебным годом;
--   * cabinet_snapshot отдаёт academic_year и semester.
--
-- ПОРЯДОК ВЫКАТА (обратно совместимо):
--   1) эта миграция — до деплоя кода. Прежний уникальный ключ
--      (… student_id, subject_id, semester) остаётся: старый клиент делает
--      upsert по нему, а academic_year не шлёт — его ставит grades_term;
--   2) деплой кода (upsert по grades_term_key);
--   3) 20261106120100_grade_terms_cleanup.sql — удаляет прежний ключ (иначе
--      в сентябре следующего года 1-й семестр столкнётся с прошлогодним).
-- Проверки: db:verify-seed (перенос на копии базы со старой схемой, правила
-- семестров), раздел grades в scripts/rls-test.sql.
-- =============================================================================

-- Без настроек учреждения учебный год взять неоткуда — остановиться, ничего не меняя
do $$
begin
  if exists (
    select 1 from public.grades g
     where not exists (select 1 from public.institution_settings s
                        where s.institution_id = g.institution_id)
  ) then
    raise exception 'Есть оценки учреждения без institution_settings — миграция остановлена, данные не изменены';
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. Учебный год: колонка и перенос существующих строк
-- -----------------------------------------------------------------------------
alter table public.grades add column academic_year smallint;

-- Без триггеров: иначе updated_at сдвинется (у студентов все оценки станут
-- «новыми»), а audit_log получит строку на каждую оценку
alter table public.grades disable trigger user;
update public.grades g
   set academic_year = extract(year from s.semester1_start)::smallint
  from public.institution_settings s
 where s.institution_id = g.institution_id;
alter table public.grades enable trigger user;

alter table public.grades
  alter column academic_year set not null,
  add constraint grades_academic_year_check check (academic_year between 2000 and 2100),
  add constraint grades_term_key
    unique (institution_id, student_id, subject_id, academic_year, semester);

-- -----------------------------------------------------------------------------
-- 2. Текущий семестр и льготный срок
-- -----------------------------------------------------------------------------
-- = GRADE_GRACE_DAYS (lib/data/calendar.ts)
create function public.grade_grace_days()
returns int
language sql immutable set search_path = ''
as $$ select 30 $$;

-- «Сегодня» для семестров (Алматы); db:verify-seed подменяет, как attendance_now()
create function public.term_today()
returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Almaty')::date $$;

-- Текущий семестр учреждения: учебный год — год начала 1-го семестра в
-- настройках, семестр — 2-й с даты его начала, иначе 1-й; started — начало
-- текущего семестра. Как activeTerm() / currentSemester().
create function public.current_term(p_inst uuid,
  out academic_year smallint, out semester smallint, out started date)
language sql stable security definer set search_path = ''
as $$
  select extract(year from s.semester1_start)::smallint,
         (case when public.term_today() >= s.semester2_start then 2 else 1 end)::smallint,
         case when public.term_today() >= s.semester2_start
              then s.semester2_start else s.semester1_start end
    from public.institution_settings s
   where s.institution_id = p_inst
$$;

-- Открыт ли семестр преподавателю: текущий или прошлый в первые
-- grade_grace_days() дней текущего (= editableTerms() в приложении)
create function public.grade_term_open(p_inst uuid, p_year smallint, p_semester smallint)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((
    select (p_year = t.academic_year and p_semester = t.semester)
        or (public.term_today() < t.started + public.grade_grace_days()
            and p_year = case when t.semester = 2 then t.academic_year else t.academic_year - 1 end
            and p_semester = case when t.semester = 2 then 1 else 2 end)
      from public.current_term(p_inst) t
  ), false)
$$;

-- Учреждение — параметром: клиенту закрыты (их зовёт только триггер)
revoke execute on function public.current_term(uuid) from public, anon, authenticated;
revoke execute on function public.grade_term_open(uuid, smallint, smallint) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Триггер: учебный год по умолчанию и запись преподавателя — только в
--    открытый семестр. Флаг blk.recalc не учитывается: его может выставить
--    любая сессия (rls-test, п. 10); пересчёт итогов идёт от админа.
-- -----------------------------------------------------------------------------
create function public.grades_term()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Старый клиент (до деплоя) и seed учебный год не передают — из настроек
  if new.academic_year is null then
    select extract(year from s.semester1_start)::smallint into new.academic_year
      from public.institution_settings s
     where s.institution_id = new.institution_id;
  end if;
  -- Сервер (секретный ключ, SQL Editor), админ — любой семестр; студенту
  -- запись закрыта RLS — проверяется только преподаватель
  if auth.uid() is null or public.is_admin() or public.current_teacher_id() is null then
    return new;
  end if;
  if not public.grade_term_open(new.institution_id, new.academic_year, new.semester)
     or (tg_op = 'UPDATE'
         and not public.grade_term_open(old.institution_id, old.academic_year, old.semester)) then
    -- = GRADE_TERM_CLOSED (lib/data/api.ts)
    raise exception 'Ведомость этого семестра закрыта: оценки прошлого семестра можно менять % дней после начала нового, дальше — через администратора',
      public.grade_grace_days();
  end if;
  return new;
end;
$$;
revoke execute on function public.grades_term() from public, anon, authenticated;

create trigger grades_term
  before insert or update on public.grades
  for each row execute function public.grades_term();

-- -----------------------------------------------------------------------------
-- 4. Уведомление об оценке: ключ — дисциплина × учебный год × семестр × точка
--    (как demoInbox в lib/data/inbox.ts). Прежние уведомления (ключ без года)
--    остаются в ленте как есть.
-- -----------------------------------------------------------------------------
create or replace function public.grades_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
  v_point text;
  v_label text;
  v_new smallint;
  v_old smallint;
  v_key text;
begin
  if current_setting('blk.recalc', true) = 'on' then
    return null;
  end if;
  v_profile := public.student_profile(new.institution_id, new.student_id);
  if v_profile is null then
    return null;
  end if;
  v_subject := public.subject_name(new.institution_id, new.subject_id);

  foreach v_point in array array['rk1', 'rk2', 'exam'] loop
    v_new := (to_jsonb(new) ->> v_point)::smallint;
    v_old := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> v_point)::smallint end;
    continue when v_new is not distinct from v_old;
    v_key := format('grade:%s:%s:%s:%s', new.subject_id, new.academic_year, new.semester, v_point);
    if v_new is null then
      perform public.unnotify(v_profile, v_key);
      continue;
    end if;
    v_label := case v_point when 'rk1' then 'РК1' when 'rk2' then 'РК2' else 'Экзамен' end;
    perform public.notify(
      v_profile, 'grade',
      'Новая оценка: ' || v_subject,
      v_label || ' — ' || v_new
        || coalesce(' · итог ' || new.final, ''),
      'grades',
      jsonb_build_object('subject_id', new.subject_id),
      v_key, 'merge'
    );
  end loop;
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Снимок кабинета: grades — с academic_year и semester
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
        from (select id, course, program, curator_id, headman_id, row_number() over (order by created_at asc, id asc) as _n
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
