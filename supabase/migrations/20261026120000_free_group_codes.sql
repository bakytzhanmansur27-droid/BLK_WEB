-- =============================================================================
-- Код группы — свободное название вместо формата CS-2401:
-- «ПО-21», «ИС 2-23», «Бух-101 (каз)», «П-22к».
--
-- Правила (те же — groupCodeError() в lib/data/api.ts):
--   * без пробелов по краям и без двойных пробелов, без управляющих символов;
--   * длина 1–30;
--   * уникален в учреждении без учёта регистра («по-21» = «ПО-21»).
--
-- Код — ключ группы, все ссылки на него — on update cascade, поэтому
-- группу можно переименовать. Каскадные изменения не должны выглядеть как
-- действия пользователя: перевод студентов, правка заданий со сдачами.
-- Курс и программа — отдельные поля, из кода ничего не вычисляется.
-- =============================================================================

-- 1. Формат кода → базовые правила
do $$
declare
  r record;
begin
  for r in
    select conname from pg_constraint
     where conrelid = 'public.groups'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) like '%A-Z%'
  loop
    execute format('alter table public.groups drop constraint %I', r.conname);
  end loop;
end;
$$;

alter table public.groups add constraint groups_id_format check (
  char_length(id) between 1 and 30
  and id = btrim(regexp_replace(id, '\s+', ' ', 'g'))
  and id !~ '[[:cntrl:]]'
);

create unique index groups_id_ci_key on public.groups (institution_id, lower(id));

-- 2. Переименование: старого кода больше нет в groups — значит, строка
--    меняется каскадом от переименования, а не пользователем (ссылка на
--    группу — внешний ключ, сама по себе на несуществующую она не сменится)
create function public.group_renamed(p_institution uuid, p_old_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select not exists (
    select 1 from public.groups where institution_id = p_institution and id = p_old_id)
$$;
revoke execute on function public.group_renamed(uuid, text) from public, anon, authenticated;

-- Задание со сдачами: группу не сменить — кроме переименования самой группы
create or replace function public.assignments_protect_submitted()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_top smallint;
begin
  if (new.subject_id is distinct from old.subject_id
      or (new.group_id is distinct from old.group_id
          and not public.group_renamed(old.institution_id, old.group_id)))
     and exists (select 1 from public.submissions
                  where institution_id = old.institution_id and assignment_id = old.id) then
    raise exception 'По заданию уже есть сданные работы — группу и дисциплину не изменить'
      using errcode = 'check_violation';
  end if;
  if new.max_score < old.max_score then
    select max(grade) into v_top from public.submissions
     where institution_id = old.institution_id and assignment_id = old.id;
    if v_top > new.max_score then
      raise exception 'Уже выставлена оценка % — максимальный балл не может быть меньше', v_top
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

-- Староста при переименовании: студенты ещё под старым кодом (каскад — после)
create or replace function public.validate_group_headman()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.headman_id is not null and not exists (
    select 1 from public.students
    where institution_id = new.institution_id
      and id = new.headman_id
      and (group_id = new.id or (tg_op = 'UPDATE' and group_id = old.id))
  ) then
    raise exception 'Староста должен быть студентом группы %', new.id;
  end if;
  return new;
end;
$$;

-- Журнал: каскад переименования пишет одну строку — у самой группы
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
