-- =============================================================================
-- Конфликты расписания: вместо жёстких уникальных индексов — проверка в
-- триггере с возможностью явного подтверждения.
--
-- В одно и то же время (день + пара) конфликтом считается:
--   * преподаватель уже ведёт пару у другой группы;
--   * аудитория уже занята другой группой;
--   * у группы уже есть пара;
--   * в аудитории меньше мест, чем активных студентов в группе.
-- Сохранить такую пару можно только с conflict_ack = true («Всё равно
-- сохранить» в составителе расписания). Проверка та же, что
-- lessonConflictDetails() в lib/data/selectors.ts.
-- =============================================================================

alter table public.lessons
  drop constraint lessons_day_slot_group_id_key,
  drop constraint lessons_day_slot_teacher_id_key,
  drop constraint lessons_day_slot_room_id_key;

create index on public.lessons (day, slot);

-- Пара сохранена, несмотря на конфликт (осознанное решение админа)
alter table public.lessons
  add column conflict_ack boolean not null default false;

-- «Ахметова Гульнара Рустемовна» → «Ахметова Г. Р.» (как shortName() в приложении)
create function public.short_name(p_name text)
returns text
language sql immutable set search_path = ''
as $$
  select string_agg(case when i = 1 then w else left(w, 1) || '.' end, ' ' order by i)
  from unnest(regexp_split_to_array(trim(p_name), '\s+')) with ordinality as x(w, i)
$$;

-- «305» → «ауд. 305», «Спортзал» → «Спортзал» (как formatRoom())
create function public.room_label(p_name text)
returns text
language sql immutable set search_path = ''
as $$ select case when p_name ~ '^\d' then 'ауд. ' || p_name else p_name end $$;

-- Список конфликтов пары с остальным расписанием — теми же словами, что в UI.
create function public.lesson_conflicts(
  p_day smallint,
  p_slot smallint,
  p_group_id text,
  p_teacher_id text,
  p_room_id text,
  p_ignore_id uuid default null
)
returns setof text
language sql stable security invoker set search_path = ''
as $$
  with same_time as (
    select l.group_id, l.teacher_id, l.room_id,
           s.name as subject,
           public.short_name(t.full_name) as teacher,
           public.room_label(r.name) as room,
           r.name as room_name
    from public.lessons l
    join public.subjects s on s.id = l.subject_id
    join public.teachers t on t.id = l.teacher_id
    join public.rooms r on r.id = l.room_id
    where l.day = p_day and l.slot = p_slot
      and l.id is distinct from p_ignore_id
  ),
  me as (
    select (select name from public.rooms where id = p_room_id) as room_name,
           (select capacity from public.rooms where id = p_room_id) as capacity,
           (select count(*) from public.students
             where group_id = p_group_id and status = 'active') as students
  )
  select format('%s в это время ведёт %s у %s, %s', teacher, subject, group_id, room)
    from same_time where teacher_id = p_teacher_id and group_id <> p_group_id
  union all
  select format('Аудитория %s занята: %s у %s (%s)', room_name, subject, group_id, teacher)
    from same_time where room_id = p_room_id and group_id <> p_group_id
  union all
  select format('У %s в это время уже есть пара: %s, %s', group_id, subject, room)
    from same_time where group_id = p_group_id
  union all
  select format('Аудитория %s мала для %s: мест %s, студентов %s', me.room_name, p_group_id, me.capacity, me.students)
    from me where me.capacity < me.students
$$;

create function public.check_lesson_conflicts()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_conflicts text;
begin
  if new.conflict_ack then
    return new;
  end if;
  select string_agg(c, '; ') into v_conflicts
  from public.lesson_conflicts(
    new.day, new.slot, new.group_id, new.teacher_id, new.room_id, new.id
  ) as c;
  if v_conflicts is not null then
    raise exception 'Конфликт расписания: %', v_conflicts
      using hint = 'Сохраните с conflict_ack = true, чтобы подтвердить';
  end if;
  return new;
end;
$$;

create trigger lessons_check_conflicts
  before insert or update of day, slot, group_id, teacher_id, room_id, conflict_ack
  on public.lessons
  for each row execute function public.check_lesson_conflicts();

-- Отметки посещаемости привязаны к дню недели занятия: переносить на
-- другой день пару с отметками нельзя (иначе даты в журнале разойдутся).
create function public.protect_lesson_day()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.day <> old.day
     and exists (select 1 from public.attendance where lesson_id = old.id) then
    raise exception 'У пары есть отметки посещаемости — день недели менять нельзя';
  end if;
  return new;
end;
$$;

-- Имя сортируется раньше lessons_check_conflicts: сначала понятная ошибка про отметки
create trigger lessons_attendance_day
  before update of day on public.lessons
  for each row execute function public.protect_lesson_day();
