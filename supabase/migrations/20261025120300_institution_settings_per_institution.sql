-- =============================================================================
-- Мультиарендность, этап 4: настройки — у каждого учреждения свои.
--
-- 1. institution_settings: строка на учреждение, ключ — institution_id
--    (вместо единственной строки id = true). Новое учреждение получает
--    настройки по умолчанию (= прежние константы) в dev_save_institution.
-- 2. Итог в ведомости — по долям учреждения строки: grade_final(учреждение,
--    …); новые доли пересчитывают итоги только своего учреждения. Пары и
--    проверки настроек — тоже в пределах учреждения.
-- 3. Панель разработчика: dev_institutions() — список учреждений (только
--    числа: студенты, преподаватели, админы), dev_save_institution() —
--    добавить / изменить (название, город, контакт, срок договора, статус).
--    Админа учреждения создаёт /api/dev/institutions/admin (секретный ключ).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ключ — учреждение
-- -----------------------------------------------------------------------------
alter table public.institution_settings
  drop constraint institution_settings_pkey,
  drop column id,
  add primary key (institution_id);

-- Учреждение удаляется вместе с настройками
alter table public.institution_settings
  drop constraint institution_settings_institution_id_fkey,
  add constraint institution_settings_institution_id_fkey
    foreign key (institution_id) references public.institutions (id) on delete cascade;

-- -----------------------------------------------------------------------------
-- 2. Итог и проверки — по настройкам своего учреждения
-- -----------------------------------------------------------------------------
drop function public.grade_final(smallint, smallint, smallint);

create function public.grade_final(
  p_institution uuid, p_rk1 smallint, p_rk2 smallint, p_exam smallint
)
returns smallint
language sql stable security definer set search_path = ''
as $$
  select case
           when p_rk1 is null or p_rk2 is null or p_exam is null then null
           else round((p_rk1 * s.weight_rk1 + p_rk2 * s.weight_rk2 + p_exam * s.weight_exam) / 100)::smallint
         end
    from public.institution_settings s
   where s.institution_id = p_institution
$$;

create or replace function public.grades_set_final()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- Всегда по формуле учреждения: напрямую final не записать
  new.final := public.grade_final(new.institution_id, new.rk1, new.rk2, new.exam);
  return new;
end;
$$;

create or replace function public.lessons_check_slot()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_count int := (select jsonb_array_length(slots) from public.institution_settings
                   where institution_id = new.institution_id);
begin
  if new.slot >= coalesce(v_count, 0) then
    raise exception 'Такой пары нет в расписании звонков (пар: %)', coalesce(v_count, 0);
  end if;
  return new;
end;
$$;

-- Проверка настроек: занятые пары — только своего учреждения.
-- Остальной текст — как в 20261013120000_institution_settings.
create or replace function public.institution_settings_validate()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_time text := '^([01]\d|2[0-3]):[0-5]\d$';
  v_count int;
  v_used int;
  v_prev_end time;
  v_prev_min numeric;
  v_prev_points numeric;
  v_letters text[] := '{}';
  v_letter text;
  v_min numeric;
  v_points numeric;
  s jsonb;
  b jsonb := new.bell;
