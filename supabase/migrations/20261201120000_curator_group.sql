-- =============================================================================
-- Кураторская группа: преподаватель, назначенный куратором группы
-- (groups.curator_id — уже есть, миграция 20261003120000_admin_directories,
-- on delete set null), получает в кабинете раздел «Моя группа».
--
-- Права куратора — строго по списку, только по своим группам:
--   * Видит (только чтение): студентов группы, основу обучения, оценки
--     (ведомость) и посещаемость по всем дисциплинам группы, экзамены группы и
--     готовность к ним (пул и тренировки), планы оплаты, график и чеки
--     (долги), справки студентов группы.
--   * Может: объявления группе (notifications, audience = group); подтвердить
--     или отклонить (аннулировать с причиной) справку студента группы —
--     curator_review_certificate(); контакты студента — student_contacts
--     (телефон и контактный email; email входа students.email не меняет:
--     по нему link_person привязывает аккаунт); выгрузка Excel — в журнал
--     через log_curator_export().
--   * Не может: менять оценки и посещаемость (политики преподавателя не
--     менялись), подтверждать оплату (payments_guard и «admin: review»),
--     менять студентов, группы и кураторов, удалять студентов (политик
--     update / delete на эти таблицы у куратора нет).
--
-- Помощники RLS — SECURITY DEFINER (читают groups / students без RLS, без
-- рекурсии политик): my_curated_groups(), is_group_curator(group),
-- my_curated_students(), curates_student(student). Всё — в учреждении
-- вошедшего. Права обычного преподавателя не меняются: новые политики
-- срабатывают, только если groups.curator_id = его запись.
--
-- Журнал: подтверждение / отклонение справки, правка контактов, объявления
-- группе и выгрузка — строки audit_log (существующий журнал админа).
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода (после 20261130140000).
-- Код без миграции: раздел «Моя группа» показывает «Функция появится после
-- обновления базы данных» для контактов и справок, остальное — пусто.
-- Проверки: раздел curator и tenants в scripts/rls-test.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Помощники
-- -----------------------------------------------------------------------------
create function public.my_curated_groups()
returns setof text
language sql stable security definer set search_path = ''
as $$
  select g.id from public.groups g
   where g.institution_id = public.current_institution()
     and g.curator_id is not null
     and g.curator_id = public.current_teacher_id()
$$;
revoke execute on function public.my_curated_groups() from public, anon;
grant execute on function public.my_curated_groups() to authenticated;

create function public.is_group_curator(p_group_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.groups g
     where g.institution_id = public.current_institution()
       and g.id = p_group_id
       and g.curator_id is not null
       and g.curator_id = public.current_teacher_id()
  )
$$;
revoke execute on function public.is_group_curator(text) from public, anon;
grant execute on function public.is_group_curator(text) to authenticated;

create function public.my_curated_students()
returns setof text
language sql stable security definer set search_path = ''
as $$
  select s.id from public.students s
   where s.institution_id = public.current_institution()
     and s.group_id in (select public.my_curated_groups())
$$;
revoke execute on function public.my_curated_students() from public, anon;
grant execute on function public.my_curated_students() to authenticated;

