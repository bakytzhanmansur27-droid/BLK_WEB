-- =============================================================================
-- Модули курса вместо отдельных «Материалов» и «Заданий».
--
--   * public.modules — модуль преподавателя у одной группы по одной дисциплине:
--     название, описание, контрольная точка (rk1 / rk2 / null), порядок
--     (position, ↑↓ — move_module), «скрыт» (hidden). Студент видит только
--     нескрытые модули своей группы (module_visible(), my_visible_modules());
--   * внутри модуля: файлы (materials.module_id), видео YouTube
--     (public.module_videos) и задания (assignments.module_id, обязателен;
--     группу и дисциплину задания и его ТЗ берёт из модуля триггер);
--   * «Общее» — материалы «для всех групп» (group_id null): без модуля, как раньше;
--   * сдача — файл и/или текст (submissions.answer, файл необязателен);
--   * хранилище: квота учреждения institutions.storage_quota_mb (600 МБ),
--     предел файла — бакеты (материал 15 МБ, сдача 5 МБ = FILE_MAX_MB);
--     занятое место — dev_institutions();
--   * копирование модуля в другую свою группу — copy_module() (копия скрыта,
--     файлы — новые записи на те же объекты Storage, места не занимают);
--   * перенос: задания и материалы групп — в модуль «Материалы курса» на
--     каждого преподавателя × группу × дисциплину; данные, журнал и
--     уведомления не меняются.
--
-- ПОРЯДОК ВЫКАТА: эта миграция — до деплоя кода (новый клиент читает modules,
-- module_videos, submissions.answer). Старый клиент работает: задание или
-- материал группы без модуля триггер кладёт в первый нескрытый модуль
-- преподавателя по этой группе и дисциплине (нет — создаёт «Материалы курса»);
-- сдачи старого клиента — с файлом, как раньше. Файлы больше 15 / 5 МБ
-- Storage после миграции не примет.
-- Проверки: db:verify-seed (перенос на копии базы со старой схемой, старый
-- клиент), разделы modules / tenants / security в scripts/rls-test.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Квота хранилища учреждения
-- -----------------------------------------------------------------------------
alter table public.institutions
  add column storage_quota_mb integer not null default 600
    constraint institutions_storage_quota_mb_check check (storage_quota_mb between 1 and 1048576);

-- Предел файла — бакеты (= FILE_MAX_MB в lib/data/files.ts); строки таблиц
-- оставляют прежний потолок (25 / 20 МБ) — старые файлы больше нового предела
update storage.buckets set file_size_limit = 15728640 where id = 'materials';     -- 15 МБ
update storage.buckets set file_size_limit = 5242880 where id = 'submissions';    -- 5 МБ

-- -----------------------------------------------------------------------------
-- 2. Модули
-- -----------------------------------------------------------------------------
create table public.modules (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  teacher_id text not null,
  group_id text not null,
  subject_id text not null,
  -- Правила — moduleErrors() в lib/data/modules.ts
  title text not null constraint modules_title_format check (
    char_length(btrim(title)) between 1 and 200 and title !~ '[[:cntrl:]]'
  ),
  description text not null default ''
    constraint modules_description_length check (char_length(description) <= 2000),
  -- Контрольная точка: задания модуля — подсказка к РК1 / РК2 в ведомости
  checkpoint text constraint modules_checkpoint_check check (checkpoint in ('rk1', 'rk2')),
  -- Порядок у преподавателя в группе × дисциплине; новый — в конец (modules_guard)
  position integer not null,
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint modules_institution_id_id_key unique (institution_id, id),
  constraint modules_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id),
  constraint modules_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  constraint modules_subject_id_fkey foreign key (institution_id, subject_id)
    references public.subjects (institution_id, id)
);
create index modules_group_subject_idx on public.modules (institution_id, group_id, subject_id);
create index modules_teacher_id_idx on public.modules (institution_id, teacher_id);

alter table public.modules enable row level security;
revoke all on public.modules from anon;

create policy "admin: all" on public.modules
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