begin
  if length(btrim(new.name)) > 200 then
    raise exception 'Название — до 200 символов';
  end if;
  if length(btrim(new.short_name)) > 40 then
    raise exception 'Короткое название — до 40 символов';
  end if;
  if new.accent not in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral') then
    raise exception 'Неизвестный акцентный цвет';
  end if;
  if new.kind not in ('college', 'university') then
    raise exception 'Тип учреждения — колледж или университет';
  end if;
  if new.final_formula not in ('weighted', 'admission') then
    raise exception 'Неизвестная формула итога';
  end if;

  -- Генератор звонков (только параметры формы)
  if jsonb_typeof(b) <> 'object'
     or coalesce(b ->> 'first_start', '') !~ v_time
     or jsonb_typeof(b -> 'duration') <> 'number' or (b ->> 'duration')::int not between 20 and 240
     or jsonb_typeof(b -> 'break') <> 'number' or (b ->> 'break')::int not between 0 and 120
     or jsonb_typeof(b -> 'long_break') <> 'number' or (b ->> 'long_break')::int not between 0 and 180
     or jsonb_typeof(b -> 'count') <> 'number' or (b ->> 'count')::int not between 1 and 12
     or jsonb_typeof(b -> 'long_break_after') <> 'number'
     or (b ->> 'long_break_after')::int < 0
     or (b ->> 'long_break_after')::int >= greatest((b ->> 'count')::int, 1) then
    raise exception 'Проверьте генератор: пара 20–240 мин, перемены 0–180 мин, пар 1–12, большая перемена — после одной из пар';
  end if;

  -- Пары
  if jsonb_typeof(new.slots) <> 'array' then
    raise exception 'Пар — от 1 до 12';
  end if;
  v_count := jsonb_array_length(new.slots);
  if v_count not between 1 and 12 then
    raise exception 'Пар — от 1 до 12';
  end if;
  for s in select value from jsonb_array_elements(new.slots) loop
    if coalesce(s ->> 'start', '') !~ v_time or coalesce(s ->> 'end', '') !~ v_time then
      raise exception 'Время пары — ЧЧ:ММ';
    end if;
    if (s ->> 'start')::time >= (s ->> 'end')::time then
      raise exception 'Конец пары должен быть позже начала';
    end if;
    if v_prev_end is not null and (s ->> 'start')::time < v_prev_end then
      raise exception 'Пары идут по порядку и не пересекаются';
    end if;
    v_prev_end := (s ->> 'end')::time;
  end loop;
  select coalesce(max(slot) + 1, 0) into v_used from public.lessons
   where institution_id = new.institution_id;
  if v_count < v_used then
    raise exception 'В расписании есть занятия на %-й паре — сначала перенесите их', v_used;
  end if;

  -- Шкала букв
  if jsonb_typeof(new.grade_scale) <> 'array'
     or jsonb_array_length(new.grade_scale) not between 2 and 20 then
    raise exception 'В шкале — от 2 до 20 строк';
  end if;
  for s in select value from jsonb_array_elements(new.grade_scale) loop
    v_letter := btrim(coalesce(s ->> 'letter', ''));
    if length(v_letter) not between 1 and 3 then
      raise exception 'Буква — от 1 до 3 символов';
    end if;
    if v_letter = any (v_letters) then
      raise exception 'Буквы в шкале не должны повторяться';
    end if;
    v_letters := v_letters || v_letter;
    if jsonb_typeof(s -> 'min') <> 'number' or jsonb_typeof(s -> 'points') <> 'number' then
      raise exception 'Балл — целое 0–100, GPA — от 0 до 5';
    end if;
    v_min := (s ->> 'min')::numeric;
    v_points := (s ->> 'points')::numeric;
    if v_min <> trunc(v_min) or v_min not between 0 and 100 or v_points not between 0 and 5 then
      raise exception 'Балл — целое 0–100, GPA — от 0 до 5';
    end if;
    if v_prev_min is not null and v_min >= v_prev_min then
      raise exception 'Баллы «от» идут по убыванию без повторов';
    end if;
    if v_prev_points is not null and v_points > v_prev_points then
      raise exception 'GPA не может расти при меньшем балле';
    end if;
    v_prev_min := v_min;
    v_prev_points := v_points;
  end loop;
  if v_prev_min <> 0 then
    raise exception 'Последняя строка шкалы — от 0 баллов';
  end if;

  -- Доли итога
  if least(new.weight_rk1, new.weight_rk2, new.weight_exam) < 0
     or greatest(new.weight_rk1, new.weight_rk2, new.weight_exam) > 100
     or new.weight_rk1 * 2 <> trunc(new.weight_rk1 * 2)
     or new.weight_rk2 * 2 <> trunc(new.weight_rk2 * 2)
     or new.weight_exam * 2 <> trunc(new.weight_exam * 2) then
    raise exception 'Доли — от 0 до 100%% с шагом 0,5';
  end if;
  if new.weight_rk1 + new.weight_rk2 + new.weight_exam <> 100 then
    raise exception 'Сумма долей — 100%% (сейчас %)',
      trim_scale(new.weight_rk1 + new.weight_rk2 + new.weight_exam)::text || '%';
  end if;
  if new.final_formula = 'admission' and new.weight_rk1 <> new.weight_rk2 then
    raise exception 'В формуле допуска РК1 и РК2 весят одинаково';
  end if;

  -- Учебный год
  if not (new.semester1_start < new.semester1_end
          and new.semester1_end < new.semester2_start
          and new.semester2_start < new.semester2_end) then
    raise exception 'Семестры идут по порядку: начало раньше конца, второй после первого';
  end if;
  if new.rk1_week < 1 or new.rk1_week >= new.rk2_week or new.rk2_week > 30 then
    raise exception 'Неделя РК1 — раньше недели РК2 (1–30)';
  end if;

  new.name := btrim(new.name);
  new.short_name := btrim(new.short_name);
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

