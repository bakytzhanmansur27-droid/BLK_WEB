-- =============================================================================
-- Справки студента: шаблон учреждения, выданные справки, проверка подлинности.
--
--   * certificate_templates — строка на учреждение: текст с полями ({ФИО},
--     {курс}, {группа}, {специальность}, {форма обучения}, {основа обучения},
--     {учебный год}, {дата}, {номер}, {учреждение} — CERTIFICATE_FIELDS в
--     lib/certificates/template.ts; ИИН — никогда), подписант (ФИО и
--     должность), печать и подпись — PNG в закрытом бакете certificate-assets
--     ({institution_id}/<uuid>.png). Читает и меняет только админ. Строки нет —
--     «Справки пока не настроены учебной частью» (certificates_configured()).
--   * certificates — выданные справки: номер по порядку в учреждении за
--     календарный год (2026/000123, Алматы), код проверки (20 символов из 32,
--     ~100 бит — certificate_code()), дата выдачи, данные студента на момент
--     выдачи (fields — certificate_fields(); текст собирает приложение по
--     шаблону), подписант, файл PDF (бакет certificates,
--     {institution_id}/{id}.pdf), его sha256 (позже — ЭЦП), статус
--     valid / revoked, кто, когда и почему аннулировал.
--   * Выдача: студент вставляет строку только себе (RLS), всё остальное
--     ставит триггер certificates_issue: номер, код, дата, данные, шаблон;
--     обучающийся (активен, не в архиве); не больше certificate_daily_limit()
--     = 10 в день (Алматы) — в базе. PDF собирает сервер (/api/certificates)
--     и секретным ключом записывает файл и хэш (один раз).
--   * Аннулирование: только админ своего учреждения, только valid → revoked с
--     причиной; больше ничего в справке не меняется (certificates_guard);
--     пишется в audit_log. Удалить справку клиент не может.
--   * Проверка подлинности: verify_certificate(code, key) — только секретным
--     ключом (страница /verify/<код> и GET /api/verify): учреждение, номер,
--     дата выдачи, ФИО с маской (mask_name: «Бақытжан М. Е.»), статус.
--     Лимит частоты по ключу (HMAC IP): 20 в минуту, 200 в час.
--   * Журнал справок админки (/certificates): выгрузка в Excel пишется в
--     audit_log — log_export('certificates', ids).
--   * Преподавателю не видно ничего.
--   * Квота хранилища: PDF справок считаются в storage_used(), но выдачу не
--     блокируют.
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода (после 20261111120000). Код,
-- выкаченный раньше, справок не знает. Код без миграции: вкладка «Справки»
-- показывает «Функция появится после обновления базы данных».
-- Проверки: разделы certificates и tenants в scripts/rls-test.sql,
-- db:verify-seed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Шаблон справки учреждения
-- -----------------------------------------------------------------------------
create table public.certificate_templates (
  institution_id uuid primary key default public.default_institution()
    references public.institutions (id),
  id uuid not null default gen_random_uuid() unique,
  body text not null
    constraint certificate_templates_body_length check (char_length(btrim(body)) between 1 and 4000),
  signer_name text not null default ''
    constraint certificate_templates_signer_name_length check (char_length(signer_name) <= 120),
  signer_position text not null default ''
    constraint certificate_templates_signer_position_length check (char_length(signer_position) <= 160),
  stamp_path text,
  signature_path text,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);

alter table public.certificate_templates enable row level security;
revoke all on public.certificate_templates from public, anon, authenticated;
grant select, insert, update, delete on public.certificate_templates to authenticated;

create policy "admin: all" on public.certificate_templates
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "institution: own" on public.certificate_templates
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.certificate_templates
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Поля шаблона — только из списка; печать и подпись — в папке своего учреждения
create function public.certificate_templates_validate()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_unknown text;
begin
  select string_agg(distinct '{' || m[1] || '}', ', ') into v_unknown
    from regexp_matches(new.body, '\{([^{}]*)\}', 'g') m
   where m[1] <> all (array['ФИО', 'курс', 'группа', 'специальность', 'форма обучения',
                            'основа обучения', 'учебный год', 'дата', 'номер', 'учреждение']);
  if v_unknown is not null then
    raise exception 'В шаблоне неизвестные поля: %', v_unknown using errcode = '23514';
  end if;
  if new.stamp_path is not null and new.stamp_path not like new.institution_id::text || '/%' then
    raise exception 'Печать — только из файлов своего учреждения' using errcode = '42501';
  end if;
  if new.signature_path is not null and new.signature_path not like new.institution_id::text || '/%' then
    raise exception 'Подпись — только из файлов своего учреждения' using errcode = '42501';
  end if;
  new.signer_name := btrim(new.signer_name);
  new.signer_position := btrim(new.signer_position);
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke execute on function public.certificate_templates_validate() from public, anon, authenticated;