-- Модуль — только своей дисциплины у своей группы (как задания)
create policy "teacher: own" on public.modules
  for all to authenticated
  using (teacher_id = (select public.current_teacher_id()))
  with check (
    teacher_id = (select public.current_teacher_id())
    and public.teaches_subject(group_id, subject_id)
  );

create policy "student: visible" on public.modules
  for select to authenticated
  using (
    (select public.current_student_id()) is not null
    and group_id = (select public.current_student_group())
    and not hidden
  );

create policy "institution: own" on public.modules
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.modules
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Новый модуль — в конец; группа, дисциплина и автор не меняются
-- (кроме каскада переименования группы)
create function public.modules_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.position is null then
      select coalesce(max(position), 0) + 1 into new.position
        from public.modules
       where institution_id = new.institution_id and teacher_id = new.teacher_id
         and group_id = new.group_id and subject_id = new.subject_id;
    end if;
    return new;
  end if;
  if new.group_id is distinct from old.group_id
     and public.group_renamed(old.institution_id, old.group_id) then
    return new;
  end if;
  if new.teacher_id is distinct from old.teacher_id
     or new.group_id is distinct from old.group_id
     or new.subject_id is distinct from old.subject_id then
    raise exception 'Модуль привязан к группе и дисциплине — их не изменить';
  end if;
  return new;
end;
$$;
create trigger modules_guard before insert or update on public.modules
  for each row execute function public.modules_guard();
create trigger set_updated_at before update on public.modules
  for each row execute function public.set_updated_at();

-- Модули, которые видит вошедший студент: своя группа, не скрыт. Множество —
-- один раз за запрос ((select …) в политиках), строка — поиском в нём
create function public.my_visible_modules()
returns setof uuid
language sql stable security definer set search_path = ''
as $$
  select m.id from public.modules m
   where m.institution_id = (select public.current_institution())
     and m.group_id = (select public.current_student_group())
     and not m.hidden
$$;

-- Видит ли вошедший модуль: админ учреждения, автор, студент группы (не скрыт)
create function public.module_visible(p_module uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.modules m
     where m.id = p_module
       and m.institution_id = (select public.current_institution())
       and ((select public.is_admin())
            or m.teacher_id = (select public.current_teacher_id())
            or (not m.hidden and m.group_id = (select public.current_student_group())))
  )
$$;
revoke execute on function public.my_visible_modules() from public, anon;
revoke execute on function public.module_visible(uuid) from public, anon;
grant execute on function public.my_visible_modules() to authenticated;
grant execute on function public.module_visible(uuid) to authenticated;

-- Модуль для задания / материала группы без модуля (старый клиент, seed):
-- первый нескрытый модуль преподавателя по группе × дисциплине, иначе —
-- новый «Материалы курса». Только для триггеров (учреждение — параметром).
create function public.default_module(p_inst uuid, p_teacher text, p_group text, p_subject text)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v uuid;
begin
  select id into v from public.modules
   where institution_id = p_inst and teacher_id = p_teacher
     and group_id = p_group and subject_id = p_subject
   order by hidden, position, created_at, id
   limit 1;
  if v is null then
    insert into public.modules (institution_id, teacher_id, group_id, subject_id, title)
    values (p_inst, p_teacher, p_group, p_subject, 'Материалы курса')
    returning id into v;
  end if;
  return v;
end;
$$;
revoke execute on function public.default_module(uuid, text, text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Видео YouTube в модуле
-- -----------------------------------------------------------------------------
create table public.module_videos (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  module_id uuid not null,
  teacher_id text not null,
  title text not null constraint module_videos_title_format check (
    char_length(btrim(title)) between 1 and 200 and title !~ '[[:cntrl:]]'
  ),
  -- id ролика (11 символов) — youtubeId() в lib/data/modules.ts
  youtube_id text not null constraint module_videos_youtube_id_format
    check (youtube_id ~ '^[A-Za-z0-9_-]{11}$'),
  created_at timestamptz not null default now(),
  constraint module_videos_institution_id_id_key unique (institution_id, id),
  constraint module_videos_module_id_fkey foreign key (institution_id, module_id)
    references public.modules (institution_id, id) on delete cascade,
  constraint module_videos_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id)
);
create index module_videos_module_id_idx on public.module_videos (institution_id, module_id);

