-- =============================================================================
-- Оплата обучения: план на учебный год, график платежей, чеки.
--
-- Реального приёма платежей нет — только учёт по чекам: студент на платной
-- основе (student_funding = paid) загружает чек, админ подтверждает или
-- отклоняет. В оплату идут только подтверждённые. Номера карт и счетов
-- нигде не собираются.
--
--   * tuition_plans — на студента и учебный год (год начала 1-го семестра,
--     как academicYear()): всего к оплате, скидка, комментарий. Деньги —
--     тенге, numeric(12,2).
--   * payment_schedule — платежи плана (дата, сумма). Сумма графика = всего −
--     скидка (tuition_schedule_error() = tuitionPlanErrors() в
--     lib/data/payments.ts). Пишется только целиком: save_tuition_plan(),
--     apply_tuition_plan() (группа: только студентам на платной основе),
--     import_tuition_plans() (Excel; строка, которую база не приняла,
--     пропускается) — все security invoker, только админ (RLS).
--   * payments — чеки: заявленная сумма, дата оплаты, файл (приватный бакет
--     payment-receipts, {institution_id}/{uid студента}/<uuid>.pdf|jpg|png —
--     код студента бывает кириллицей, в ключ Storage он не годится), статус
--     pending → confirmed (подтверждённая сумма — админ может исправить, обе
--     хранятся) | rejected (причина обязательна); confirmed → annulled
--     (причина обязательна). Больше ничего в чеке не меняется
--     (payments_guard), удалить нельзя; всё — в audit_log.
--   * Загрузка: студент кладёт файл в свою папку (политика Storage +
--     payment_receipt_upload_ok(): платная основа, < 5 чеков на проверке,
--     < 10 файлов в час), сервер (POST /api/payments) скачивает его
--     секретным ключом, проверяет тип по содержимому (PDF / JPEG / PNG) и
--     размер ≤ 5 МБ и вставляет строку секретным ключом; клиентам insert
--     закрыт. Триггер payments_submit проверяет всё ещё раз: студент
--     обучается на платной основе, план его, файл в его папке, дата не в
--     будущем, ≤ 5 на проверке, ≤ 10 чеков за сутки.
--   * Видимость: студент — только своё, админ — своё учреждение,
--     преподавателю и другим учреждениям — ничего; файл чека — тем, кому
--     видна строка (подписанная ссылка на 60 с выдаётся только им).
--   * Уведомления: студенту — подтверждён / отклонён / аннулирован;
--     админам — «Чеки на проверке: N» (merge); напоминания студенту за 3 дня
--     до платежа и при просрочке — notify_payment_reminders() из
--     inbox_maintenance() (pg_cron раз в час).
--   * Данные об оплате НЕ входят в cabinet_snapshot: кабинеты читают их
--     отдельными запросами (lib/data/payments-api.ts).
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода (после 20261111120100).
-- Код без миграции: разделы оплаты показывают «Функция появится после
-- обновления базы данных». Миграция без кода: таблицы пустые, старый клиент
-- о них не знает — ничего не меняется.
-- Проверки: разделы payments, tenants и security в scripts/rls-test.sql,
-- db:verify-seed, scripts/payments.test.ts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. План оплаты и график
-- -----------------------------------------------------------------------------
create table public.tuition_plans (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  student_id text not null,
  academic_year smallint not null
    constraint tuition_plans_year check (academic_year between 2000 and 2100),
  total numeric(12, 2) not null
    constraint tuition_plans_total check (total > 0 and total <= 100000000),
  discount numeric(12, 2) not null default 0
    constraint tuition_plans_discount check (discount >= 0 and discount <= total),
  comment text not null default ''
    constraint tuition_plans_comment_length check (char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  constraint tuition_plans_student_year_key unique (institution_id, student_id, academic_year),
  constraint tuition_plans_institution_id_id_key unique (institution_id, id),
  constraint tuition_plans_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete cascade
);

create table public.payment_schedule (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  plan_id uuid not null,
  due_date date not null,
  amount numeric(12, 2) not null
    constraint payment_schedule_amount check (amount > 0 and amount <= 100000000),
  constraint payment_schedule_plan_date_key unique (plan_id, due_date),
  constraint payment_schedule_plan_id_fkey foreign key (institution_id, plan_id)
    references public.tuition_plans (institution_id, id) on delete cascade
);
create index payment_schedule_plan on public.payment_schedule (institution_id, plan_id, due_date);

alter table public.tuition_plans enable row level security;
alter table public.payment_schedule enable row level security;
revoke all on public.tuition_plans from public, anon, authenticated;
revoke all on public.payment_schedule from public, anon, authenticated;
grant select, insert, update, delete on public.tuition_plans to authenticated;
grant select, insert, update, delete on public.payment_schedule to authenticated;

create policy "admin: all" on public.tuition_plans
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "student: own" on public.tuition_plans
  for select to authenticated
  using (student_id = (select public.current_student_id()));
create policy "institution: own" on public.tuition_plans
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.tuition_plans
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

create policy "admin: all" on public.payment_schedule
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
-- Студент: график своих планов (RLS tuition_plans отдаёт только свои)
create policy "student: own" on public.payment_schedule
  for select to authenticated
  using (plan_id in (select p.id from public.tuition_plans p));
create policy "institution: own" on public.payment_schedule
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.payment_schedule
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

create function public.tuition_plans_touch()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.comment := btrim(coalesce(new.comment, ''));
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger tuition_plans_touch before insert or update on public.tuition_plans
  for each row execute function public.tuition_plans_touch();

create trigger audit after insert or update or delete on public.tuition_plans
  for each row execute function public.write_audit_log();
create trigger audit after insert or update or delete on public.payment_schedule
  for each row execute function public.write_audit_log();

-- «150 000 ₸», «150 000,50 ₸» — для текстов уведомлений
create function public.money_text(p numeric)
returns text
language sql immutable set search_path = ''
as $$
  select regexp_replace(trunc(abs(p))::text, '(\d)(?=(\d{3})+$)', '\1 ', 'g')
      || case when abs(p) <> trunc(abs(p))
              then ',' || lpad((round((abs(p) - trunc(abs(p))) * 100))::int::text, 2, '0')
              else '' end
      || ' ₸'
$$;

-- Проверка суммы и графика (= tuitionPlanErrors() в lib/data/payments.ts,
-- те же тексты). null — всё верно.
create function public.tuition_schedule_error(p_total numeric, p_discount numeric, p_schedule jsonb)
returns text
language plpgsql immutable set search_path = ''
as $$
declare
  v_item jsonb;
  v_n int := 0;
  v_due date;
  v_amount numeric;
  v_sum numeric := 0;
  v_dates date[] := '{}';
begin
  if p_total is null or p_total <= 0 or p_total > 100000000 then
    return 'Сумма к оплате — больше 0 и не больше 100 000 000 ₸';
  end if;
  if p_total <> round(p_total, 2) then
    return 'Сумма к оплате — не больше двух знаков после запятой';
  end if;
  if p_discount is null or p_discount < 0 or p_discount > p_total or p_discount <> round(p_discount, 2) then
    return 'Скидка — от 0 до суммы к оплате';
  end if;
  if p_schedule is null or jsonb_typeof(p_schedule) <> 'array' then
    return 'График платежей не указан';
  end if;
  if jsonb_array_length(p_schedule) > 24 then
    return 'Не больше 24 платежей в графике';
  end if;
  for v_item in select x from jsonb_array_elements(p_schedule) x loop
    v_n := v_n + 1;
    begin
      v_due := (v_item ->> 'due')::date;
      v_amount := (v_item ->> 'amount')::numeric;
    exception when others then
      return format('Платёж %s: неверная дата или сумма', v_n);
    end;
    if v_due is null or v_due < date '2000-01-01' or v_due > date '2100-12-31' then
      return format('Платёж %s: неверная дата', v_n);
    end if;
    if v_amount is null or v_amount <= 0 or v_amount > 100000000 or v_amount <> round(v_amount, 2) then
      return format('Платёж %s: сумма — больше 0, не больше двух знаков после запятой', v_n);
    end if;
    if v_due = any (v_dates) then
      return format('Платёж %s: на дату %s уже есть платёж', v_n, to_char(v_due, 'DD.MM.YYYY'));
    end if;
    v_dates := v_dates || v_due;
    v_sum := v_sum + v_amount;
  end loop;
  if v_n > 0 and v_sum <> p_total - p_discount then
    return format('Сумма платежей графика (%s) должна быть равна сумме к оплате со скидкой (%s)',
                  public.money_text(v_sum), public.money_text(p_total - p_discount));
  end if;
  return null;
end;
$$;

-- План студента на учебный год: создать или заменить целиком (сумма, скидка,
-- комментарий, график). Только админ (RLS + проверка).
create function public.save_tuition_plan(
  p_student text, p_year int, p_total numeric, p_discount numeric,
  p_comment text, p_schedule jsonb
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_id uuid;
  v_err text;
  v_new jsonb;
  v_old jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'План оплаты задаёт только администратор' using errcode = '42501';
  end if;
  v_err := public.tuition_schedule_error(p_total, coalesce(p_discount, 0), p_schedule);
  if v_err is not null then
    raise exception '%', v_err using errcode = '23514';
  end if;
  if char_length(btrim(coalesce(p_comment, ''))) > 500 then
    raise exception 'Комментарий — не длиннее 500 символов' using errcode = '23514';
  end if;

  insert into public.tuition_plans (student_id, academic_year, total, discount, comment)
  values (p_student, p_year, p_total, coalesce(p_discount, 0), coalesce(p_comment, ''))
  on conflict (institution_id, student_id, academic_year) do update
    set total = excluded.total, discount = excluded.discount, comment = excluded.comment
  returning id into v_id;

  -- График — только если изменился (журнал не пополняется зря)
  select coalesce(jsonb_agg(jsonb_build_object('due', d, 'amount', a) order by d), '[]')
    into v_new
    from (select (x ->> 'due')::date d, (x ->> 'amount')::numeric(12, 2) a
            from jsonb_array_elements(p_schedule) x) s;
  select coalesce(jsonb_agg(jsonb_build_object('due', due_date, 'amount', amount) order by due_date), '[]')
    into v_old
    from public.payment_schedule where plan_id = v_id;
  if v_new is distinct from v_old then
    delete from public.payment_schedule where plan_id = v_id;
    insert into public.payment_schedule (plan_id, due_date, amount)
    select v_id, (x ->> 'due')::date, (x ->> 'amount')::numeric(12, 2)
      from jsonb_array_elements(p_schedule) x;
  end if;
  return v_id;
end;
$$;

-- «Применить к группе»: тот же план всем обучающимся студентам группы на
-- платной основе. Уже есть план на этот год — заменяется только при
-- p_replace. Ответ: { applied, replaced, skipped, students }.
create function public.apply_tuition_plan(
  p_group text, p_year int, p_total numeric, p_discount numeric,
  p_comment text, p_schedule jsonb, p_replace boolean default false
)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_student record;
  v_applied int := 0;
  v_replaced int := 0;
  v_skipped int := 0;
  v_err text;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'План оплаты задаёт только администратор' using errcode = '42501';
  end if;
  v_err := public.tuition_schedule_error(p_total, coalesce(p_discount, 0), p_schedule);
  if v_err is not null then
    raise exception '%', v_err using errcode = '23514';
  end if;
  for v_student in
    select s.id,
           exists (select 1 from public.tuition_plans p
                    where p.institution_id = s.institution_id and p.student_id = s.id
                      and p.academic_year = p_year) as has_plan
      from public.students s
      join public.student_funding f
        on f.institution_id = s.institution_id and f.student_id = s.id and f.funding = 'paid'
     where s.group_id = p_group and s.status = 'active' and s.archived_at is null
     order by s.id
  loop
    if v_student.has_plan and not coalesce(p_replace, false) then
      v_skipped := v_skipped + 1;
      continue;
    end if;
    perform public.save_tuition_plan(v_student.id, p_year, p_total, p_discount, p_comment, p_schedule);
    if v_student.has_plan then
      v_replaced := v_replaced + 1;
    else
      v_applied := v_applied + 1;
    end if;
  end loop;
  return jsonb_build_object('applied', v_applied, 'replaced', v_replaced, 'skipped', v_skipped,
                            'students', v_applied + v_replaced + v_skipped);
end;
$$;

-- Импорт из Excel: p_rows[] = { row, student_id, academic_year, total,
-- discount, schedule }. Каждая строка — в своей подтранзакции: строку,
-- которую база не приняла, пропускаем (как import_students).
create function public.import_tuition_plans(p_rows jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  r jsonb;
  v_exists boolean;
  v_added jsonb := '[]'::jsonb;
  v_updated jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  if not coalesce(public.is_admin(), false) then
    raise exception 'Импортировать может только администратор' using errcode = '42501';
  end if;
  for r in select x from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x loop
    begin
      select exists (select 1 from public.tuition_plans
                      where student_id = r ->> 'student_id'
                        and academic_year = (r ->> 'academic_year')::int) into v_exists;
      perform public.save_tuition_plan(
        r ->> 'student_id', (r ->> 'academic_year')::int, (r ->> 'total')::numeric,
        coalesce((r ->> 'discount')::numeric, 0), coalesce(r ->> 'comment', ''),
        coalesce(r -> 'schedule', '[]'::jsonb));
      if v_exists then
        v_updated := v_updated || jsonb_build_array(r -> 'row');
      else
        v_added := v_added || jsonb_build_array(r -> 'row');
      end if;
    exception when others then
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object('row', r -> 'row', 'code', sqlstate, 'message', sqlerrm));
    end;
  end loop;
  -- Журнал — построчно (триггер audit на tuition_plans и payment_schedule)
  return jsonb_build_object('added', v_added, 'updated', v_updated, 'failed', v_failed);
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Чеки
-- -----------------------------------------------------------------------------
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  student_id text not null,
  plan_id uuid not null,
  -- Сумма, которую заявил студент
  amount numeric(12, 2) not null
    constraint payments_amount check (amount > 0 and amount <= 100000000),
  paid_on date not null,
  storage_path text not null constraint payments_storage_path_key unique,
  file_name text not null
    constraint payments_file_name_length check (char_length(file_name) between 1 and 200),
  size_bytes bigint not null
    constraint payments_size check (size_bytes between 1 and 5242880),
  mime_type text not null
    constraint payments_mime check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  status text not null default 'pending'
    constraint payments_status_value check (status in ('pending', 'confirmed', 'rejected', 'annulled')),
  -- Сумма, которую подтвердил админ (может исправить заявленную)
  confirmed_amount numeric(12, 2)
    constraint payments_confirmed_amount check (confirmed_amount > 0 and confirmed_amount <= 100000000),
  reject_reason text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  annul_reason text,
  annulled_at timestamptz,
  annulled_by uuid,
  submitted_by uuid,
  created_at timestamptz not null default now(),
  constraint payments_state check (
    (status = 'pending' and confirmed_amount is null and reviewed_at is null
       and reject_reason is null and annulled_at is null and annul_reason is null)
    or (status = 'confirmed' and confirmed_amount is not null and reviewed_at is not null
       and reject_reason is null and annulled_at is null and annul_reason is null)
    or (status = 'rejected' and confirmed_amount is null and reviewed_at is not null
       and char_length(btrim(reject_reason)) between 3 and 500 and annulled_at is null)
    or (status = 'annulled' and confirmed_amount is not null and reviewed_at is not null
       and annulled_at is not null and char_length(btrim(annul_reason)) between 3 and 500)),
  constraint payments_institution_id_id_key unique (institution_id, id),
  -- Финансовые записи не удаляются вместе со студентом или планом
  constraint payments_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on delete restrict,
  constraint payments_plan_id_fkey foreign key (institution_id, plan_id)
    references public.tuition_plans (institution_id, id) on delete restrict
);
create index payments_student on public.payments (institution_id, student_id, created_at desc);
create index payments_plan on public.payments (plan_id, status);
create index payments_pending on public.payments (institution_id, created_at) where status = 'pending';

alter table public.payments enable row level security;
revoke all on public.payments from public, anon, authenticated;
-- insert — только сервер (секретный ключ) после проверки файла; delete — никому
grant select, update on public.payments to authenticated;

create policy "admin: read" on public.payments
  for select to authenticated
  using ((select public.is_admin()));
create policy "admin: review" on public.payments
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "student: own" on public.payments
  for select to authenticated
  using (student_id = (select public.current_student_id()));
create policy "institution: own" on public.payments
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.payments
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Лимиты (= PAYMENT_PENDING_MAX, PAYMENT_DAILY_MAX в lib/data/payments.ts)
create function public.payment_pending_max()
returns integer language sql immutable set search_path = '' as $$ select 5 $$;
create function public.payment_daily_max()
returns integer language sql immutable set search_path = '' as $$ select 10 $$;

-- Новый чек: всё, кроме суммы, даты и файла, ставит база
create function public.payments_submit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_student public.students;
  v_funding text;
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_count int;
begin
  -- Клиентам insert не выдан; на всякий случай — явный отказ
  if current_setting('role', true) in ('anon', 'authenticated') then
    raise exception 'Чек загружается только через приложение' using errcode = '42501';
  end if;
  select * into v_student from public.students
   where institution_id = new.institution_id and id = new.student_id;
  if v_student.id is null then
    raise exception 'Студент не найден' using errcode = '42501';
  end if;
  if v_student.archived_at is not null or v_student.status <> 'active' then
    raise exception 'Чеки принимаются только у обучающихся студентов' using errcode = '42501';
  end if;
  select funding into v_funding from public.student_funding
   where institution_id = new.institution_id and student_id = new.student_id;
  if v_funding is distinct from 'paid' then
    raise exception 'Оплата не требуется: студент обучается не на платной основе' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.tuition_plans
                  where institution_id = new.institution_id and id = new.plan_id
                    and student_id = new.student_id) then
    raise exception 'План оплаты не найден' using errcode = 'P0001';
  end if;
  if v_student.profile_id is null
     or new.storage_path not like new.institution_id::text || '/' || v_student.profile_id::text || '/%'
     or not exists (select 1 from storage.objects
                     where bucket_id = 'payment-receipts' and name = new.storage_path) then
    raise exception 'Файл чека не найден' using errcode = '42501';
  end if;
  if new.paid_on > v_today then
    raise exception 'Дата оплаты не может быть в будущем' using errcode = '23514';
  end if;
  if new.paid_on < date '2000-01-01' then
    raise exception 'Неверная дата оплаты' using errcode = '23514';
  end if;

  -- Лимиты — по очереди у студента (одновременные загрузки)
  perform pg_advisory_xact_lock(hashtextextended(
    'payments:' || new.institution_id::text || ':' || new.student_id, 0));
  select count(*) into v_count from public.payments
   where institution_id = new.institution_id and student_id = new.student_id and status = 'pending';
  if v_count >= public.payment_pending_max() then
    raise exception 'Не больше % чеков на проверке — дождитесь решения учебной части',
      public.payment_pending_max() using errcode = 'P0001';
  end if;
  select count(*) into v_count from public.payments
   where institution_id = new.institution_id and student_id = new.student_id
     and created_at > now() - interval '1 day';
  if v_count >= public.payment_daily_max() then
    raise exception 'Не больше % чеков в сутки — попробуйте завтра',
      public.payment_daily_max() using errcode = 'P0001';
  end if;

  new.id := coalesce(new.id, gen_random_uuid());
  new.file_name := btrim(new.file_name);
  new.status := 'pending';
  new.confirmed_amount := null;
  new.reject_reason := null;
  new.reviewed_at := null;
  new.reviewed_by := null;
  new.annul_reason := null;
  new.annulled_at := null;
  new.annulled_by := null;
  new.created_at := now();
  return new;