create trigger certificate_templates_validate before insert or update on public.certificate_templates
  for each row execute function public.certificate_templates_validate();

create trigger audit after insert or update or delete on public.certificate_templates
  for each row execute function public.write_audit_log();

-- -----------------------------------------------------------------------------
-- 2. Выданные справки
-- -----------------------------------------------------------------------------
create table public.certificates (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  -- Студента удалили — справка остаётся в реестре (ФИО — в student_name)
  student_id text,
  number text not null,
  year smallint not null,
  seq integer not null,
  code text not null
    constraint certificates_code_format check (code ~ '^[2-9A-HJ-NP-Z]{20}$'),
  issued_at timestamptz not null default now(),
  issued_by uuid,
  student_name text not null,
  group_id text,
  -- Данные на момент выдачи (certificate_fields) и шаблон, по которому собран PDF
  fields jsonb not null,
  template text not null,
  signer_name text not null default '',
  signer_position text not null default '',
  stamp_path text,
  signature_path text,
  -- Файл PDF (бакет certificates) и его sha256 — пишет сервер один раз
  storage_path text,
  size_bytes bigint,
  pdf_sha256 text
    constraint certificates_pdf_sha256_format check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'valid'
    constraint certificates_status_value check (status in ('valid', 'revoked')),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text,
  constraint certificates_revoked check (
    (status = 'valid' and revoked_at is null and revoke_reason is null)
    or (status = 'revoked' and revoked_at is not null
        and char_length(btrim(revoke_reason)) between 3 and 500)),
  constraint certificates_number_key unique (institution_id, number),
  constraint certificates_seq_key unique (institution_id, year, seq),
  constraint certificates_code_key unique (code),
  constraint certificates_institution_id_id_key unique (institution_id, id),
  constraint certificates_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete set null (student_id)
);
create index certificates_student on public.certificates (institution_id, student_id, issued_at desc);
create index certificates_issued on public.certificates (institution_id, issued_at desc);

alter table public.certificates enable row level security;
revoke all on public.certificates from public, anon, authenticated;
grant select, insert, update on public.certificates to authenticated;

create policy "admin: read" on public.certificates
  for select to authenticated
  using ((select public.is_admin()));

create policy "admin: revoke" on public.certificates
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "student: own" on public.certificates
  for select to authenticated
  using (student_id = (select public.current_student_id()));

create policy "student: issue own" on public.certificates
  for insert to authenticated
  with check (student_id = (select public.current_student_id()));

create policy "institution: own" on public.certificates
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.certificates
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Справок в день на студента (Алматы) — = CERTIFICATE_DAILY_LIMIT в приложении
create function public.certificate_daily_limit()
returns integer language sql immutable set search_path = '' as $$ select 10 $$;

-- Код проверки: 20 символов без похожих (0/O, 1/I/L) — ~100 бит случайности
create function public.certificate_code()
returns text
language plpgsql volatile set search_path = ''
as $$
declare
  v_alphabet constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_hash bytea := sha256(convert_to(
    gen_random_uuid()::text || gen_random_uuid()::text || clock_timestamp()::text, 'UTF8'));
  v_code text := '';
begin
  for i in 0..19 loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_hash, i) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;
revoke execute on function public.certificate_code() from public, anon, authenticated;

-- Данные студента для справки на момент выдачи. Значения — как в базе
-- (study_form, funding — коды); текст собирает приложение
-- (certificateValues() в lib/certificates/template.ts). ИИН сюда не попадает.
create function public.certificate_fields(p_inst uuid, p_student text, p_number text, p_issued timestamptz)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'full_name', s.full_name,
    'course', g.course,
    'group', s.group_id,
    'specialty', nullif(btrim(concat_ws(' ', nullif(btrim(sp.code), ''), sp.name)), ''),
    'study_form', g.study_form,
    'funding', f.funding,
    'academic_year', extract(year from st.semester1_start)::int,
    'institution', coalesce(nullif(btrim(st.name), ''), i.name),
    'number', p_number,
    'date', to_char(p_issued at time zone 'Asia/Almaty', 'DD.MM.YYYY'))
    from public.students s
    join public.institutions i on i.id = s.institution_id
    left join public.groups g on g.institution_id = s.institution_id and g.id = s.group_id
    left join public.specialties sp on sp.institution_id = g.institution_id and sp.id = g.specialty_id
    left join public.student_funding f on f.institution_id = s.institution_id and f.student_id = s.id
    left join public.institution_settings st on st.institution_id = s.institution_id
   where s.institution_id = p_inst and s.id = p_student
