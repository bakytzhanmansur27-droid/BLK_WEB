-- =============================================================================
-- Новые оттенки акцента: Серый, Белый, Чёрный (gray / white / black —
-- ACCENTS в lib/data/institution.ts). Их можно выбрать как акцент учреждения
-- (/institution) и как личный акцент («Цвет акцента» в настройках).
--
--   * profiles.accent — check с новыми ключами; set_my_accent() их принимает.
--   * institution_settings — триггер institution_settings_validate() (та же
--     функция, что в 20261025120300, изменён только список акцентов).
--
-- ПОРЯДОК ВЫКАТА: миграция, потом код (или наоборот). Код до миграции:
-- выбор нового оттенка — ошибка базы «Неизвестный акцент», прежний остаётся.
-- Проверки: раздел accents в scripts/rls-test.sql.
-- =============================================================================

alter table public.profiles drop constraint profiles_accent_check;
alter table public.profiles add constraint profiles_accent_check
  check (accent is null or accent in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral',
                                      'gray', 'white', 'black'));

create or replace function public.set_my_accent(p_accent text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  if p_accent is not null
     and p_accent not in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral',
                          'gray', 'white', 'black') then
    raise exception 'Неизвестный акцент' using errcode = '22023';
  end if;
  update public.profiles set accent = p_accent where id = auth.uid();
end;
$$;

revoke execute on function public.set_my_accent(text) from public, anon;
grant execute on function public.set_my_accent(text) to authenticated;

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
  if new.accent not in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral', 'gray', 'white', 'black') then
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