end;
$$;
revoke execute on function public.payments_submit() from public, anon, authenticated;

create trigger payments_submit before insert on public.payments
  for each row execute function public.payments_submit();

-- Проверка: pending → confirmed (сумму можно исправить) | rejected (с
-- причиной); confirmed → annulled (с причиной). Больше ничего не меняется.
create function public.payments_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_review constant text[] := array['status', 'confirmed_amount', 'reject_reason', 'reviewed_at', 'reviewed_by'];
  v_annul constant text[] := array['status', 'annul_reason', 'annulled_at', 'annulled_by'];
begin
  if current_setting('role', true) in ('anon', 'authenticated') and not public.is_admin() then
    raise exception 'Проверяет чеки только администратор' using errcode = '42501';
  end if;
  if old.status = 'pending' and new.status in ('confirmed', 'rejected') then
    if to_jsonb(new) - v_review <> to_jsonb(old) - v_review then
      raise exception 'Чек нельзя изменить — только подтвердить или отклонить' using errcode = '42501';
    end if;
    if new.status = 'confirmed' then
      new.confirmed_amount := coalesce(new.confirmed_amount, old.amount);
      if new.confirmed_amount <= 0 or new.confirmed_amount > 100000000
         or new.confirmed_amount <> round(new.confirmed_amount, 2) then
        raise exception 'Подтверждённая сумма — больше 0 и не больше 100 000 000 ₸' using errcode = '23514';
      end if;
      new.reject_reason := null;
    else
      new.reject_reason := btrim(coalesce(new.reject_reason, ''));
      if char_length(new.reject_reason) not between 3 and 500 then
        raise exception 'Укажите причину отклонения (от 3 до 500 символов)' using errcode = '23514';
      end if;
      new.confirmed_amount := null;
    end if;
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
    return new;
  end if;
  if old.status = 'confirmed' and new.status = 'annulled' then
    if to_jsonb(new) - v_annul <> to_jsonb(old) - v_annul then
      raise exception 'Подтверждённый платёж нельзя изменить — только аннулировать' using errcode = '42501';
    end if;
    new.annul_reason := btrim(coalesce(new.annul_reason, ''));
    if char_length(new.annul_reason) not between 3 and 500 then
      raise exception 'Укажите причину аннулирования (от 3 до 500 символов)' using errcode = '23514';
    end if;
    new.annulled_at := now();
    new.annulled_by := auth.uid();
    return new;
  end if;
  if old.status = 'pending' then
    raise exception 'Чек нельзя изменить — только подтвердить или отклонить' using errcode = '42501';
  elsif old.status = 'confirmed' then
    raise exception 'Подтверждённый платёж нельзя изменить — только аннулировать' using errcode = '42501';
  end if;
  raise exception 'Чек уже проверен — изменить нельзя' using errcode = '42501';
