-- =============================================================================
-- Основа обучения студента: грант / платное / не указана.
--
--   * public.student_funding (institution_id, student_id, funding) — строка
--     есть, только если основа указана; funding = grant | paid
--     (FUNDING_TO_DB в lib/data/supabase-map.ts);
--   * ставит админ: карточка студента и импорт из Excel (колонка «Основа
--     обучения» → import_students);
--   * студент читает только свою строку (профиль, транскрипт), меняет только
--     админ; преподавателю не видна. Колонка в students не подходит: политика
--     «teacher: students of own groups» отдаёт строку целиком (как с ИИН —
--     20261019120000_private_contacts);
--   * изменения пишутся в audit_log (record_id — student_id);
--   * cabinet_snapshot отдаёт studentFunding (студенту — своя строка).
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода. Код, выкаченный раньше, не
-- ломается: снимок без таблицы — пусто («не указана»), запись основы —
-- понятная ошибка (SchemaPendingError), старая import_students поле funding
-- пропускает.
-- Проверки: разделы funding и tenants в scripts/rls-test.sql, db:verify-seed.
-- =============================================================================

create table public.student_funding (
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  student_id text not null,
  funding text not null constraint student_funding_value check (funding in ('grant', 'paid')),
  updated_at timestamptz not null default now(),
  primary key (institution_id, student_id),
  constraint student_funding_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade
);

alter table public.student_funding enable row level security;
revoke all on public.student_funding from public, anon, authenticated;
grant select, insert, update, delete on public.student_funding to authenticated;

create policy "admin: all" on public.student_funding
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Студент — только чтение своей строки
create policy "student: own" on public.student_funding
  for select to authenticated
  using (student_id = (select public.current_student_id()));

create policy "institution: own" on public.student_funding
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.student_funding
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

create trigger set_updated_at before update on public.student_funding
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Журнал: record_id новой таблицы — student_id
-- -----------------------------------------------------------------------------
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
  -- Каскад ссылок (RI) откладывает AFTER-триггеры до конца внешнего запроса,
  -- pg_trigger_depth() тут не поможет. Признак — поменялся только group_id,
  -- а старой группы уже нет: так строку меняет лишь каскад переименования.
  if tg_op = 'UPDATE'
     and tg_table_name <> 'groups'
     and v_old ->> 'group_id' is distinct from v_new ->> 'group_id'
     and v_old - 'group_id' - 'updated_at' = v_new - 'group_id' - 'updated_at'
     and public.group_renamed((v_old ->> 'institution_id')::uuid, v_old ->> 'group_id') then
    return new;
  end if;
  -- То же для кафедры преподавателя: старого названия в справочнике уже нет
  if tg_op = 'UPDATE'
     and tg_table_name = 'teachers'
     and v_old ->> 'department' is distinct from v_new ->> 'department'
     and v_old - 'department' - 'updated_at' = v_new - 'department' - 'updated_at'
     and public.department_renamed((v_old ->> 'institution_id')::uuid, v_old ->> 'department') then
    return new;
  end if;
  -- Порядок модулей (↑↓) — не изменение содержания
  if tg_op = 'UPDATE'
     and tg_table_name = 'modules'
     and v_old - 'position' - 'updated_at' = v_new - 'position' - 'updated_at' then
    return new;
  end if;
  insert into public.audit_log
    (actor_id, action, table_name, record_id, old_data, new_data, institution_id)
  values (
    auth.uid(),
    tg_op,
    tg_table_name,
    case tg_table_name
      when 'student_private' then coalesce(v_new ->> 'student_id', v_old ->> 'student_id')
      when 'teacher_private' then coalesce(v_new ->> 'teacher_id', v_old ->> 'teacher_id')
      when 'student_funding' then coalesce(v_new ->> 'student_id', v_old ->> 'student_id')
      else coalesce(v_new ->> 'id', v_old ->> 'id')
    end,
    v_old,
    v_new,
    coalesce(v_new ->> 'institution_id', v_old ->> 'institution_id')::uuid
  );
  return coalesce(new, old);
end;
$$;

create trigger audit after insert or update or delete on public.student_funding
  for each row execute function public.write_audit_log();

-- -----------------------------------------------------------------------------
-- Импорт студентов: p_students[].funding (grant | paid | пусто) — в той же
-- подтранзакции, что и студент (строку, которую база не приняла, пропускаем)
-- -----------------------------------------------------------------------------
create or replace function public.import_students(p_groups jsonb, p_students jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_created text[];
  v_removed text[];
  s jsonb;
  v_added jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Импортировать может только администратор' using errcode = '42501';
  end if;

  v_created := public.import_groups(p_groups);

  for s in select x from jsonb_array_elements(coalesce(p_students, '[]'::jsonb)) x loop
    begin
      insert into public.students (id, full_name, email, group_id, status)
      values (s ->> 'id', s ->> 'full_name', s ->> 'email', s ->> 'group_id',
              coalesce(s ->> 'status', 'active')::public.student_status);
      if nullif(s ->> 'iin', '') is not null then
        insert into public.student_private (student_id, iin) values (s ->> 'id', s ->> 'iin');
      end if;
      if nullif(s ->> 'funding', '') is not null then
        insert into public.student_funding (student_id, funding) values (s ->> 'id', s ->> 'funding');
      end if;
      v_added := v_added || jsonb_build_array(s -> 'row');
    exception when others then
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object('row', s -> 'row', 'code', sqlstate, 'message', sqlerrm));
    end;
  end loop;

  with del as (
    delete from public.groups g
     where g.id = any (v_created)
       and not exists (select 1 from public.students st
                        where st.institution_id = g.institution_id and st.group_id = g.id)
    returning g.id
  )
  select coalesce(array_agg(id), '{}') into v_removed from del;

  return jsonb_build_object(
    'added', v_added,
    'failed', v_failed,
    'groups', to_jsonb(array(select c from unnest(v_created) c where c <> all (v_removed))));
end;
$$;

-- -----------------------------------------------------------------------------
-- Снимок кабинета: studentFunding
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