create function public.curates_student(p_student_id text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select p_student_id is not null
     and p_student_id in (select public.my_curated_students())
$$;
revoke execute on function public.curates_student(text) from public, anon;
grant execute on function public.curates_student(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Чтение: только своя группа
-- -----------------------------------------------------------------------------
create policy "curator: own groups" on public.students
  for select to authenticated
  using (group_id in (select public.my_curated_groups()));

create policy "curator: read own groups" on public.grades
  for select to authenticated
  using (student_id in (select public.my_curated_students()));

create policy "curator: read own groups" on public.attendance
  for select to authenticated
  using (student_id in (select public.my_curated_students()));

create policy "curator: read own groups" on public.student_funding
  for select to authenticated
  using (student_id in (select public.my_curated_students()));

-- График платежей открывается по видимому плану (политика «student: own»
-- на payment_schedule — plan_id in видимых tuition_plans)
create policy "curator: read own groups" on public.tuition_plans
  for select to authenticated
  using (student_id in (select public.my_curated_students()));

create policy "curator: read own groups" on public.payments
  for select to authenticated
  using (student_id in (select public.my_curated_students()));

-- Файл чека куратору не нужен (только суммы и статусы): читает владелец и админ
drop policy "payment-receipts: read" on storage.objects;
create policy "payment-receipts: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-receipts'
    and exists (select 1 from public.payments p
                 where p.storage_path = objects.name
                   and ((select public.is_admin())
                        or p.student_id = (select public.current_student_id())))
  );

-- PDF справки открывает «certificates: read» в Storage — по видимой строке
create policy "curator: read own groups" on public.certificates
  for select to authenticated
  using (student_id in (select public.my_curated_students()));

-- Тренировки (exam_practice_attempts «teacher: own exams») — по видимым экзаменам
create policy "curator: read own groups" on public.exams
  for select to authenticated
  using (group_id in (select public.my_curated_groups()));

-- Пул вопросов (готовность группы): куратору — как преподавателю, без ключей
create or replace function public.exam_access(p_exam uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_exam record;
  v_teacher text := public.current_teacher_id();
begin
  select e.group_id, e.teacher_id into v_exam from public.exams e
   where e.institution_id = public.current_institution() and e.id = p_exam;
  if not found then
    return null;
  end if;
  if public.is_admin() then
    return 'admin';
  end if;
  if public.current_student_group() = v_exam.group_id then
    return 'student';
  end if;
  if v_teacher is not null and (
       v_exam.teacher_id = v_teacher
       or v_exam.group_id in (select public.my_teaching_groups())) then
    return 'teacher';
  end if;
  if v_teacher is not null and public.is_group_curator(v_exam.group_id) then
    return 'curator';
  end if;
  return null;
end;
$$;
revoke execute on function public.exam_access(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 3. Объявления группе
-- -----------------------------------------------------------------------------
create policy "curator: send to own groups" on public.notifications
  for insert to authenticated
  with check (
    author_id = (select auth.uid())
    and audience = 'group'
    and public.is_group_curator(group_id)
  );

-- -----------------------------------------------------------------------------
-- 4. Контакты студента: телефон и контактный email (не email входа)
-- -----------------------------------------------------------------------------
create table public.student_contacts (
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  student_id text not null,
  phone text
    constraint student_contacts_phone_format
      check (phone is null or phone ~ '^\+?[0-9][0-9 ()-]{4,22}$'),
  email text
    constraint student_contacts_email_format
      check (email is null or (char_length(email) <= 254
                               and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (institution_id, student_id),
  constraint student_contacts_not_empty check (phone is not null or email is not null),
  constraint student_contacts_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade
);

alter table public.student_contacts enable row level security;
revoke all on public.student_contacts from public, anon, authenticated;
grant select, insert, update, delete on public.student_contacts to authenticated;

create policy "admin: all" on public.student_contacts
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create policy "curator: own groups" on public.student_contacts
  for all to authenticated
  using (student_id in (select public.my_curated_students()))
  with check (student_id in (select public.my_curated_students()));

create policy "student: own" on public.student_contacts
  for select to authenticated
  using (student_id = (select public.current_student_id()));

create policy "institution: own" on public.student_contacts
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.student_contacts
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Кто и когда — база (клиент не подставит чужое имя)
create function public.student_contacts_stamp()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.phone := nullif(btrim(coalesce(new.phone, '')), '');
  new.email := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
revoke execute on function public.student_contacts_stamp() from public, anon, authenticated;

create trigger student_contacts_stamp before insert or update on public.student_contacts
  for each row execute function public.student_contacts_stamp();

-- Журнал: record_id новой таблицы — student_id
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
  -- То же для кафедры преподавателя: старого названия в справочнике уже нет
  if tg_op = 'UPDATE'
     and tg_table_name = 'teachers'
     and v_old ->> 'department' is distinct from v_new ->> 'department'
     and v_old - 'department' - 'updated_at' = v_new - 'department' - 'updated_at'
     and public.department_renamed((v_old ->> 'institution_id')::uuid, v_old ->> 'department') then
    return new;
  end if;
  -- Порядок модулей (↑↓) — не изменение содержания
  if tg_op = 'UPDATE'
     and tg_table_name = 'modules'
     and v_old - 'position' - 'updated_at' = v_new - 'position' - 'updated_at' then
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
      when 'student_funding' then coalesce(v_new ->> 'student_id', v_old ->> 'student_id')
      when 'student_contacts' then coalesce(v_new ->> 'student_id', v_old ->> 'student_id')
      else coalesce(v_new ->> 'id', v_old ->> 'id')
    end,
    v_old,
    v_new,
    coalesce(v_new ->> 'institution_id', v_old ->> 'institution_id')::uuid
  );
  return coalesce(new, old);
end;
$$;

create trigger audit after insert or update or delete on public.student_contacts
  for each row execute function public.write_audit_log();

-- Объявления группе (преподаватель, куратор) — в журнал
create trigger audit after insert on public.notifications
  for each row when (new.audience = 'group' and new.author_id is not null)
  execute function public.write_audit_log();

-- -----------------------------------------------------------------------------
-- 5. Справки: подтверждение куратором и отклонение (= аннулирование)
-- -----------------------------------------------------------------------------
alter table public.certificates
  add column curator_confirmed_at timestamptz,
  add column curator_confirmed_by uuid;

-- Студент при выдаче отметку куратора не поставит
create function public.certificates_curator_reset()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  new.curator_confirmed_at := null;
  new.curator_confirmed_by := null;
  return new;
end;
$$;
revoke execute on function public.certificates_curator_reset() from public, anon, authenticated;

create trigger certificates_curator_reset before insert on public.certificates
  for each row execute function public.certificates_curator_reset();

create or replace function public.certificates_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_revoke constant text[] := array['status', 'revoked_at', 'revoked_by', 'revoke_reason'];
  v_curator constant text[] := array['curator_confirmed_at', 'curator_confirmed_by'];
  v_file constant text[] := array['storage_path', 'size_bytes', 'pdf_sha256'];
  v_is_admin boolean;
begin
  -- Студента удалили: каскад (on delete set null) отвязывает справку
  if pg_trigger_depth() > 1 and new.student_id is null and old.student_id is not null
     and to_jsonb(new) - 'student_id' = to_jsonb(old) - 'student_id' then
    return new;
  end if;
  if current_setting('role', true) in ('anon', 'authenticated') then
    v_is_admin := public.is_admin();
    if not v_is_admin and not public.curates_student(old.student_id) then
      raise exception 'Аннулировать справку может только администратор' using errcode = '42501';
    end if;
    if old.status = 'revoked' then
      raise exception 'Справка уже аннулирована' using errcode = '42501';
    end if;
    -- Подтверждение куратора: меняется только его отметка
    if not v_is_admin and new.status = 'valid' then
      if to_jsonb(new) - v_curator <> to_jsonb(old) - v_curator then
        raise exception 'Справку нельзя изменить — только подтвердить или отклонить' using errcode = '42501';
      end if;
      if old.curator_confirmed_at is not null then
        raise exception 'Справка уже подтверждена' using errcode = '42501';
      end if;
      new.curator_confirmed_at := now();
      new.curator_confirmed_by := auth.uid();
      return new;
    end if;
    if to_jsonb(new) - v_revoke <> to_jsonb(old) - v_revoke then
      raise exception 'Справку нельзя изменить — только аннулировать' using errcode = '42501';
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
  if to_jsonb(new) - v_revoke - v_file - v_curator <> to_jsonb(old) - v_revoke - v_file - v_curator then
    raise exception 'Справку нельзя изменить — только аннулировать' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function public.certificates_guard() from public, anon, authenticated;

-- Журнал: аннулирование и подтверждение куратором
drop trigger audit on public.certificates;
create trigger audit after update on public.certificates
  for each row when (old.status is distinct from new.status
                     or old.curator_confirmed_at is distinct from new.curator_confirmed_at)
  execute function public.write_audit_log();

-- Куратор: подтвердить (p_confirm = true) или отклонить с причиной.
-- Политики update у куратора нет — только эта функция (проверки — в guard).
create function public.curator_review_certificate(p_id uuid, p_confirm boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_student text;
begin
  select c.student_id into v_student from public.certificates c
   where c.institution_id = public.current_institution() and c.id = p_id;
  if not found or not public.curates_student(v_student) then
    raise exception 'Справка не найдена' using errcode = '42501';
  end if;
  if p_confirm then
    update public.certificates set curator_confirmed_at = now()
     where institution_id = public.current_institution() and id = p_id;
  else
    update public.certificates
       set status = 'revoked', revoke_reason = coalesce(p_reason, ''), revoked_at = now()
     where institution_id = public.current_institution() and id = p_id;
  end if;
end;
$$;
revoke execute on function public.curator_review_certificate(uuid, boolean, text) from public, anon;
grant execute on function public.curator_review_certificate(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Выгрузка Excel по группе — в журнал
-- -----------------------------------------------------------------------------
create function public.log_curator_export(p_group text, p_count int)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_group_curator(p_group) then
    raise exception 'Выгружать группу может только её куратор' using errcode = '42501';
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data, institution_id)
  values (auth.uid(), 'EXPORT', 'curator_group', p_group,
          jsonb_build_object('group', p_group, 'count', greatest(coalesce(p_count, 0), 0), 'format', 'xlsx'),
          public.current_institution());
end;
$$;
revoke execute on function public.log_curator_export(text, int) from public, anon;
grant execute on function public.log_curator_export(text, int) to authenticated;
