-- =============================================================================
-- BLK_WEB (Blvck.App) — начальная схема
--
-- Роли: admin — всё; teacher — свои группы/дисциплины/пары; student — только своё.
-- Справочники (группы, аудитории, дисциплины), расписание и список
-- преподавателей видны всем вошедшим пользователям.
--
-- Идентификаторы: коды из текущих демо-данных остаются первичными ключами
-- справочников и людей ("CS-2401", "402", "algo", "ST-24002", "T-001"),
-- у событийных таблиц — uuid.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Перечисления
-- -----------------------------------------------------------------------------
create type public.user_role as enum ('admin', 'teacher', 'student');
create type public.student_status as enum ('active', 'academic_leave', 'expelled');
create type public.teacher_status as enum ('active', 'on_leave', 'inactive');
create type public.lesson_type as enum ('lecture', 'practice', 'lab');
create type public.material_category as enum ('syllabus', 'lecture', 'lab');
create type public.submission_status as enum ('submitted', 'graded', 'returned');
create type public.test_status as enum ('draft', 'active', 'finished');
create type public.notification_type as enum ('info', 'important', 'urgent');
create type public.notification_audience as enum ('all_students', 'teachers', 'group');
create type public.notification_status as enum ('sent', 'delivered');
create type public.dean_request_type as enum ('enrollment_certificate', 'transcript');
create type public.dean_request_format as enum ('electronic', 'paper');
create type public.dean_request_status as enum ('processing', 'ready', 'rejected');

-- -----------------------------------------------------------------------------
-- Люди и справочники
-- -----------------------------------------------------------------------------

-- Учётная запись (1:1 с auth.users). Роль назначает только админ.
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'student',
  full_name text not null default '',
  email text,
  phone text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.groups (
  id text primary key check (id ~ '^[A-Z]{2,4}-\d{4}$'),
  course smallint not null check (course between 1 and 6),
  program text not null,
  created_at timestamptz not null default now()
);

create table public.rooms (
  id text primary key,
  name text not null,
  capacity smallint not null check (capacity > 0)
);

create table public.subjects (
  id text primary key,
  name text not null unique,
  credits smallint not null check (credits between 1 and 15)
);