alter table public.module_videos enable row level security;
revoke all on public.module_videos from anon;

create policy "admin: all" on public.module_videos
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "teacher: own" on public.module_videos
  for all to authenticated
  using (teacher_id = (select public.current_teacher_id()))
  with check (teacher_id = (select public.current_teacher_id()));

create policy "student: visible modules" on public.module_videos
  for select to authenticated
  using (module_id in (select public.my_visible_modules()));

create policy "institution: own" on public.module_videos
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.module_videos
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Видео — только в свой модуль
create function public.module_videos_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.modules
                  where institution_id = new.institution_id and id = new.module_id
                    and teacher_id = new.teacher_id) then
    raise exception 'Видео можно добавить только в свой модуль';
  end if;
  return new;
end;
$$;
create trigger module_videos_guard before insert or update on public.module_videos
  for each row execute function public.module_videos_guard();

-- -----------------------------------------------------------------------------
-- 4. Материалы: файл модуля (module_id) или «Общее» (без группы и модуля)
-- -----------------------------------------------------------------------------
alter table public.materials add column module_id uuid;
alter table public.materials
  add constraint materials_module_id_fkey foreign key (institution_id, module_id)
    references public.modules (institution_id, id) on delete cascade;
create index materials_module_id_idx on public.materials (institution_id, module_id);

-- ТЗ задания — модуль, группа и дисциплина задания; файл модуля — его
-- группа и дисциплина; файл группы без модуля (старый клиент) — модуль
-- по умолчанию (default_module)
create or replace function public.materials_sync_assignment()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.assignments;
  v_module public.modules;
begin
  if tg_op = 'UPDATE' and new.group_id is distinct from old.group_id
     and public.group_renamed(old.institution_id, old.group_id) then
    return new;
  end if;
  if new.assignment_id is not null then
    select * into v_assignment from public.assignments
     where institution_id = new.institution_id and id = new.assignment_id;
    if v_assignment.teacher_id is distinct from new.teacher_id then
      raise exception 'Материал можно прикрепить только к своему заданию';
    end if;
    new.group_id := v_assignment.group_id;
    new.subject_id := v_assignment.subject_id;
    new.module_id := v_assignment.module_id;
    return new;
  end if;
  if new.module_id is not null then
    select * into v_module from public.modules
     where institution_id = new.institution_id and id = new.module_id;
    if v_module.teacher_id is distinct from new.teacher_id then
      raise exception 'Файл можно добавить только в свой модуль';
    end if;
    new.group_id := v_module.group_id;
    new.subject_id := v_module.subject_id;
    return new;
  end if;
  if new.subject_id is null then
    new.subject_id := (
      select l.subject_id from public.lessons l
      where l.institution_id = new.institution_id
        and l.teacher_id = new.teacher_id
        and (new.group_id is null or l.group_id = new.group_id)
      group by l.subject_id
      order by count(*) desc, l.subject_id
      limit 1
    );
  end if;
  if new.group_id is not null and new.subject_id is not null then
    new.module_id := public.default_module(
      new.institution_id, new.teacher_id, new.group_id, new.subject_id);
  end if;
  return new;
end;
$$;
drop trigger materials_sync_assignment on public.materials;
create trigger materials_sync_assignment
  before insert or update of assignment_id, module_id, group_id, subject_id on public.materials
  for each row execute function public.materials_sync_assignment();

-- Студенту — только файлы нескрытых модулей своей группы (и «Общее», как раньше)
alter policy "student: own group" on public.materials
  using (
    (module_id is null or module_id in (select public.my_visible_modules()))
    and (group_id = (select public.current_student_group())
         or (group_id is null and exists (
               select 1 from public.lessons l
                where l.teacher_id = materials.teacher_id
                  and l.group_id = (select public.current_student_group()))))
  );