-- Новые доли — пересчёт итогов своего учреждения; в журнал — одна запись
create or replace function public.institution_settings_after()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_count int := 0;
begin
  if (new.weight_rk1, new.weight_rk2, new.weight_exam)
     is distinct from (old.weight_rk1, old.weight_rk2, old.weight_exam) then
    perform set_config('blk.recalc', 'on', true);
    update public.grades g
       set final = null
     where g.institution_id = new.institution_id
       and g.final is distinct from public.grade_final(g.institution_id, g.rk1, g.rk2, g.exam);
    get diagnostics v_count = row_count;
    perform set_config('blk.recalc', 'off', true);
  end if;

  insert into public.audit_log
    (actor_id, action, table_name, record_id, old_data, new_data, institution_id)
  values (auth.uid(), 'UPDATE', 'institution_settings', 'institution',
          to_jsonb(old), to_jsonb(new) || jsonb_build_object('recalculated', v_count),
          new.institution_id);
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Панель разработчика: учреждения
-- -----------------------------------------------------------------------------
create function public.dev_institutions()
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
                         where p.institution_id = i.id and p.role = 'admin')
           ) order by i.created_at), '[]')
      from public.institutions i
  );
end;
$$;

-- p_id null — новое учреждение (с настройками по умолчанию); иначе изменить
create function public.dev_save_institution(
  p_id uuid,
  p_name text,
  p_city text default '',
  p_contact text default '',
  p_contract_until date default null,
  p_status text default 'active'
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

  if p_id is null then
    insert into public.institutions (name, city, contact, contract_until, status)
    values (v_name, btrim(coalesce(p_city, '')), btrim(coalesce(p_contact, '')),
            p_contract_until, p_status)
    returning id into v_id;
    insert into public.institution_settings (institution_id, name) values (v_id, v_name);
  else
    update public.institutions
       set name = v_name,
           city = btrim(coalesce(p_city, '')),
           contact = btrim(coalesce(p_contact, '')),
           contract_until = p_contract_until,
           status = p_status
     where id = p_id
     returning id into v_id;
    if v_id is null then
      raise exception 'Учреждение не найдено';
    end if;
  end if;
  return v_id;
end;
$$;

revoke execute on function public.grade_final(uuid, smallint, smallint, smallint) from public, anon;
grant execute on function public.grade_final(uuid, smallint, smallint, smallint) to authenticated;
revoke execute on function public.dev_institutions() from public, anon;
grant execute on function public.dev_institutions() to authenticated;
revoke execute on function public.dev_save_institution(uuid, text, text, text, date, text) from public, anon;
grant execute on function public.dev_save_institution(uuid, text, text, text, date, text) to authenticated;
