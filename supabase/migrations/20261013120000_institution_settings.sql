-- =============================================================================
-- Настройки учреждения: одна запись (id = true) — название, логотип, акцент,
-- тип, расписание звонков, шкала букв, веса итога, учебный год.
-- Значения по умолчанию = прежние константы приложения, поэтому после
-- применения всё работает как раньше.
--
-- 1. institution_settings: читают все вошедшие, меняет только админ.
--    Проверки — триггер institution_settings_validate (те же правила и тексты,
--    что institutionErrors() в lib/data/institution.ts). Каждое изменение —
--    в audit_log (свой триггер: с числом пересчитанных итогов).
-- 2. Время пар: slot_start() / slot_end() берут пары из настроек — на них
--    стоят окна QR-отметки, «опоздал», автозакрытие сессий. Номер пары у
--    занятия — только из существующих (lessons_check_slot); убрать пару, на
--    которой есть занятия, нельзя.
-- 3. Итог в ведомости: grades.final больше не generated (там были
--    зашитые 30/30/40) — обычная колонка, её ставит триггер grades_set_final
--    по public.grade_final() = текущие доли из настроек. Когда админ меняет
--    доли, after-триггер настроек пересчитывает final у всех строк с тремя
--    оценками (updated_at не трогается — это не новые оценки, в audit_log —
--    одна запись настроек с числом пересчитанных). Шкала букв в базе не
--    хранится: буквы и GPA приложение считает по текущей шкале.
-- 4. Логотип — публичный бакет branding (загружает и удаляет только админ).
-- =============================================================================

create table public.institution_settings (
  id boolean primary key default true check (id),
  name text not null default '',
  short_name text not null default '',
  logo_path text,
  accent text not null default 'rose',
  kind text not null default 'university',
  bell jsonb not null default
    '{"first_start": "08:30", "duration": 80, "break": 10, "long_break": 40, "long_break_after": 3, "count": 6}',
  slots jsonb not null default
    '[{"start": "08:30", "end": "09:50"}, {"start": "10:00", "end": "11:20"},
      {"start": "11:30", "end": "12:50"}, {"start": "13:30", "end": "14:50"},
      {"start": "15:00", "end": "16:20"}, {"start": "16:30", "end": "17:50"}]',
  grade_scale jsonb not null default
    '[{"letter": "A", "min": 95, "points": 4.0}, {"letter": "A-", "min": 90, "points": 3.67},
      {"letter": "B+", "min": 85, "points": 3.33}, {"letter": "B", "min": 80, "points": 3.0},
      {"letter": "B-", "min": 75, "points": 2.67}, {"letter": "C+", "min": 70, "points": 2.33},
      {"letter": "C", "min": 65, "points": 2.0}, {"letter": "C-", "min": 60, "points": 1.67},
      {"letter": "D+", "min": 55, "points": 1.33}, {"letter": "D", "min": 50, "points": 1.0},
      {"letter": "F", "min": 0, "points": 0}]',
  weight_rk1 numeric(4, 1) not null default 30,
  weight_rk2 numeric(4, 1) not null default 30,
  weight_exam numeric(4, 1) not null default 40,
  final_formula text not null default 'weighted',
  semester1_start date not null default '2026-08-31',
  semester1_end date not null default '2026-12-27',
  semester2_start date not null default '2027-01-18',
  semester2_end date not null default '2027-05-30',
  rk1_week smallint not null default 7,
  rk2_week smallint not null default 15,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Проверки (тексты — как institutionErrors() в приложении)
-- -----------------------------------------------------------------------------
create function public.institution_settings_validate()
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
  select coalesce(max(slot) + 1, 0) into v_used from public.lessons;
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

create trigger institution_settings_validate
  before insert or update on public.institution_settings
  for each row execute function public.institution_settings_validate();

-- Значения по умолчанию = прежние константы (сетка пар, A…F, 30/30/40)
insert into public.institution_settings (id) values (true);

-- -----------------------------------------------------------------------------
-- Доступ: читают все вошедшие, меняет только админ; строку не добавить и не удалить
-- -----------------------------------------------------------------------------
alter table public.institution_settings enable row level security;
revoke all on public.institution_settings from anon, authenticated;
grant select on public.institution_settings to authenticated;
grant update (name, short_name, logo_path, accent, kind, bell, slots, grade_scale,
              weight_rk1, weight_rk2, weight_exam, final_formula,
              semester1_start, semester1_end, semester2_start, semester2_end,
              rk1_week, rk2_week)
  on public.institution_settings to authenticated;