-- -----------------------------------------------------------------------------
-- 5. Задания — в модуле
-- -----------------------------------------------------------------------------
alter table public.assignments add column module_id uuid;
alter table public.assignments
  add constraint assignments_module_id_fkey foreign key (institution_id, module_id)
    references public.modules (institution_id, id) on delete cascade;
create index assignments_module_id_idx on public.assignments (institution_id, module_id);

-- Модуль задан — группа и дисциплина из него; нет (старый клиент, seed) или
-- старый клиент сменил группу / дисциплину — модуль по умолчанию
create function public.assignments_sync_module()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_module public.modules;
begin
  if tg_op = 'UPDATE' and new.group_id is distinct from old.group_id
     and public.group_renamed(old.institution_id, old.group_id) then
    return new;
  end if;
  if new.module_id is not null
     and (tg_op = 'INSERT'
          or new.module_id is distinct from old.module_id
          or (new.group_id is not distinct from old.group_id
              and new.subject_id is not distinct from old.subject_id)) then
    select * into v_module from public.modules
     where institution_id = new.institution_id and id = new.module_id;
    if v_module.id is null or v_module.teacher_id is distinct from new.teacher_id then
      raise exception 'Задание можно добавить только в свой модуль';
    end if;
    new.group_id := v_module.group_id;
    new.subject_id := v_module.subject_id;
  else
    new.module_id := public.default_module(
      new.institution_id, new.teacher_id, new.group_id, new.subject_id);
  end if;
  -- Перенос в модуль другой группы / дисциплины — как assignments_protect_submitted
  -- (тот срабатывает только на group_id / subject_id в UPDATE … SET)
  if tg_op = 'UPDATE'
     and (new.group_id is distinct from old.group_id or new.subject_id is distinct from old.subject_id)
     and exists (select 1 from public.submissions
                  where institution_id = old.institution_id and assignment_id = old.id) then
    raise exception 'По заданию уже есть сданные работы — группу и дисциплину не изменить'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger assignments_sync_module
  before insert or update of module_id, group_id, subject_id on public.assignments
  for each row execute function public.assignments_sync_module();

-- ТЗ задания следуют за ним (модуль, группа, дисциплина — materials_sync_assignment)
create function public.assignments_move_materials()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.group_id is distinct from old.group_id
     and public.group_renamed(old.institution_id, old.group_id) then
    return null;
  end if;
  update public.materials set assignment_id = assignment_id
   where institution_id = new.institution_id and assignment_id = new.id;
  return null;
end;
$$;
create trigger assignments_move_materials
  after update of module_id, group_id, subject_id on public.assignments
  for each row
  when (old.module_id is distinct from new.module_id
        or old.group_id is distinct from new.group_id
        or old.subject_id is distinct from new.subject_id)
  execute function public.assignments_move_materials();

alter policy "student: own group" on public.assignments
  using (
    group_id = (select public.current_student_group())
    and module_id in (select public.my_visible_modules())
  );

-- -----------------------------------------------------------------------------
-- 6. Сдача — файл и/или текст
-- -----------------------------------------------------------------------------
alter table public.submissions
  add column answer text constraint submissions_answer_length check (char_length(answer) <= 5000),
  alter column file_name drop not null,
  alter column storage_path drop not null,
  alter column size_bytes drop not null,
  add constraint submissions_file_complete check (
    (file_name is null) = (storage_path is null) and (storage_path is null) = (size_bytes is null)
  ),
  add constraint submissions_not_empty check (
    storage_path is not null or char_length(btrim(coalesce(answer, ''))) > 0
  );

