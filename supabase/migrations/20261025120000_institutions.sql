-- =============================================================================
-- Мультиарендность, этап 1: учреждения и institution_id.
--
-- 1. public.institutions — учреждения платформы (название, город, контакт,
--    срок договора, статус active / suspended). Клиенту закрыта целиком:
--    читает и меняет только разработчик через dev_* (этап 3).
-- 2. profiles.institution_id — учреждение аккаунта (у разработчика — null,
--    он вне учреждений); profiles.must_change_password — временный пароль
--    от «Создать админа» (после входа — /auth/change-password).
-- 3. institution_id во всех таблицах учреждения (всё, кроме
--    platform_tables()) + в support_tickets и ai_usage (фильтр панели).
--    Существующие данные → «Учреждение №1» (фиксированный id ниже, название
--    из institution_settings). По умолчанию колонка = default_institution():
--    учреждение вошедшего; без входа (seed, SQL Editor) — из
--    set_config('blk.institution', …). Чужое учреждение записать нельзя —
--    restrictive-политики этапа 3.
-- Ключи и внешние ключи — этап 2, политики и функции — этап 3,
-- настройки по учреждению — этап 4.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Учреждения
-- -----------------------------------------------------------------------------
create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 200),
  city text not null default '' check (length(city) <= 100),
  contact text not null default '' check (length(contact) <= 300),
  contract_until date,
  status text not null default 'active' check (status in ('active', 'suspended')),
  -- Файлы, загруженные до мультиарендности, лежат без папки учреждения
  -- (материалы — {teacher_id}/…, логотип — logo/…): только у №1
  legacy_paths boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.institutions enable row level security;
revoke all on public.institutions from public, anon, authenticated;

create trigger set_updated_at before update on public.institutions
  for each row execute function public.set_updated_at();

-- Учреждение №1 — все данные до мультиарендности
insert into public.institutions (id, name, legacy_paths)
select '00000000-0000-4000-8000-000000000001',
       coalesce((select nullif(btrim(name), '') from public.institution_settings limit 1),
                'Учреждение №1'),
       true;

-- Платформенные таблицы: без institution_id-политик учреждения
create or replace function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage', 'institutions']
$$;

-- -----------------------------------------------------------------------------
-- 2. Профиль: учреждение и временный пароль
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column institution_id uuid references public.institutions (id),
  add column must_change_password boolean not null default false;

update public.profiles
   set institution_id = '00000000-0000-4000-8000-000000000001'
 where role <> 'developer';

-- Разработчик — вне учреждений, остальные — всегда в учреждении
-- (кроме только что созданных: учреждение ставит приглашение или привязка)
alter table public.profiles
  add constraint profiles_developer_outside check (role <> 'developer' or institution_id is null);

create index profiles_institution_id_idx on public.profiles (institution_id);

-- Учреждение вошедшего (null — не вошёл, разработчик или аккаунт без учреждения)
create function public.current_institution()
returns uuid
language sql stable security definer set search_path = ''
as $$ select institution_id from public.profiles where id = auth.uid() $$;

-- Значение по умолчанию для institution_id: вошедший, иначе blk.institution
create function public.default_institution()
returns uuid
language sql stable set search_path = ''
as $$
  select coalesce(public.current_institution(),
                  nullif(current_setting('blk.institution', true), '')::uuid)
$$;

revoke execute on function public.current_institution() from public, anon;
grant execute on function public.current_institution() to authenticated;
revoke execute on function public.default_institution() from public, anon;
grant execute on function public.default_institution() to authenticated;

-- Учреждение и временный пароль меняет только сервер (секретный ключ, SQL)
create function public.protect_profile_institution()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is not null
     and (new.institution_id is distinct from old.institution_id
          or (new.must_change_password and not old.must_change_password)) then
    raise exception 'Учреждение аккаунта меняет только платформа' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_institution
  before update on public.profiles
  for each row execute function public.protect_profile_institution();

-- -----------------------------------------------------------------------------
-- 3. institution_id в таблицах учреждения
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'groups', 'rooms', 'subjects', 'students', 'teachers', 'teacher_subjects',
    'curriculum', 'lessons', 'grades', 'attendance', 'assignments', 'materials',
    'submissions', 'tests', 'test_questions', 'test_question_keys', 'test_results',
    'notifications', 'notification_reads', 'dean_requests', 'attendance_sessions',
    'attendance_claims', 'attendance_code_attempts', 'institution_settings',
    'test_attempts', 'student_private', 'teacher_private'
  ] loop
    -- Быстрое значение по умолчанию заполняет существующие строки №1
    execute format(
      'alter table public.%I
         add column institution_id uuid not null
           default ''00000000-0000-4000-8000-000000000001''
           references public.institutions (id)',
      t
    );
    execute format(
      'alter table public.%I alter column institution_id set default public.default_institution()',
      t
    );
  end loop;
end;
$$;

-- Журнал: события разработчика и аккаунтов без учреждения — без institution_id
alter table public.audit_log
  add column institution_id uuid references public.institutions (id);
update public.audit_log a
   set institution_id = '00000000-0000-4000-8000-000000000001'
 where not (a.table_name = 'profiles' and exists (
         select 1 from public.profiles p
          where p.id::text = a.record_id and p.role = 'developer'));
alter table public.audit_log
  alter column institution_id set default public.default_institution();
create index audit_log_institution_created on public.audit_log (institution_id, created_at desc);

-- Платформенные: для фильтра панели разработчика (может быть пустым)
alter table public.support_tickets
  add column institution_id uuid references public.institutions (id) on delete set null;
update public.support_tickets t
   set institution_id = p.institution_id
  from public.profiles p
 where p.id = t.profile_id;
create index support_tickets_institution on public.support_tickets (institution_id, created_at desc);

alter table public.ai_usage
  add column institution_id uuid references public.institutions (id) on delete set null;
create index ai_usage_institution on public.ai_usage (institution_id, created_at desc);

-- Колонка без секрета: студенту и преподавателю — как остальные колонки сессии
grant select (institution_id) on public.attendance_sessions to authenticated;