$$;
revoke execute on function public.certificate_fields(uuid, text, text, timestamptz) from public, anon, authenticated;

-- Выдача: всё, кроме student_id, ставит база; клиент — только себе
create function public.certificates_issue()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_client boolean := current_setting('role', true) in ('anon', 'authenticated');
  v_student public.students;
  v_tpl public.certificate_templates;
  v_now timestamptz := now();
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_count int;
begin
  if v_client and new.student_id is distinct from public.current_student_id() then
    raise exception 'Справку можно получить только себе' using errcode = '42501';
  end if;
  select * into v_student from public.students
   where institution_id = new.institution_id and id = new.student_id;
  if v_student.id is null then
    raise exception 'Студент не найден' using errcode = '42501';
  end if;
  if v_student.archived_at is not null or v_student.status <> 'active' then
    raise exception 'Справка выдаётся только обучающимся студентам' using errcode = '42501';
  end if;
  select * into v_tpl from public.certificate_templates where institution_id = new.institution_id;
  if v_tpl.institution_id is null then
    raise exception 'Справки пока не настроены учебной частью' using errcode = 'P0001';
  end if;

  -- Номер и лимит — по очереди в учреждении (одновременные выдачи)
  perform pg_advisory_xact_lock(hashtextextended('certificates:' || new.institution_id::text, 0));
  select count(*) into v_count from public.certificates
   where institution_id = new.institution_id and student_id = new.student_id
     and issued_at >= (v_today::timestamp at time zone 'Asia/Almaty');
  if v_count >= public.certificate_daily_limit() then
    raise exception 'Не больше % справок в день — попробуйте завтра', public.certificate_daily_limit()
      using errcode = 'P0001';
  end if;

  new.id := coalesce(new.id, gen_random_uuid());
  new.issued_at := v_now;
  new.issued_by := auth.uid();
  new.year := extract(year from v_today)::smallint;
  select coalesce(max(seq), 0) + 1 into new.seq from public.certificates
   where institution_id = new.institution_id and year = new.year;
  new.number := new.year || '/' || lpad(new.seq::text, 6, '0');
  new.code := public.certificate_code();
  new.student_name := v_student.full_name;
  new.group_id := v_student.group_id;
  new.fields := public.certificate_fields(new.institution_id, new.student_id, new.number, v_now);
  new.template := v_tpl.body;
  new.signer_name := v_tpl.signer_name;
  new.signer_position := v_tpl.signer_position;
  new.stamp_path := v_tpl.stamp_path;
  new.signature_path := v_tpl.signature_path;
  new.storage_path := null;
  new.size_bytes := null;
  new.pdf_sha256 := null;
  new.status := 'valid';
  new.revoked_at := null;
  new.revoked_by := null;
  new.revoke_reason := null;
  return new;
end;
$$;
revoke execute on function public.certificates_issue() from public, anon, authenticated;

create trigger certificates_issue before insert on public.certificates
  for each row execute function public.certificates_issue();

-- Изменение: клиент (админ) — только аннулировать; сервер — файл и хэш один раз
create function public.certificates_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_revoke constant text[] := array['status', 'revoked_at', 'revoked_by', 'revoke_reason'];
  v_file constant text[] := array['storage_path', 'size_bytes', 'pdf_sha256'];
begin
  -- Студента удалили: каскад (on delete set null) отвязывает справку
  if pg_trigger_depth() > 1 and new.student_id is null and old.student_id is not null
     and to_jsonb(new) - 'student_id' = to_jsonb(old) - 'student_id' then
    return new;
  end if;
  if current_setting('role', true) in ('anon', 'authenticated') then
    if not public.is_admin() then
      raise exception 'Аннулировать справку может только администратор' using errcode = '42501';
    end if;
    if to_jsonb(new) - v_revoke <> to_jsonb(old) - v_revoke then
      raise exception 'Справку нельзя изменить — только аннулировать' using errcode = '42501';
    end if;
    if old.status = 'revoked' then
      raise exception 'Справка уже аннулирована' using errcode = '42501';
    end if;
    if new.status <> 'revoked' then
      raise exception 'Справку можно только аннулировать' using errcode = '42501';
    end if;
    new.revoke_reason := btrim(coalesce(new.revoke_reason, ''));
    if char_length(new.revoke_reason) not between 3 and 500 then
      raise exception 'Укажите причину аннулирования (от 3 до 500 символов)' using errcode = '23514';
    end if;
    new.revoked_at := now();
    new.revoked_by := auth.uid();
    return new;
  end if;
  if old.pdf_sha256 is not null
     and (to_jsonb(new) -> 'pdf_sha256', to_jsonb(new) -> 'storage_path')
         is distinct from (to_jsonb(old) -> 'pdf_sha256', to_jsonb(old) -> 'storage_path') then
    raise exception 'Файл и хэш выданной справки не меняются' using errcode = '42501';
  end if;
  if to_jsonb(new) - v_revoke - v_file <> to_jsonb(old) - v_revoke - v_file then
    raise exception 'Справку нельзя изменить — только аннулировать' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.certificates_guard() from public, anon, authenticated;