create or replace function public.submissions_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_path text[] := string_to_array(new.storage_path, '/');
begin
  -- Сервисный ключ, миграции, seed и админ — без ограничений
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if public.current_student_id() is not null then
    if tg_op = 'UPDATE'
       and (new.assignment_id is distinct from old.assignment_id
            or new.student_id is distinct from old.student_id) then
      raise exception 'Сдачу нельзя перенести в другое задание'
        using errcode = 'check_violation';
    end if;
    -- Скрытый модуль — задание студенту недоступно (и пересдача тоже)
    if not exists (select 1 from public.assignments a
                    where a.institution_id = new.institution_id and a.id = new.assignment_id
                      and public.module_visible(a.module_id)) then
      raise exception 'Задание недоступно';
    end if;
    if new.storage_path is not null
       and (coalesce(array_length(v_path, 1), 0) <> 3
            or v_path[1] <> new.assignment_id::text
            or v_path[2] <> new.student_id
            or v_path[3] = '') then
      raise exception 'Файл сдачи должен лежать в папке своего задания'
        using errcode = 'check_violation';
    end if;
    new.submitted_at := now();
    new.feedback := null;
    new.reviewed_at := null;
    return new;
  end if;

  -- Преподаватель проверяет: файл, текст, дата и автор сдачи — как были
  if tg_op = 'UPDATE' then
    new.assignment_id := old.assignment_id;
    new.student_id := old.student_id;
    new.file_name := old.file_name;
    new.storage_path := old.storage_path;
    new.size_bytes := old.size_bytes;
    new.answer := old.answer;
    new.submitted_at := old.submitted_at;
    new.reviewed_at := now();
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Квота хранилища: материалы (один объект — один раз) + сдачи
-- -----------------------------------------------------------------------------
create function public.storage_used(p_inst uuid)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce((select sum(size_bytes)
                     from (select distinct on (storage_path) size_bytes
                             from public.materials
                            where institution_id = p_inst
                            order by storage_path) m), 0)
       + coalesce((select sum(size_bytes) from public.submissions
                    where institution_id = p_inst and storage_path is not null), 0)
$$;
revoke execute on function public.storage_used(uuid) from public, anon, authenticated;

-- Новый файл не помещается в квоту — запись не принимается (файл в Storage
-- клиент удаляет сам). Сервисный ключ, миграции и seed — без проверки
create function public.storage_limits()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_quota bigint;
  v_used bigint;
begin
  if auth.uid() is null or new.storage_path is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.storage_path is not distinct from old.storage_path then
    return new;
  end if;
  -- Ещё одна запись на уже загруженный файл (копия модуля, ТЗ из загруженных)
  if tg_table_name = 'materials' and exists (
       select 1 from public.materials
        where institution_id = new.institution_id and storage_path = new.storage_path
          and id <> new.id) then
    return new;
  end if;
  select storage_quota_mb::bigint * 1024 * 1024 into v_quota
    from public.institutions where id = new.institution_id;
  v_used := public.storage_used(new.institution_id)
    - case when tg_op = 'UPDATE' then coalesce(old.size_bytes, 0) else 0 end;
  if v_used + new.size_bytes > v_quota then
    raise exception 'Хранилище учреждения заполнено (занято % из % МБ) — удалите ненужные файлы или обратитесь к администратору',
      ceil(v_used / 1048576.0), v_quota / 1048576;
  end if;
  return new;
end;
$$;
create trigger storage_limits before insert or update of storage_path, size_bytes on public.materials
  for each row execute function public.storage_limits();
create trigger storage_limits before insert or update of storage_path, size_bytes on public.submissions
  for each row execute function public.storage_limits();

-- -----------------------------------------------------------------------------
-- 8. Перенос: «Материалы курса» на преподавателя × группу × дисциплину.
--    Задания и материалы — без триггеров (журнал, updated_at, уведомления)
-- -----------------------------------------------------------------------------
insert into public.modules (institution_id, teacher_id, group_id, subject_id, title, position, created_at)
select institution_id, teacher_id, group_id, subject_id, 'Материалы курса', 1, min(created_at)
  from (select institution_id, teacher_id, group_id, subject_id, created_at
          from public.assignments
        union all
        select institution_id, teacher_id, group_id, subject_id, created_at
          from public.materials
         where assignment_id is null and group_id is not null and subject_id is not null) x
 group by institution_id, teacher_id, group_id, subject_id;

alter table public.assignments disable trigger user;
update public.assignments a
   set module_id = m.id
  from public.modules m
 where m.institution_id = a.institution_id and m.teacher_id = a.teacher_id
   and m.group_id = a.group_id and m.subject_id = a.subject_id;
