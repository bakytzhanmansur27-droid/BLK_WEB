-- =============================================================================
-- Память Blink: устойчивые учебные факты, которые пользователь сам рассказал
-- в чате («готовлюсь к сессии», «с философией плохо», «объясняй проще»).
-- Blink помнит их между чатами (lib/blink/memory.ts, /api/ai/blink).
--
--   * public.blink_memory — строка на факт: профиль, учреждение, факт
--     (1–200 символов), категория (goal | weak_subject | strong_subject |
--     learning_style | answer_format | language | plan | other).
--   * Читает и удаляет только владелец (студент или преподаватель).
--     Преподаватели, админы учреждения, другие студенты, разработчик и anon
--     чужое не видят. Вставка и изменение — только сервер (секретный ключ,
--     после ответа Blink этому же пользователю): клиенту insert / update
--     закрыты правами. Триггер blink_memory_guard проверяет, что учреждение
--     строки = учреждение профиля, роль — студент / преподаватель и память
--     включена у пользователя и в учреждении.
--   * Без личных данных: сервер фильтрует факт (lib/blink/memory.ts,
--     memoryFactError), база — ещё раз check blink_memory_no_pii (длинные
--     числа — ИИН, карты, телефоны, документы; email). В audit_log факты не
--     пишутся.
--   * Не больше blink_memory_max() = 40 фактов на пользователя: после вставки
--     лишние вытесняются — сначала «other», затем самые давние.
--   * Флаги: profiles.blink_memory_enabled (по умолчанию true; меняет только
--     RPC set_my_blink_memory) и institution_settings.blink_memory_allowed
--     (по умолчанию true; меняет админ своего учреждения — «Учреждение» →
--     Blink, рядом со строгим режимом; право update — только на колонку).
--     Выключено хоть где-то — сервер память не читает и не пишет.
--     Флаг учреждения — в institution_settings, а не в institutions:
--     institutions клиенту закрыта целиком, админ её не меняет.
--   * ai_usage.feature — ещё 'blink-memory' (извлечение фактов лёгкой
--     моделью; журнал панели разработчика).
--
-- ПОРЯДОК ВЫКАТА: можно до или после кода. Код без миграции: Blink отвечает
-- без памяти, экран «Память Blink» — «Функция появится после обновления
-- базы данных», переключатели — то же. Миграция без кода: таблица пустая.
-- Проверки: разделы blink_memory, tenants и schema в scripts/rls-test.sql,
-- db:verify-seed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Флаги
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column if not exists blink_memory_enabled boolean not null default true;

alter table public.institution_settings
  add column if not exists blink_memory_allowed boolean not null default true;

grant update (blink_memory_allowed) on public.institution_settings to authenticated;

-- Свой флаг памяти: прямого update профиля у клиента нет (20261014120000)
create or replace function public.set_my_blink_memory(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'Нужно значение' using errcode = '22023';
  end if;
  update public.profiles set blink_memory_enabled = p_enabled where id = auth.uid();
end;
$$;

revoke execute on function public.set_my_blink_memory(boolean) from public, anon;
grant execute on function public.set_my_blink_memory(boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Факты
-- -----------------------------------------------------------------------------
create or replace function public.blink_memory_max()
returns integer language sql immutable set search_path = '' as $$ select 40 $$;

create table public.blink_memory (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  fact text not null
    constraint blink_memory_fact_length check (char_length(btrim(fact)) between 1 and 200),
  category text not null default 'other'
    constraint blink_memory_category check (category in (
      'goal', 'weak_subject', 'strong_subject', 'learning_style',
      'answer_format', 'language', 'plan', 'other')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Последняя линия защиты (сервер фильтрует раньше и строже): 9+ цифр
  -- подряд (через пробел, точку, дефис, скобки) — ИИН, карта, телефон,
  -- документ; email. Даты и учебный год (8 цифр) проходят
  constraint blink_memory_no_pii check (
    fact !~ '(\d[\s().-]{0,2}){9,}' and fact !~ '[^\s@]+@[^\s@]+\.[^\s@]+')
);
create index blink_memory_profile on public.blink_memory (profile_id, updated_at desc);
create index blink_memory_institution on public.blink_memory (institution_id);

alter table public.blink_memory enable row level security;
revoke all on public.blink_memory from public, anon, authenticated;
grant select, delete on public.blink_memory to authenticated;

create policy "owner: read" on public.blink_memory
  for select to authenticated
  using (profile_id = (select auth.uid()));

create policy "owner: delete" on public.blink_memory
  for delete to authenticated
  using (profile_id = (select auth.uid()));

create policy "institution: own" on public.blink_memory
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.blink_memory
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Запись сервера: учреждение и роль профиля, память включена
create or replace function public.blink_memory_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_profile public.profiles;
begin
  select * into v_profile from public.profiles where id = new.profile_id;
  if v_profile.id is null
     or v_profile.role not in ('student', 'teacher')
     or v_profile.institution_id is distinct from new.institution_id then
    raise exception 'Память Blink — только для студента или преподавателя своего учреждения'
      using errcode = '42501';
  end if;
  if not v_profile.blink_memory_enabled
     or not coalesce((select s.blink_memory_allowed from public.institution_settings s
                       where s.institution_id = new.institution_id), true) then
    raise exception 'Память Blink выключена' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' then
    if new.profile_id <> old.profile_id or new.institution_id <> old.institution_id then
      raise exception 'Факт не переносится к другому пользователю' using errcode = '42501';
    end if;
    new.created_at := old.created_at;
  end if;
  new.fact := btrim(regexp_replace(new.fact, '\s+', ' ', 'g'));
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.blink_memory_guard() from public, anon, authenticated;

create trigger blink_memory_guard
  before insert or update on public.blink_memory
  for each row execute function public.blink_memory_guard();

-- Больше blink_memory_max() — вытеснить: сначала «other», затем давние
create or replace function public.blink_memory_trim()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  delete from public.blink_memory m
   where m.id in (
     select id from public.blink_memory
      where profile_id = new.profile_id
      order by (category <> 'other') desc, updated_at desc, id
      offset public.blink_memory_max());
  return null;
end;
$$;
revoke execute on function public.blink_memory_trim() from public, anon, authenticated;

create trigger blink_memory_trim
  after insert on public.blink_memory
  for each row execute function public.blink_memory_trim();

-- -----------------------------------------------------------------------------
-- 3. Журнал ИИ: извлечение фактов
-- -----------------------------------------------------------------------------
alter table public.ai_usage drop constraint if exists ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('blink', 'generate-test', 'blink-memory'));
