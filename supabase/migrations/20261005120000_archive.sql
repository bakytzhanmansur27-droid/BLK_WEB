-- =============================================================================
-- Архив студентов и преподавателей + журнал массовых действий.
--
-- «В архив» вместо удаления: запись скрывается из списков, но оценки,
-- посещаемость, сдачи и история остаются. Архивирование, восстановление,
-- перевод и смена статуса — это UPDATE, их пишет существующий триггер
-- audit. Экспорт в Excel данных не меняет — его пишет log_export().
-- =============================================================================

alter table public.students add column archived_at timestamptz;
alter table public.teachers add column archived_at timestamptz;

create index on public.students (archived_at);
create index on public.teachers (archived_at);

-- Преподавателя с парами в расписании в архив не убираем: пары остались бы
-- без ведущего (как и при удалении)
create function public.protect_teacher_archive()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_lessons int;
begin
  if new.archived_at is not null and old.archived_at is null then
    select count(*) into v_lessons from public.lessons where teacher_id = new.id;
    if v_lessons > 0 then
      raise exception 'У преподавателя % пар в расписании — сначала переназначьте их', v_lessons;
    end if;
  end if;
  return new;
end;
$$;

create trigger teachers_protect_archive
  before update of archived_at on public.teachers
  for each row execute function public.protect_teacher_archive();

-- -----------------------------------------------------------------------------
-- Экспорт — тоже действие админа, которое должно остаться в журнале
-- -----------------------------------------------------------------------------
alter table public.audit_log drop constraint audit_log_action_check;
alter table public.audit_log
  add constraint audit_log_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'EXPORT'));

create function public.log_export(p_table text, p_ids text[], p_format text default 'xlsx')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Только администратор может выгружать списки';
  end if;
  if p_table not in ('students', 'teachers') then
    raise exception 'Неизвестный список: %', p_table;
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data)
  values (
    auth.uid(), 'EXPORT', p_table, null,
    jsonb_build_object('ids', to_jsonb(p_ids), 'count', cardinality(p_ids), 'format', p_format)
  );
end;
$$;

revoke execute on function public.log_export(text, text[], text) from public, anon;
grant execute on function public.log_export(text, text[], text) to authenticated;