alter table public.assignments enable trigger user;
alter table public.assignments alter column module_id set not null;

alter table public.materials disable trigger user;
update public.materials mt
   set module_id = a.module_id
  from public.assignments a
 where mt.assignment_id is not null
   and a.institution_id = mt.institution_id and a.id = mt.assignment_id;
update public.materials mt
   set module_id = m.id
  from public.modules m
 where mt.assignment_id is null and mt.group_id is not null
   and m.institution_id = mt.institution_id and m.teacher_id = mt.teacher_id
   and m.group_id = mt.group_id and m.subject_id = mt.subject_id;
alter table public.materials enable trigger user;

-- -----------------------------------------------------------------------------
-- 9. Уведомления: скрытый модуль — без «Новое задание» и напоминаний
-- -----------------------------------------------------------------------------
-- «Новое задание» студентам группы (once — повторно не придёт)
create function public.assignment_notify_students(p_assignment public.assignments)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text := public.subject_name(p_assignment.institution_id, p_assignment.subject_id);
begin
  for v_profile in
    select profile_id from public.students
     where institution_id = p_assignment.institution_id
       and group_id = p_assignment.group_id and status = 'active' and archived_at is null
       and profile_id is not null
  loop
    perform public.notify(
      v_profile, 'assignment_new',
      'Новое задание: ' || v_subject,
      p_assignment.title || ' · сдать до ' || public.notify_when(p_assignment.deadline),
      'assignments',
      jsonb_build_object('assignment_id', p_assignment.id, 'subject_id', p_assignment.subject_id),
      'assignment:' || p_assignment.id, 'once'
    );
  end loop;
end;
$$;
revoke execute on function public.assignment_notify_students(public.assignments) from public, anon, authenticated;

create or replace function public.assignments_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.inbox where ref ->> 'assignment_id' = old.id::text;
    return null;
  end if;
  if exists (select 1 from public.modules
              where institution_id = new.institution_id and id = new.module_id and hidden) then
    return null;
  end if;
  perform public.assignment_notify_students(new);
  return null;
end;
$$;

-- Скрыли модуль — «Новое задание» и напоминания по его заданиям убираются;
-- открыли — «Новое задание» по заданиям, срок которых ещё не прошёл
create function public.modules_visibility_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.assignments;
begin
  if new.hidden then
    delete from public.inbox
     where kind in ('assignment_new', 'deadline')
       and ref ->> 'assignment_id' in (
         select id::text from public.assignments
          where institution_id = new.institution_id and module_id = new.id);
  else
    for v_assignment in
      select * from public.assignments
       where institution_id = new.institution_id and module_id = new.id and deadline > now()
    loop
      perform public.assignment_notify_students(v_assignment);
    end loop;
  end if;
  return null;
end;
$$;
create trigger modules_visibility_notify after update of hidden on public.modules
  for each row when (old.hidden is distinct from new.hidden)
  execute function public.modules_visibility_notify();

create or replace function public.notify_deadlines()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_n int := 0;
  v_client boolean := current_setting('role', true) in ('anon', 'authenticated');
begin
  if v_client and auth.uid() is null then
    return 0;
  end if;
  for v_row in
    select a.id, a.institution_id, a.title, a.deadline, a.subject_id, s.profile_id
      from public.assignments a
      join public.modules m
        on m.institution_id = a.institution_id and m.id = a.module_id and not m.hidden
      join public.students s
        on s.institution_id = a.institution_id and s.group_id = a.group_id
       and s.status = 'active' and s.archived_at is null
       and s.profile_id is not null
     where a.deadline > now() and a.deadline <= now() + interval '24 hours'
       and (not v_client or s.profile_id = auth.uid())
       and not exists (
         select 1 from public.submissions sub
          where sub.assignment_id = a.id and sub.student_id = s.id
            and sub.status <> 'returned'
       )
       and not exists (
         select 1 from public.inbox i
          where i.profile_id = s.profile_id and i.key = 'deadline:' || a.id
       )
  loop
    perform public.notify(
      v_row.profile_id, 'deadline',
      'Сдать до ' || public.notify_when(v_row.deadline) || ': '
        || public.subject_name(v_row.institution_id, v_row.subject_id),
      v_row.title || ' — работа ещё не сдана',
      'assignments',
      jsonb_build_object('assignment_id', v_row.id, 'subject_id', v_row.subject_id),
      'deadline:' || v_row.id, 'once'
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. Журнал: модули и видео; смена порядка (move_module) — без строк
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
      else coalesce(v_new ->> 'id', v_old ->> 'id')
    end,
    v_old,
    v_new,
    coalesce(v_new ->> 'institution_id', v_old ->> 'institution_id')::uuid
  );
  return coalesce(new, old);
