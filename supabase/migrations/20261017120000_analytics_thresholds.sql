-- =============================================================================
-- Пороги аналитики в настройках учреждения (экран /institution, раздел «Шкала»).
--
--   quality_score  — итог «хорошо и отлично» для показателя качества знаний
--                    и бейджа «Хорошист» (было константой QUALITY_SCORE = 75);
--   attendance_min — посещаемость ниже этого процента — студент в группе
--                    риска / должник в разделе «Аналитика» (0 — не учитывать).
--
-- Проходной балл по-прежнему считается по шкале (passScore()).
-- Проверки — отдельный триггер с теми же текстами, что institutionErrors()
-- в lib/data/institution.ts. Значения по умолчанию = прежние константы.
--
-- log_export принимает 'analytics' — выгрузка раздела «Аналитика» в журнале.
-- Сам раздел читает только существующие таблицы под сессией админа (RLS).
-- =============================================================================

alter table public.institution_settings
  add column quality_score smallint not null default 75,
  add column attendance_min smallint not null default 70;

create function public.institution_settings_validate_thresholds()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.quality_score not between 1 and 100 then
    raise exception 'Порог качества — целое от 1 до 100';
  end if;
  if new.attendance_min not between 0 and 100 then
    raise exception 'Порог посещаемости — целое от 0 до 100%%';
  end if;
  return new;
end;
$$;

create trigger institution_settings_validate_thresholds
  before insert or update on public.institution_settings
  for each row execute function public.institution_settings_validate_thresholds();

grant update (quality_score, attendance_min)
  on public.institution_settings to authenticated;

-- -----------------------------------------------------------------------------
-- Выгрузка «Аналитики» в Excel тоже пишется в audit_log (EXPORT, analytics):
-- в файле — ФИО студентов из групп риска; ids — эти студенты
-- -----------------------------------------------------------------------------
create or replace function public.log_export(p_table text, p_ids text[], p_format text default 'xlsx')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Только администратор может выгружать списки';
  end if;
  if p_table not in ('students', 'teachers', 'analytics') then
    raise exception 'Неизвестный список: %', p_table;
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data)
  values (
    auth.uid(), 'EXPORT', p_table, null,
    jsonb_build_object('ids', to_jsonb(p_ids), 'count', cardinality(p_ids), 'format', p_format)
  );
end;
$$;
