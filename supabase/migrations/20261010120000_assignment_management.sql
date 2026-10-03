-- =============================================================================
-- BLK_WEB — преподаватель создаёт, меняет и удаляет задания
--
-- Права на сами задания уже есть (политика "teacher: own" на assignments:
-- только свои, только группа × дисциплина, которую ведёт — teaches_subject).
-- Здесь — то, чего не хватало:
--   1. assignments.max_score — максимальный балл (1–100, по умолчанию 100);
--      оценка за сдачу не может быть больше него.
--   2. Сданные работы привязаны к группе и дисциплине задания: после первой
--      сдачи их не сменить, а max_score не опустить ниже выставленных оценок.
--   3. Удаление задания: преподаватель удаляет файлы сдач по своим заданиям
--      в Storage (строки submissions удаляет каскад).
--   4. Аудит изменений заданий (лента админа).
-- =============================================================================

alter table public.assignments
  add column max_score smallint not null default 100
    check (max_score between 1 and 100);

-- ---------- Оценка — не больше максимального балла задания
create function public.submissions_check_max_score()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_max smallint;
begin
  if new.grade is null then
    return new;
  end if;
  select max_score into v_max from public.assignments where id = new.assignment_id;
  if new.grade > v_max then
    raise exception 'Оценка больше максимального балла задания (%)', v_max
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger submissions_check_max_score
  before insert or update of grade, assignment_id on public.submissions
  for each row execute function public.submissions_check_max_score();

-- ---------- Задание со сдачами: группа и дисциплина не меняются
create function public.assignments_protect_submitted()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_top smallint;
begin
  if (new.group_id is distinct from old.group_id
      or new.subject_id is distinct from old.subject_id)
     and exists (select 1 from public.submissions where assignment_id = old.id) then
    raise exception 'По заданию уже есть сданные работы — группу и дисциплину не изменить'
      using errcode = 'check_violation';
  end if;
  if new.max_score < old.max_score then
    select max(grade) into v_top from public.submissions where assignment_id = old.id;
    if v_top > new.max_score then
      raise exception 'Уже выставлена оценка % — максимальный балл не может быть меньше', v_top
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger assignments_protect_submitted
  before update of group_id, subject_id, max_score on public.assignments
  for each row execute function public.assignments_protect_submitted();

-- ---------- Storage: файлы сдач по своему заданию удаляет и преподаватель
-- Путь сдачи — {assignment_id}/{student_id}/{uuid}.{ext}
create policy "submissions: teacher deletes own assignments" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'submissions'
    and exists (
      select 1 from public.assignments a
      where a.id::text = (storage.foldername(name))[1]
        and a.teacher_id = (select public.current_teacher_id())
    )
  );

-- ---------- Аудит
create trigger audit after insert or update or delete on public.assignments
  for each row execute function public.write_audit_log();