-- Академическая запись студента. Учётка (profile) может появиться позже.
-- Курс берётся из группы — отдельного поля нет.
create table public.students (
  id text primary key,
  profile_id uuid unique references public.profiles (id) on delete set null,
  full_name text not null,
  email text not null unique,
  group_id text not null references public.groups (id) on update cascade,
  status public.student_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.teachers (
  id text primary key,
  profile_id uuid unique references public.profiles (id) on delete set null,
  full_name text not null,
  email text not null unique,
  phone text,
  department text not null,
  position text not null,
  status public.teacher_status not null default 'active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Какие дисциплины может вести преподаватель (компетенции, из Teacher.subjectIds).
create table public.teacher_subjects (
  teacher_id text not null references public.teachers (id) on delete cascade,
  subject_id text not null references public.subjects (id) on delete cascade,
  primary key (teacher_id, subject_id)
);

-- Учебный план: группа изучает дисциплину в семестре, ведущий преподаватель.
create table public.curriculum (
  id uuid primary key default gen_random_uuid(),
  group_id text not null references public.groups (id) on update cascade on delete cascade,
  subject_id text not null references public.subjects (id),
  teacher_id text references public.teachers (id) on delete set null,
  semester smallint not null default 1 check (semester between 1 and 12),
  unique (group_id, subject_id, semester)
);

-- -----------------------------------------------------------------------------
-- Расписание, оценки, посещаемость
-- -----------------------------------------------------------------------------

-- Недельное расписание. Конфликты (группа/преподаватель/аудитория в одно
-- время) запрещены уникальными индексами — как lessonConflicts() в приложении.
create table public.lessons (
  id uuid primary key default gen_random_uuid(),
  day smallint not null check (day between 0 and 5),   -- 0 = Пн … 5 = Сб
  slot smallint not null check (slot between 0 and 5),  -- индекс пары в SLOTS
  group_id text not null references public.groups (id) on update cascade on delete cascade,
  subject_id text not null references public.subjects (id),
  teacher_id text not null references public.teachers (id),
  room_id text not null references public.rooms (id),
  type public.lesson_type not null,
  unique (day, slot, group_id),
  unique (day, slot, teacher_id),
  unique (day, slot, room_id)
);

create table public.grades (
  id uuid primary key default gen_random_uuid(),
  student_id text not null references public.students (id) on delete cascade,
  subject_id text not null references public.subjects (id),
  semester smallint not null default 1 check (semester between 1 and 12),
  rk1 smallint check (rk1 between 0 and 100),
  rk2 smallint check (rk2 between 0 and 100),
  exam smallint check (exam between 0 and 100),
  -- Итог = 30% РК1 + 30% РК2 + 40% экзамен (как finalScore() в приложении)
  final smallint generated always as (
    round(rk1 * 0.3 + rk2 * 0.3 + exam * 0.4)::smallint
  ) stored,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (student_id, subject_id, semester)
);

create table public.attendance (
  lesson_id uuid not null references public.lessons (id) on delete cascade,
  date date not null,
  student_id text not null references public.students (id) on delete cascade,
  present boolean not null,
  score smallint check (score between 0 and 100),
  marked_by uuid references public.profiles (id) on delete set null,
  marked_at timestamptz not null default now(),
  primary key (lesson_id, date, student_id)
  -- Дата: не в будущем и совпадает с днём недели пары — триггер attendance_validate_date
);

-- -----------------------------------------------------------------------------
-- Задания, материалы, сдачи
-- -----------------------------------------------------------------------------
create table public.assignments (
  id uuid primary key default gen_random_uuid(),
  subject_id text not null references public.subjects (id),
  group_id text not null references public.groups (id) on update cascade on delete cascade,
  teacher_id text not null references public.teachers (id),
  title text not null check (length(trim(title)) > 0),
  description text,
  deadline timestamptz not null,
  created_at timestamptz not null default now()
);

-- Файлы — в Supabase Storage (бакеты заведём отдельной миграцией), здесь метаданные.
create table public.materials (
  id uuid primary key default gen_random_uuid(),
  teacher_id text not null references public.teachers (id) on delete cascade,
  subject_id text references public.subjects (id),
  group_id text references public.groups (id) on update cascade on delete cascade, -- null = все группы преподавателя
  category public.material_category not null,
  name text not null,
  storage_path text not null,
  size_bytes bigint not null check (size_bytes between 0 and 26214400), -- до 25 МБ
  created_at timestamptz not null default now()
);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references public.assignments (id) on delete cascade,
  student_id text not null references public.students (id) on delete cascade,
  file_name text not null,
  storage_path text not null,
  size_bytes bigint not null check (size_bytes between 0 and 20971520), -- до 20 МБ
  status public.submission_status not null default 'submitted',
  grade smallint check (grade between 0 and 100),
  feedback text,
  submitted_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (assignment_id, student_id),
  check (status <> 'graded' or grade is not null),
  check (status <> 'returned' or coalesce(length(trim(feedback)), 0) > 0)
);

-- -----------------------------------------------------------------------------
-- Тесты
-- -----------------------------------------------------------------------------
create table public.tests (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) > 0),
  subject_id text not null references public.subjects (id),
  group_id text not null references public.groups (id) on update cascade on delete cascade,
  teacher_id text not null references public.teachers (id),
  time_limit_min smallint not null check (time_limit_min between 1 and 180),
  status public.test_status not null default 'draft',
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);

-- Вопросы видны студентам; правильные ответы лежат отдельно (test_question_keys).
create table public.test_questions (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests (id) on delete cascade,
  position smallint not null,
  text text not null check (length(trim(text)) > 0),
  options jsonb not null check (
    jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6
  ),
  unique (test_id, position)
);

-- Ключи ответов: студент их не читает, балл считает функция submit_test().
create table public.test_question_keys (
  question_id uuid primary key references public.test_questions (id) on delete cascade,
  correct_options smallint[] not null check (cardinality(correct_options) > 0)
);