create policy "institution: read" on public.institution_settings
  for select to authenticated using (true);
create policy "institution: admin updates" on public.institution_settings
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

alter publication supabase_realtime add table public.institution_settings;

-- -----------------------------------------------------------------------------
-- Пересчёт без следов «новой оценки»: флаг blk.recalc на время транзакции —
-- updated_at и построчный audit_log не пишутся
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if current_setting('blk.recalc', true) = 'on' then
    return new;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.write_audit_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end;
begin
  if current_setting('blk.recalc', true) = 'on' then
    return coalesce(new, old);
  end if;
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

-- -----------------------------------------------------------------------------
-- Итог по текущим долям (как finalScore() / weightedFinal() в приложении)
-- -----------------------------------------------------------------------------
create function public.grade_final(p_rk1 smallint, p_rk2 smallint, p_exam smallint)
returns smallint
language sql stable security definer set search_path = ''
as $$
  select case
           when p_rk1 is null or p_rk2 is null or p_exam is null then null
           else round((p_rk1 * s.weight_rk1 + p_rk2 * s.weight_rk2 + p_exam * s.weight_exam) / 100)::smallint
         end
    from public.institution_settings s
$$;

-- Была generated (30/30/40) — значения остаются, дальше считает триггер
alter table public.grades alter column final drop expression;

create function public.grades_set_final()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  -- Всегда по формуле: напрямую final не записать
  new.final := public.grade_final(new.rk1, new.rk2, new.exam);
  return new;
end;
$$;

create trigger grades_set_final
  before insert or update on public.grades
  for each row execute function public.grades_set_final();

-- После изменения настроек: пересчёт итогов (если поменялись доли) и
-- одна запись в audit_log с числом пересчитанных строк
create function public.institution_settings_after()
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
     where g.final is distinct from public.grade_final(g.rk1, g.rk2, g.exam);
    get diagnostics v_count = row_count;
    perform set_config('blk.recalc', 'off', true);
  end if;

  insert into public.audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (auth.uid(), 'UPDATE', 'institution_settings', 'institution',
          to_jsonb(old), to_jsonb(new) || jsonb_build_object('recalculated', v_count));
  return null;
end;
$$;

create trigger institution_settings_after
  after update on public.institution_settings
  for each row execute function public.institution_settings_after();

-- -----------------------------------------------------------------------------
-- Время пар из настроек (было зашито массивом)
-- -----------------------------------------------------------------------------
create or replace function public.slot_start(p_slot smallint)
returns time
language sql stable security definer set search_path = ''
as $$ select (slots -> p_slot ->> 'start')::time from public.institution_settings $$;

create or replace function public.slot_end(p_slot smallint)
returns time
language sql stable security definer set search_path = ''
as $$ select (slots -> p_slot ->> 'end')::time from public.institution_settings $$;

-- Были immutable — теперь зависят от настроек
create or replace function public.lesson_starts_at(p_date date, p_slot smallint)
returns timestamptz
language sql stable set search_path = ''
as $$ select (p_date + public.slot_start(p_slot)) at time zone 'Asia/Almaty' $$;

create or replace function public.lesson_ends_at(p_date date, p_slot smallint)
returns timestamptz
language sql stable set search_path = ''
as $$ select (p_date + public.slot_end(p_slot)) at time zone 'Asia/Almaty' $$;

-- Номер пары — только из расписания звонков (до 12 пар)
alter table public.lessons drop constraint lessons_slot_check;
alter table public.lessons add constraint lessons_slot_check check (slot between 0 and 11);

create function public.lessons_check_slot()
returns trigger
language plpgsql set search_path = ''
as $$
declare
  v_count int := (select jsonb_array_length(slots) from public.institution_settings);
begin
  if new.slot >= v_count then
    raise exception 'Такой пары нет в расписании звонков (пар: %)', v_count;
  end if;
  return new;
end;
$$;

create trigger lessons_check_slot
  before insert or update of slot on public.lessons
  for each row execute function public.lessons_check_slot();

-- -----------------------------------------------------------------------------
-- Storage: логотип — публичный бакет branding, пишет только админ
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 1048576,
        array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;

create policy "branding: admin uploads" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'branding' and (select public.is_admin()));
create policy "branding: admin updates" on storage.objects
  for update to authenticated
  using (bucket_id = 'branding' and (select public.is_admin()))
  with check (bucket_id = 'branding' and (select public.is_admin()));
create policy "branding: admin deletes" on storage.objects
  for delete to authenticated
  using (bucket_id = 'branding' and (select public.is_admin()));
create policy "branding: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'branding');
