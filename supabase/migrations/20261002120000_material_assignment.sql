-- =============================================================================
-- BLK_WEB — материалы к заданиям
--
-- materials.assignment_id: файл ТЗ прикрепляется к заданию (необязательно).
-- Группа и дисциплина материала берутся из задания — студент видит его по
-- существующим политикам RLS (материалы своей группы).
-- =============================================================================

alter table public.materials
  add column assignment_id uuid references public.assignments (id) on delete set null;

create index on public.materials (assignment_id);

-- Задание — только своё; группа и дисциплина — как у задания.
-- Без задания дисциплина — основная у преподавателя для этой группы (по расписанию).
create function public.materials_sync_assignment()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_assignment public.assignments;
begin
  if new.assignment_id is not null then
    select * into v_assignment from public.assignments where id = new.assignment_id;
    if v_assignment.teacher_id is distinct from new.teacher_id then
      raise exception 'Материал можно прикрепить только к своему заданию';
    end if;
    new.group_id := v_assignment.group_id;
    new.subject_id := v_assignment.subject_id;
  elsif new.subject_id is null then
    new.subject_id := (
      select l.subject_id from public.lessons l
      where l.teacher_id = new.teacher_id
        and (new.group_id is null or l.group_id = new.group_id)
      group by l.subject_id
      order by count(*) desc, l.subject_id
      limit 1
    );
  end if;
  return new;
end;
$$;

create trigger materials_sync_assignment
  before insert or update of assignment_id, group_id, subject_id on public.materials
  for each row execute function public.materials_sync_assignment();

-- Уже загруженные материалы без дисциплины
update public.materials m
   set subject_id = (
     select l.subject_id from public.lessons l
     where l.teacher_id = m.teacher_id
       and (m.group_id is null or l.group_id = m.group_id)
     group by l.subject_id
     order by count(*) desc, l.subject_id
     limit 1
   )
 where m.subject_id is null;