create table public.test_results (
  id uuid primary key default gen_random_uuid(),
  test_id uuid not null references public.tests (id) on delete cascade,
  student_id text not null references public.students (id) on delete cascade,
  answers jsonb not null default '{}'::jsonb, -- { question_id: [варианты] }
  correct_count smallint not null,
  total smallint not null,
  score smallint not null check (score between 0 and 100),
  timed_out boolean not null default false,
  submitted_at timestamptz not null default now(),
  unique (test_id, student_id)
);

-- -----------------------------------------------------------------------------
-- Оповещения
-- -----------------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 80),
  message text not null check (length(message) between 1 and 500),
  type public.notification_type not null default 'info',
  audience public.notification_audience not null,
  group_id text references public.groups (id) on update cascade on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  status public.notification_status not null default 'sent',
  created_at timestamptz not null default now(),
  check ((audience = 'group') = (group_id is not null))
);

create table public.notification_reads (
  notification_id uuid not null references public.notifications (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (notification_id, profile_id)
);

-- -----------------------------------------------------------------------------
-- Цифровой деканат
-- -----------------------------------------------------------------------------
create table public.dean_requests (
  id bigint generated always as identity primary key, -- отображается как «R-1043»
  student_id text not null references public.students (id) on delete cascade,
  type public.dean_request_type not null,
  purpose text not null check (length(trim(purpose)) > 0),
  language text not null check (language in ('ru', 'kk', 'en')),
  format public.dean_request_format not null,
  status public.dean_request_status not null default 'processing',
  processed_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  ready_at timestamptz
);

-- -----------------------------------------------------------------------------
-- Журнал аудита (пишется только триггерами)
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid, -- auth.uid(); null — сервисный ключ / миграция
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  table_name text not null,
  record_id text,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Индексы (внешние ключи и поля из политик RLS)
-- -----------------------------------------------------------------------------
create index on public.students (group_id);
create index on public.curriculum (teacher_id);
create index on public.lessons (group_id);
create index on public.lessons (teacher_id);
create index on public.grades (subject_id);
create index on public.attendance (student_id);
create index on public.attendance (date);
create index on public.assignments (group_id);
create index on public.assignments (teacher_id);
create index on public.materials (teacher_id);
create index on public.materials (group_id);
create index on public.submissions (student_id);
create index on public.tests (group_id);
create index on public.tests (teacher_id);
create index on public.test_results (student_id);
create index on public.notifications (group_id);
create index on public.notification_reads (profile_id);
create index on public.dean_requests (student_id);
create index on public.audit_log (table_name, record_id);
create index on public.audit_log (created_at desc);

-- =============================================================================
-- Функции-помощники для RLS (security definer: читают таблицы в обход RLS,
-- иначе политики зациклились бы друг на друге)
-- =============================================================================
create function public.app_role()
returns public.user_role
language sql stable security definer set search_path = ''
as $$ select role from public.profiles where id = auth.uid() $$;

create function public.is_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$ select coalesce(public.app_role() = 'admin', false) $$;

create function public.current_student_id()
returns text
language sql stable security definer set search_path = ''
as $$ select id from public.students where profile_id = auth.uid() $$;

create function public.current_teacher_id()
returns text
language sql stable security definer set search_path = ''
as $$ select id from public.teachers where profile_id = auth.uid() $$;

create function public.current_student_group()
returns text
language sql stable security definer set search_path = ''
as $$ select group_id from public.students where profile_id = auth.uid() $$;

-- «Свои группы» преподавателя: есть пары в расписании или он ведущий по учебному плану.
create function public.teaches_group(p_group_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.lessons
    where group_id = p_group_id and teacher_id = public.current_teacher_id()
  ) or exists (
    select 1 from public.curriculum
    where group_id = p_group_id and teacher_id = public.current_teacher_id()
  )
$$;

-- Преподаватель ведёт эту дисциплину у этой группы.
create function public.teaches_subject(p_group_id text, p_subject_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.lessons
    where group_id = p_group_id and subject_id = p_subject_id
      and teacher_id = public.current_teacher_id()
  ) or exists (
    select 1 from public.curriculum
    where group_id = p_group_id and subject_id = p_subject_id
      and teacher_id = public.current_teacher_id()
  )
$$;

create function public.student_group(p_student_id text)
returns text
language sql stable security definer set search_path = ''
as $$ select group_id from public.students where id = p_student_id $$;

-- =============================================================================
-- Триггеры
-- =============================================================================

-- Новый пользователь Auth → профиль. Роль всегда 'student':
-- из raw_user_meta_data берём только имя, роль назначает админ.
create function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Сменить роль может только админ (или сервисный ключ без auth.uid()).
create function public.protect_profile_role()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.role is distinct from old.role
     and auth.uid() is not null and not public.is_admin() then
    raise exception 'Только администратор может менять роль пользователя';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_role
  before update on public.profiles
  for each row execute function public.protect_profile_role();

create function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.students
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.teachers
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.grades
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.submissions
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.dean_requests
  for each row execute function public.set_updated_at();

-- Посещаемость: нельзя отметить будущую пару (по времени Алматы, UTC+5,
-- а не UTC сервера) и дата должна совпадать с днём недели занятия.
create function public.validate_attendance_date()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_day smallint;
begin
  if new.date > (now() at time zone 'Asia/Almaty')::date then
    raise exception 'Нельзя отметить посещаемость будущей пары';
  end if;
  select day into v_day from public.lessons where id = new.lesson_id;
  if v_day is distinct from (extract(isodow from new.date)::smallint - 1) then
    raise exception 'Дата % не совпадает с днём недели занятия', new.date;
  end if;
  return new;
end;
$$;

create trigger attendance_validate_date
  before insert or update on public.attendance
  for each row execute function public.validate_attendance_date();

-- Аудит изменений
create function public.write_audit_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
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

create trigger audit after insert or update or delete on public.profiles
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.students
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.teachers
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.lessons
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.grades
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.submissions
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.tests
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.dean_requests
  for each row execute function public.write_audit_log();

-- =============================================================================
-- Сдача теста: балл считается на сервере по ключам, студент не может его подделать
-- =============================================================================
create function public.submit_test(p_test_id uuid, p_answers jsonb, p_timed_out boolean default false)
returns public.test_results
language plpgsql security definer set search_path = ''
as $$
declare
  v_student text := public.current_student_id();
  v_test public.tests;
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

  insert into public.test_results (test_id, student_id, answers, correct_count, total, score, timed_out)
  values (
    p_test_id, v_student, p_answers, v_correct, v_total,
    case when v_total = 0 then 0 else round(v_correct * 100.0 / v_total) end,
    p_timed_out
  )
  returning * into v_result;

  return v_result;
end;
$$;

revoke execute on function public.submit_test(uuid, jsonb, boolean) from public, anon;
grant execute on function public.submit_test(uuid, jsonb, boolean) to authenticated;

-- =============================================================================
-- Row Level Security
-- Все политики — для роли authenticated; anon не видит ничего.
-- Вызовы функций обёрнуты в (select …), чтобы Postgres считал их один раз на запрос.
-- =============================================================================
alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.rooms enable row level security;
alter table public.subjects enable row level security;
alter table public.students enable row level security;
alter table public.teachers enable row level security;
alter table public.teacher_subjects enable row level security;
alter table public.curriculum enable row level security;
alter table public.lessons enable row level security;
alter table public.grades enable row level security;
alter table public.attendance enable row level security;
alter table public.assignments enable row level security;
alter table public.materials enable row level security;
alter table public.submissions enable row level security;
alter table public.tests enable row level security;
alter table public.test_questions enable row level security;
alter table public.test_question_keys enable row level security;
alter table public.test_results enable row level security;
alter table public.notifications enable row level security;
alter table public.notification_reads enable row level security;
alter table public.dean_requests enable row level security;
alter table public.audit_log enable row level security;

-- ---------- Админ: полный доступ ко всем таблицам (кроме audit_log — только чтение)
do $$
declare t text;
begin
  foreach t in array array[
    'profiles', 'groups', 'rooms', 'subjects', 'students', 'teachers',
    'teacher_subjects', 'curriculum', 'lessons', 'grades', 'attendance',
    'assignments', 'materials', 'submissions', 'tests', 'test_questions',
    'test_question_keys', 'test_results', 'notifications', 'notification_reads',
    'dean_requests'
  ] loop
    execute format(
      'create policy "admin: all" on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))',
      t
    );
  end loop;
end;
$$;

create policy "admin: read audit" on public.audit_log
  for select to authenticated using ((select public.is_admin()));

-- ---------- profiles
create policy "self: read" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "self: update" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ---------- Справочники, расписание, учебный план — читают все вошедшие
create policy "all: read" on public.groups for select to authenticated using (true);
create policy "all: read" on public.rooms for select to authenticated using (true);
create policy "all: read" on public.subjects for select to authenticated using (true);
create policy "all: read" on public.teachers for select to authenticated using (true);
create policy "all: read" on public.teacher_subjects for select to authenticated using (true);
create policy "all: read" on public.curriculum for select to authenticated using (true);
create policy "all: read" on public.lessons for select to authenticated using (true);

-- ---------- students
create policy "student: own record" on public.students
  for select to authenticated using (profile_id = (select auth.uid()));
create policy "teacher: students of own groups" on public.students
  for select to authenticated using (public.teaches_group(group_id));

-- ---------- grades
create policy "student: own grades" on public.grades
  for select to authenticated using (student_id = (select public.current_student_id()));
create policy "teacher: read own subjects" on public.grades
  for select to authenticated
  using (public.teaches_subject(public.student_group(student_id), subject_id));
create policy "teacher: insert own subjects" on public.grades
  for insert to authenticated
  with check (public.teaches_subject(public.student_group(student_id), subject_id));
create policy "teacher: update own subjects" on public.grades
  for update to authenticated
  using (public.teaches_subject(public.student_group(student_id), subject_id))
  with check (public.teaches_subject(public.student_group(student_id), subject_id));

-- ---------- attendance: преподаватель — только свои пары
create policy "student: own attendance" on public.attendance
  for select to authenticated using (student_id = (select public.current_student_id()));
create policy "teacher: own lessons" on public.attendance
  for all to authenticated
  using (exists (
    select 1 from public.lessons l
    where l.id = lesson_id and l.teacher_id = (select public.current_teacher_id())
  ))
  with check (
    marked_by = (select auth.uid())
    and exists (
      select 1 from public.lessons l
      where l.id = lesson_id and l.teacher_id = (select public.current_teacher_id())
        and l.group_id = public.student_group(student_id)
    )
  );

-- ---------- assignments
create policy "student: own group" on public.assignments
  for select to authenticated using (group_id = (select public.current_student_group()));
create policy "teacher: own" on public.assignments
  for all to authenticated
  using (teacher_id = (select public.current_teacher_id()))
  with check (
    teacher_id = (select public.current_teacher_id())
    and public.teaches_subject(group_id, subject_id)
  );

-- ---------- materials
create policy "student: own group" on public.materials
  for select to authenticated
  using (
    group_id = (select public.current_student_group())
    or (
      group_id is null and exists (
        select 1 from public.lessons l
        where l.teacher_id = materials.teacher_id
          and l.group_id = (select public.current_student_group())
      )
    )
  );
create policy "teacher: own" on public.materials
  for all to authenticated
  using (teacher_id = (select public.current_teacher_id()))
  with check (
    teacher_id = (select public.current_teacher_id())
    and (group_id is null or public.teaches_group(group_id))
  );

-- ---------- submissions
create policy "student: read own" on public.submissions
  for select to authenticated using (student_id = (select public.current_student_id()));
create policy "student: submit" on public.submissions
  for insert to authenticated
  with check (
    student_id = (select public.current_student_id())
    and status = 'submitted' and grade is null and reviewed_by is null
    and exists (
      select 1 from public.assignments a
      where a.id = assignment_id and a.group_id = (select public.current_student_group())
    )
  );
-- Пересдача: только пока работа не оценена; оценку студент поставить не может
create policy "student: resubmit" on public.submissions
  for update to authenticated
  using (student_id = (select public.current_student_id()) and status <> 'graded')
  with check (
    student_id = (select public.current_student_id())
    and status = 'submitted' and grade is null and reviewed_by is null
  );
create policy "teacher: review own assignments" on public.submissions
  for select to authenticated
  using (exists (
    select 1 from public.assignments a
    where a.id = assignment_id and a.teacher_id = (select public.current_teacher_id())
  ));
create policy "teacher: grade own assignments" on public.submissions
  for update to authenticated
  using (exists (
    select 1 from public.assignments a
    where a.id = assignment_id and a.teacher_id = (select public.current_teacher_id())
  ))
  with check (
    reviewed_by = (select auth.uid())
    and exists (
      select 1 from public.assignments a
      where a.id = assignment_id and a.teacher_id = (select public.current_teacher_id())
    )
  );

-- ---------- tests / questions / keys / results
create policy "student: own group" on public.tests
  for select to authenticated
  using (group_id = (select public.current_student_group()) and status <> 'draft');
create policy "teacher: own" on public.tests
  for all to authenticated
  using (teacher_id = (select public.current_teacher_id()))
  with check (
    teacher_id = (select public.current_teacher_id())
    and public.teaches_subject(group_id, subject_id)
  );

create policy "student: questions of active tests" on public.test_questions
  for select to authenticated
  using (exists (
    select 1 from public.tests t
    where t.id = test_id and t.status = 'active'
      and t.group_id = (select public.current_student_group())
  ));
create policy "teacher: own tests" on public.test_questions
  for all to authenticated
  using (exists (
    select 1 from public.tests t
    where t.id = test_id and t.teacher_id = (select public.current_teacher_id())
  ))
  with check (exists (
    select 1 from public.tests t
    where t.id = test_id and t.teacher_id = (select public.current_teacher_id())
  ));

-- Ключи — только автору теста (студентам политики нет вовсе)
create policy "teacher: own tests" on public.test_question_keys
  for all to authenticated
  using (exists (
    select 1 from public.test_questions q join public.tests t on t.id = q.test_id
    where q.id = question_id and t.teacher_id = (select public.current_teacher_id())
  ))
  with check (exists (
    select 1 from public.test_questions q join public.tests t on t.id = q.test_id
    where q.id = question_id and t.teacher_id = (select public.current_teacher_id())
  ));

-- Результат студент получает только через submit_test(); вставки напрямую нет
create policy "student: own results" on public.test_results
  for select to authenticated using (student_id = (select public.current_student_id()));
create policy "teacher: results of own tests" on public.test_results
  for select to authenticated
  using (exists (
    select 1 from public.tests t
    where t.id = test_id and t.teacher_id = (select public.current_teacher_id())
  ));

-- ---------- notifications
create policy "recipients: read" on public.notifications
  for select to authenticated
  using (
    author_id = (select auth.uid())
    or (audience = 'all_students' and (select public.current_student_id()) is not null)
    or (audience = 'teachers' and (select public.current_teacher_id()) is not null)
    or (audience = 'group' and (
      group_id = (select public.current_student_group())
      or public.teaches_group(group_id)
    ))
  );
-- Преподаватель может писать только своим группам
create policy "teacher: send to own groups" on public.notifications
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and audience = 'group'
    and public.teaches_group(group_id)
  );

create policy "self: own reads" on public.notification_reads
  for all to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

-- ---------- dean_requests
create policy "student: read own" on public.dean_requests
  for select to authenticated using (student_id = (select public.current_student_id()));
create policy "student: create own" on public.dean_requests
  for insert to authenticated
  with check (
    student_id = (select public.current_student_id())
    and status = 'processing' and processed_by is null
  );