end;
$$;
revoke execute on function public.payments_guard() from public, anon, authenticated;

create trigger payments_guard before update on public.payments
  for each row execute function public.payments_guard();

create trigger audit after insert or update on public.payments
  for each row execute function public.write_audit_log();

-- Загрузка файла чека (политика Storage): вошедший студент на платной
-- основе, меньше 5 чеков на проверке и меньше 10 файлов в его папке за час.
-- Без параметров — всё из сессии.
create function public.payment_receipt_upload_ok()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
     and exists (
       select 1 from public.students s
         join public.student_funding f
           on f.institution_id = s.institution_id and f.student_id = s.id and f.funding = 'paid'
        where s.institution_id = public.current_institution()
          and s.id = public.current_student_id()
          and s.profile_id = auth.uid()
          and s.status = 'active' and s.archived_at is null)
     and (select count(*) from public.payments p
           where p.institution_id = public.current_institution()
             and p.student_id = public.current_student_id()
             and p.status = 'pending') < public.payment_pending_max()
     and (select count(*) from storage.objects o
           where o.bucket_id = 'payment-receipts'
             and o.name like public.current_institution()::text || '/' || auth.uid()::text || '/%'
             and o.created_at > now() - interval '1 hour') < public.payment_daily_max()
$$;
revoke execute on function public.payment_receipt_upload_ok() from public, anon;
grant execute on function public.payment_receipt_upload_ok() to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Уведомления
-- -----------------------------------------------------------------------------
alter table public.inbox drop constraint inbox_kind_check;
alter table public.inbox add constraint inbox_kind_check check (kind in (
  'grade', 'lesson_score', 'assignment_new', 'submission_reviewed',
  'test_published', 'test_review', 'absent', 'deadline',
  'submission_new', 'announcement', 'support',
  'payment', 'payment_due', 'payment_review'
));