end;
$$;

-- После переноса: строки миграции в журнал не попадают
create trigger audit after insert or update or delete on public.modules
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.module_videos
  for each row execute function public.write_audit_log();

-- -----------------------------------------------------------------------------
-- 11. Порядок и копирование (под RLS вошедшего — security invoker)
-- -----------------------------------------------------------------------------
-- Сдвинуть модуль на одну позицию вверх (p_delta < 0) или вниз (> 0) среди
-- модулей преподавателя в той же группе × дисциплине
create function public.move_module(p_module uuid, p_delta integer)
returns void
language plpgsql security invoker set search_path = ''
as $$
declare
  v_src public.modules;
  v_ids uuid[];
  v_i int;
  v_j int;
begin
  select * into v_src from public.modules where id = p_module;
  if v_src.id is null then
    raise exception 'Модуль не найден';
  end if;
  select array_agg(id order by position, created_at, id) into v_ids
    from public.modules
   where institution_id = v_src.institution_id and teacher_id = v_src.teacher_id
     and group_id = v_src.group_id and subject_id = v_src.subject_id;
  v_i := array_position(v_ids, p_module);
  v_j := v_i + sign(p_delta)::int;
  if p_delta = 0 or v_j < 1 or v_j > array_length(v_ids, 1) then
    return;
  end if;
  v_ids[v_i] := v_ids[v_j];
  v_ids[v_j] := p_module;
  update public.modules m
     set position = x.n
    from unnest(v_ids) with ordinality as x (id, n)
   where m.id = x.id and m.position is distinct from x.n::int;
end;
$$;

-- Копия модуля в другую группу той же дисциплины: файлы (новые записи на те же
-- объекты Storage), видео, задания с ТЗ. Копия скрыта — проверить сроки и
-- открыть студентам; прошедший срок — через неделю, 23:59 по Алматы
create function public.copy_module(p_module uuid, p_group text)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_src public.modules;
  v_new uuid;
  v_assignment public.assignments;
  v_new_assignment uuid;
  v_week timestamptz :=
    (((now() at time zone 'Asia/Almaty')::date + 7) + time '23:59') at time zone 'Asia/Almaty';
begin
  select * into v_src from public.modules
   where id = p_module and teacher_id = (select public.current_teacher_id());
  if v_src.id is null then
    raise exception 'Модуль не найден';
  end if;
  if p_group = v_src.group_id then
    raise exception 'Выберите другую группу';
  end if;
  insert into public.modules (teacher_id, group_id, subject_id, title, description, checkpoint, hidden)
  values (v_src.teacher_id, p_group, v_src.subject_id, v_src.title, v_src.description,
          v_src.checkpoint, true)
  returning id into v_new;

  insert into public.module_videos (module_id, teacher_id, title, youtube_id, created_at)
  select v_new, teacher_id, title, youtube_id, created_at
    from public.module_videos where module_id = v_src.id;

  insert into public.materials (teacher_id, module_id, category, name, storage_path, size_bytes, created_at)
  select teacher_id, v_new, category, name, storage_path, size_bytes, created_at
    from public.materials where module_id = v_src.id and assignment_id is null;

  for v_assignment in
    select * from public.assignments where module_id = v_src.id order by deadline, id
  loop
    insert into public.assignments
      (module_id, teacher_id, group_id, subject_id, title, description, deadline, max_score)
    values (v_new, v_assignment.teacher_id, p_group, v_assignment.subject_id,
            v_assignment.title, v_assignment.description,
            case when v_assignment.deadline > now() then v_assignment.deadline else v_week end,
            v_assignment.max_score)
    returning id into v_new_assignment;
    insert into public.materials (teacher_id, assignment_id, category, name, storage_path, size_bytes, created_at)
    select teacher_id, v_new_assignment, category, name, storage_path, size_bytes, created_at
      from public.materials where assignment_id = v_assignment.id;
  end loop;
  return v_new;