create trigger certificates_guard before update on public.certificates
  for each row execute function public.certificates_guard();

-- Аннулирование — в журнал (выдачу журнал не пишет: реестр — сама таблица)
create trigger audit after update on public.certificates
  for each row when (old.status is distinct from new.status)
  execute function public.write_audit_log();

-- Настроены ли справки в учреждении вошедшего (студенту — без самого шаблона)
create function public.certificates_configured()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.certificate_templates
                  where institution_id = public.current_institution())
$$;
revoke execute on function public.certificates_configured() from public, anon;
grant execute on function public.certificates_configured() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Проверка подлинности (только секретным ключом)
-- -----------------------------------------------------------------------------
create table public.certificate_verify_attempts (
  id bigint generated always as identity primary key,
  key text not null check (length(key) between 1 and 200),
  created_at timestamptz not null default now()
);
create index certificate_verify_attempts_key on public.certificate_verify_attempts (key, created_at desc);
create index certificate_verify_attempts_created on public.certificate_verify_attempts (created_at);

alter table public.certificate_verify_attempts enable row level security;
revoke all on public.certificate_verify_attempts from public, anon, authenticated;

create or replace function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage', 'institutions', 'ai_rate_events',
               'auth_login_attempts', 'certificate_verify_attempts']
$$;

-- «Мансур Бақытжан Ерланович» → «Бақытжан М. Е.»: имя (второе слово ФИО)
-- полностью, остальные — инициалами; одно слово — инициал
create function public.mask_name(p_name text)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  w text[] := regexp_split_to_array(btrim(coalesce(p_name, '')), '\s+');
  n int := coalesce(array_length(w, 1), 0);
  v text;
begin
  if n = 0 or w[1] = '' then
    return '';
  end if;
  if n = 1 then
    return upper(left(w[1], 1)) || '.';
  end if;
  v := w[2] || ' ' || upper(left(w[1], 1)) || '.';
  for i in 3..n loop
    v := v || ' ' || upper(left(w[i], 1)) || '.';
  end loop;
  return v;
end;
$$;

