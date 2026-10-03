-- =============================================================================
-- Справочники админки: группы (куратор, староста), аудитории (корпус, тип),
-- учебный план (часы, кредиты). Изменения попадают в «Последние действия».
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Группы: куратор — преподаватель, староста — студент этой же группы
-- -----------------------------------------------------------------------------
alter table public.groups
  add column curator_id text references public.teachers (id) on delete set null,
  add column headman_id text references public.students (id) on delete set null;

create index on public.groups (curator_id);
create index on public.groups (headman_id);

create function public.validate_group_headman()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.headman_id is not null and not exists (
    select 1 from public.students
    where id = new.headman_id and group_id = new.id
  ) then
    raise exception 'Староста должен быть студентом группы %', new.id;
  end if;
  return new;
end;
$$;

create trigger groups_validate_headman
  before insert or update of headman_id on public.groups
  for each row execute function public.validate_group_headman();

-- Студента перевели в другую группу — он больше не староста прежней
create function public.clear_moved_headman()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.groups set headman_id = null
  where headman_id = new.id and id <> new.group_id;
  return new;
end;
$$;

create trigger students_clear_moved_headman
  after update of group_id on public.students
  for each row execute function public.clear_moved_headman();

-- -----------------------------------------------------------------------------
-- Аудитории: корпус и тип
-- -----------------------------------------------------------------------------
create type public.room_type as enum ('lecture', 'computer_lab', 'gym');

alter table public.rooms
  add column building text not null default 'Главный корпус',
  add column type public.room_type not null default 'lecture';

update public.rooms set type = 'gym' where name ilike '%спортзал%';

-- -----------------------------------------------------------------------------
-- Учебный план: часы и кредиты дисциплины в плане группы на семестр
-- (1 кредит ECTS = 30 академических часов)
-- -----------------------------------------------------------------------------
alter table public.curriculum
  add column credits smallint check (credits between 1 and 15),
  add column hours smallint check (hours between 1 and 900);

update public.curriculum c
   set credits = s.credits, hours = s.credits * 30
  from public.subjects s
 where s.id = c.subject_id;

alter table public.curriculum
  alter column credits set not null,
  alter column hours set not null;

-- -----------------------------------------------------------------------------
-- Аудит
-- -----------------------------------------------------------------------------
create trigger audit after insert or update or delete on public.groups
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.rooms
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.curriculum
  for each row execute function public.write_audit_log();