end;
$$;
revoke execute on function public.move_module(uuid, integer) from public, anon;
revoke execute on function public.copy_module(uuid, text) from public, anon;
grant execute on function public.move_module(uuid, integer) to authenticated;
grant execute on function public.copy_module(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 12. Панель разработчика: квота и занятое место учреждения
-- -----------------------------------------------------------------------------
create or replace function public.dev_institutions()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform public.require_developer();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', i.id,
             'name', i.name,
             'city', i.city,
             'contact', i.contact,
             'contract_until', i.contract_until,
             'status', i.status,
             'created_at', i.created_at,
             'students', (select count(*) from public.students s
                           where s.institution_id = i.id and s.archived_at is null
                             and s.status = 'active'),
             'teachers', (select count(*) from public.teachers t
                           where t.institution_id = i.id and t.archived_at is null),
             'admins', (select count(*) from public.profiles p
                         where p.institution_id = i.id and p.role = 'admin'),
             'storage_quota_mb', i.storage_quota_mb,
             'storage_used', public.storage_used(i.id)
           ) order by i.created_at), '[]')
      from public.institutions i
  );
end;
$$;

drop function public.dev_save_institution(uuid, text, text, text, date, text);
create function public.dev_save_institution(
  p_id uuid,
  p_name text,
  p_city text default '',
  p_contact text default '',
  p_contract_until date default null,
  p_status text default 'active',
  p_storage_quota_mb integer default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_id uuid;
begin
  perform public.require_developer();
  if length(v_name) not between 1 and 200 then
    raise exception 'Название — от 1 до 200 символов';
  end if;
  if length(btrim(coalesce(p_city, ''))) > 100 then
    raise exception 'Город — до 100 символов';
  end if;
  if length(btrim(coalesce(p_contact, ''))) > 300 then
    raise exception 'Контакт — до 300 символов';
  end if;
  if coalesce(p_status, '') not in ('active', 'suspended') then
    raise exception 'Статус — активно или приостановлено';
  end if;
  if p_storage_quota_mb is not null and p_storage_quota_mb not between 1 and 1048576 then
    raise exception 'Квота хранилища — от 1 до 1048576 МБ';
  end if;

  if p_id is null then
    insert into public.institutions (name, city, contact, contract_until, status, storage_quota_mb)
    values (v_name, btrim(coalesce(p_city, '')), btrim(coalesce(p_contact, '')),
            p_contract_until, p_status, coalesce(p_storage_quota_mb, 600))
    returning id into v_id;
    insert into public.institution_settings (institution_id, name) values (v_id, v_name);
  else
    update public.institutions
       set name = v_name,
           city = btrim(coalesce(p_city, '')),
           contact = btrim(coalesce(p_contact, '')),
           contract_until = p_contract_until,
           status = p_status,
           storage_quota_mb = coalesce(p_storage_quota_mb, storage_quota_mb)
     where id = p_id
     returning id into v_id;
    if v_id is null then
      raise exception 'Учреждение не найдено';
    end if;
  end if;
  return v_id;
end;
$$;
revoke execute on function public.dev_save_institution(uuid, text, text, text, date, text, integer) from public, anon;
grant execute on function public.dev_save_institution(uuid, text, text, text, date, text, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- 13. Realtime и снимок кабинета
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table public.modules, public.module_videos;

-- Снимок кабинета: modules, module_videos, materials.module_id,
-- assignments.module_id, submissions.answer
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