-- p_key — HMAC IP (сырые адреса не храним). Только учреждение, номер, дата,
-- ФИО с маской и статус; неизвестный код — not_found
create function public.verify_certificate(p_code text, p_key text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  v_minute int;
  v_hour int;
  v_oldest timestamptz;
  v_row record;
begin
  if coalesce(p_key, '') = '' then
    raise exception 'Нужен ключ лимита' using errcode = '22023';
  end if;
  select count(*) filter (where created_at > now() - interval '1 minute'),
         count(*),
         min(created_at) filter (where created_at > now() - interval '1 minute')
    into v_minute, v_hour, v_oldest
    from public.certificate_verify_attempts
   where key = p_key and created_at > now() - interval '1 hour';
  if v_minute >= 20 then
    return jsonb_build_object('status', 'rate_limited',
      'wait', greatest(1, ceil(extract(epoch from v_oldest + interval '1 minute' - now()))::int));
  end if;
  if v_hour >= 200 then
    return jsonb_build_object('status', 'rate_limited', 'wait', 600);
  end if;
  insert into public.certificate_verify_attempts (key) values (p_key);
  delete from public.certificate_verify_attempts where created_at < now() - interval '1 day';

  if v_code !~ '^[2-9A-HJ-NP-Z]{20}$' then
    return jsonb_build_object('status', 'not_found');
  end if;
  select c.number, c.issued_at, c.status, c.student_name,
         coalesce(nullif(btrim(st.name), ''), i.name) as institution
    into v_row
    from public.certificates c
    join public.institutions i on i.id = c.institution_id
    left join public.institution_settings st on st.institution_id = c.institution_id
   where c.code = v_code;
  if v_row.number is null then
    return jsonb_build_object('status', 'not_found');
  end if;
  return jsonb_build_object(
    'status', v_row.status,
    'institution', v_row.institution,
    'number', v_row.number,
    'issued_at', to_char(v_row.issued_at at time zone 'Asia/Almaty', 'YYYY-MM-DD'),
    'name', public.mask_name(v_row.student_name));
end;
$$;
revoke execute on function public.verify_certificate(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Storage: печать и подпись (certificate-assets), PDF справок (certificates)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('certificate-assets', 'certificate-assets', false, 1048576, array['image/png']),
       ('certificates', 'certificates', false, 5242880, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Печать и подпись: только админ, только папка своего учреждения
create policy "certificate-assets: admin" on storage.objects
  for all to authenticated
  using (
    bucket_id = 'certificate-assets' and (select public.is_admin())
    and (storage.foldername(name))[1] = (select public.current_institution())::text
  )
  with check (
    bucket_id = 'certificate-assets' and (select public.is_admin())
    and (storage.foldername(name))[1] = (select public.current_institution())::text
  );

-- PDF: читает тот, кому видна справка (студент — свою, админ — своего
-- учреждения); пишет и удаляет только сервер
create policy "certificates: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'certificates'
    and exists (select 1 from public.certificates c where c.storage_path = objects.name)
  );

-- Учреждение файла: первая папка — {institution_id} (без прежних путей)
create or replace function public.file_institution_any(p_bucket text, p_name text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_folders text[] := string_to_array(p_name, '/');
  v_first text := case when array_length(v_folders, 1) > 1 then v_folders[1] end;
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_legacy uuid := (select id from public.institutions where legacy_paths
                     order by created_at limit 1);
begin
  if p_bucket = 'submissions' then
    -- {assignment_id}/{student_id}/<файл>
    if v_first ~ v_uuid then
      return (select institution_id from public.assignments where id = v_first::uuid);
    end if;
    return null;
  elsif p_bucket = 'avatars' then
    -- {profile_id}/<файл>
    if v_first ~ v_uuid then
      return (select institution_id from public.profiles where id = v_first::uuid);
    end if;
    return null;
  elsif p_bucket in ('materials', 'branding') then
    -- {institution_id}/… ; до мультиарендности — без папки учреждения
    if v_first ~ v_uuid and exists (select 1 from public.institutions where id = v_first::uuid) then
      return v_first::uuid;
    end if;
    return v_legacy;
  elsif p_bucket in ('certificates', 'certificate-assets') then
    -- {institution_id}/<файл>
    if v_first ~ v_uuid and exists (select 1 from public.institutions where id = v_first::uuid) then
      return v_first::uuid;
    end if;
    return null;
  end if;
  return null;
end;
$$;
revoke execute on function public.file_institution_any(text, text) from public, anon, authenticated;

drop policy "institution: own files" on storage.objects;
create policy "institution: own files" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates', 'certificate-assets')
         or public.file_institution(bucket_id, name) = (select public.current_institution()))
  with check (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates', 'certificate-assets')
              or public.file_institution(bucket_id, name) = (select public.current_institution()));

-- Квота: PDF справок считаются (выдачу не блокируют — storage_limits их не
-- проверяет)
create or replace function public.storage_used(p_inst uuid)
returns bigint
language sql stable security definer set search_path = ''
as $$
  select coalesce((select sum(size_bytes)
                     from (select distinct on (storage_path) size_bytes
                             from public.materials
                            where institution_id = p_inst
                            order by storage_path) m), 0)
       + coalesce((select sum(size_bytes) from public.submissions
                    where institution_id = p_inst and storage_path is not null), 0)
       + coalesce((select sum(size_bytes) from public.certificates
                    where institution_id = p_inst and storage_path is not null), 0)
$$;
revoke execute on function public.storage_used(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Выгрузка журнала справок в Excel — в audit_log (EXPORT certificates)
-- -----------------------------------------------------------------------------
create or replace function public.log_export(p_table text, p_ids text[], p_format text default 'xlsx')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Только администратор может выгружать списки';
  end if;
  if p_table not in ('students', 'teachers', 'analytics', 'certificates') then
    raise exception 'Неизвестный список: %', p_table;
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data, institution_id)
  values (
    auth.uid(), 'EXPORT', p_table, null,
    jsonb_build_object('ids', to_jsonb(p_ids), 'count', cardinality(p_ids), 'format', p_format),
    public.current_institution()
  );
end;
$$;