-- Админам учреждения: «Чеки на проверке: N» (одно непрочитанное на админа);
-- очередь опустела — уведомление убирается
create function public.payments_notify_admins(p_inst uuid, p_body text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_pending int;
  v_admin uuid;
begin
  select count(*) into v_pending from public.payments
   where institution_id = p_inst and status = 'pending';
  for v_admin in
    select id from public.profiles
     where institution_id = p_inst and role = 'admin' and not is_developer
  loop
    if v_pending = 0 then
      perform public.unnotify(v_admin, 'payment-review');
    elsif p_body is not null then
      perform public.notify(v_admin, 'payment_review', 'Чеки на проверке: ' || v_pending,
        p_body, 'payment-review', '{}'::jsonb, 'payment-review', 'merge');
    else
      update public.inbox set title = 'Чеки на проверке: ' || v_pending
       where profile_id = v_admin and key = 'payment-review' and read_at is null;
    end if;
  end loop;
end;
$$;
revoke execute on function public.payments_notify_admins(uuid, text) from public, anon, authenticated;

create function public.payments_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid := public.student_profile(new.institution_id, new.student_id);
  v_name text;
  v_what text := 'Чек на ' || public.money_text(new.amount) || ' от '
                 || to_char(new.paid_on, 'DD.MM.YYYY');
  v_ref jsonb := jsonb_build_object('paymentId', new.id);
begin
  if tg_op = 'INSERT' then
    select full_name into v_name from public.students
     where institution_id = new.institution_id and id = new.student_id;
    perform public.payments_notify_admins(new.institution_id,
      'Новый чек: ' || coalesce(v_name, new.student_id) || ' — ' || public.money_text(new.amount));
    return new;
  end if;
  if old.status = new.status then
    return new;
  end if;
  if new.status = 'confirmed' then
    perform public.notify(v_profile, 'payment', 'Оплата подтверждена',
      v_what || ' подтверждён'
        || case when new.confirmed_amount <> new.amount
                then ' на сумму ' || public.money_text(new.confirmed_amount) else '' end || '.',
      'payment', v_ref, 'payment:' || new.id, 'merge');
  elsif new.status = 'rejected' then
    perform public.notify(v_profile, 'payment', 'Чек отклонён',
      v_what || ' отклонён: ' || new.reject_reason,
      'payment', v_ref, 'payment:' || new.id, 'merge');
  elsif new.status = 'annulled' then
    perform public.notify(v_profile, 'payment', 'Платёж аннулирован',
      v_what || ' аннулирован: ' || new.annul_reason,
      'payment', v_ref, 'payment:' || new.id, 'merge');
  end if;
  if old.status = 'pending' then
    perform public.payments_notify_admins(new.institution_id, null);
  end if;
  return new;
end;
$$;
revoke execute on function public.payments_notify() from public, anon, authenticated;

create trigger payments_notify after insert or update of status on public.payments
  for each row execute function public.payments_notify();

-- Напоминания: платёж графика не закрыт (подтверждённые закрывают платежи
-- по порядку дат — как tuitionSummary()), до срока 3 дня и меньше — «скоро»,
-- срок прошёл (не старше 30 дней) — «просрочен». Каждое — один раз.
create function public.notify_payment_reminders()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_row record;
  v_n int := 0;
  v_left numeric;
begin
  for v_row in
    with paid as (
      select plan_id, sum(confirmed_amount) as amount
        from public.payments where status = 'confirmed' group by plan_id
    ), items as (
      select s.id, s.institution_id, s.plan_id, s.due_date, s.amount,
             sum(s.amount) over (partition by s.plan_id order by s.due_date, s.id) as cum
        from public.payment_schedule s
    )
    select i.id, i.due_date, i.amount, i.cum, coalesce(pd.amount, 0) as paid, st.profile_id
      from items i
      join public.tuition_plans p on p.institution_id = i.institution_id and p.id = i.plan_id
      join public.students st
        on st.institution_id = p.institution_id and st.id = p.student_id
       and st.status = 'active' and st.archived_at is null and st.profile_id is not null
      join public.student_funding f
        on f.institution_id = st.institution_id and f.student_id = st.id and f.funding = 'paid'
      left join paid pd on pd.plan_id = i.plan_id
     where i.cum > coalesce(pd.amount, 0)
       and i.due_date between v_today - 30 and v_today + 3
  loop
    v_left := least(v_row.amount, v_row.cum - v_row.paid);
    if v_row.due_date < v_today then
      perform public.notify(v_row.profile_id, 'payment_due', 'Платёж просрочен',
        'Платёж ' || public.money_text(v_left) || ' — срок был ' || to_char(v_row.due_date, 'DD.MM.YYYY')
          || '. Загрузите чек в разделе «Оплата».',
        'payment', jsonb_build_object('scheduleId', v_row.id), 'payment-overdue:' || v_row.id, 'once');
    else
      perform public.notify(v_row.profile_id, 'payment_due', 'Скоро платёж',
        'Платёж ' || public.money_text(v_left) || ' до ' || to_char(v_row.due_date, 'DD.MM.YYYY') || '.',
        'payment', jsonb_build_object('scheduleId', v_row.id), 'payment-due:' || v_row.id, 'once');
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.notify_payment_reminders() from public, anon, authenticated;

-- Раз в час (pg_cron inbox-maintenance): + напоминания об оплате
create or replace function public.inbox_maintenance()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.notify_deadlines();
  perform public.notify_payment_reminders();
  delete from public.inbox where created_at < now() - interval '90 days';
end;
$$;
revoke execute on function public.inbox_maintenance() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Storage: чеки (payment-receipts)
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-receipts', 'payment-receipts', false, 5242880,
        array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Студент: только в свою папку {institution_id}/{uid}/ и в пределах лимитов
create policy "payment-receipts: student upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'payment-receipts'
    and (storage.foldername(name))[1] = (select public.current_institution())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and public.payment_receipt_upload_ok()
  );

-- Читает тот, кому виден чек (студент — свой, админ — своего учреждения).
-- Изменить и удалить — только сервер.
create policy "payment-receipts: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-receipts'
    and exists (select 1 from public.payments p where p.storage_path = objects.name)
  );

-- Учреждение файла: первая папка — {institution_id}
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
  elsif p_bucket in ('certificates', 'certificate-assets', 'payment-receipts') then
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
  using (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates',
                           'certificate-assets', 'payment-receipts')
         or public.file_institution(bucket_id, name) = (select public.current_institution()))
  with check (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates',
                                'certificate-assets', 'payment-receipts')
              or public.file_institution(bucket_id, name) = (select public.current_institution()));

-- -----------------------------------------------------------------------------
-- 5. Выгрузка должников в Excel — в audit_log (EXPORT payments)
-- -----------------------------------------------------------------------------
create or replace function public.log_export(p_table text, p_ids text[], p_format text default 'xlsx')
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Только администратор может выгружать списки';
  end if;
  if p_table not in ('students', 'teachers', 'analytics', 'certificates', 'payments') then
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
