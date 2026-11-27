-- =============================================================================
-- Банк вопросов: большие импорты (Платонус) и лимиты учреждения.
--
-- Было (20261130120000_exam_bank): не больше 1000 вопросов в банке (count на
-- каждую вставленную строку — O(n²) на большом импорте), вопрос до 2000
-- символов, вариант до 500, exam_bank_import — до 1000 вопросов за вызов,
-- ИИ — 10 задач и 150 пачек в час на пользователя.
--
-- Стало:
--   * Вопрос и вариант — до 20 000 символов (только защита от мусора).
--   * institution_settings:
--       exam_bank_max_questions  — вопросов в банке (по умолчанию 20 000);
--       exam_bank_max_file_mb    — размер файла импорта, проверяет браузер
--                                  (по умолчанию 50);
--       ai_daily_question_limit  — вопросов ИИ-обработки банка на учреждение
--                                  за сутки по Алматы (по умолчанию 1500;
--                                  0 — ИИ для банка выключен).
--     Читают все своего учреждения, меняет только админ (право update на
--     колонки, политики institution_settings — как у остальных колонок).
--   * Предел банка проверяется один раз на оператор insert (statement-
--     триггер с transition table), а не count на каждую строку.
--   * exam_bank_import — один insert (клиент шлёт порциями по 500; за вызов —
--     не больше 1000).
--   * Дневной лимит ИИ учреждения: take_exam_bank_ai(profile, n) — только
--     секретным ключом из /api/ai/exam-bank (под сессией пользователь мог бы
--     израсходовать лимит коллег), остаток — exam_bank_ai_left() под
--     сессией преподавателя / админа. Учёт — ai_rate_events (feature
--     exam-bank-questions, новые колонки institution_id и items), возврат при
--     «перегружен» — прежний refund_ai_quota.
--   * Часовые лимиты пользователя подняты: 30 задач и 300 пачек в час
--     (= BANK_AI_JOBS_PER_HOUR / BANK_AI_BATCHES_PER_HOUR в lib/exams/bank-ai.ts,
--     сверяет scripts/exam-bank-limits.test.ts).
--
-- ПОРЯДОК ВЫКАТА: после 20261130120000_exam_bank, до или после кода. Код без
-- миграции: настройки — значения по умолчанию, но база ещё держит 1000
-- вопросов и 2000 символов (импорт сверх них — ошибка базы на порции),
-- дневного лимита нет. Миграция без кода: старый клиент шлёт ≤ 1000 за раз.
-- Проверки: раздел exam_bank_limits в scripts/rls-test.sql, db:verify-seed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Настройки учреждения
-- -----------------------------------------------------------------------------
alter table public.institution_settings
  add column if not exists exam_bank_max_questions integer not null default 20000,
  add column if not exists exam_bank_max_file_mb integer not null default 50,
  add column if not exists ai_daily_question_limit integer not null default 1500;

alter table public.institution_settings
  add constraint institution_settings_exam_bank_max_questions_check
    check (exam_bank_max_questions between 100 and 100000),
  add constraint institution_settings_exam_bank_max_file_mb_check
    check (exam_bank_max_file_mb between 1 and 200),
  add constraint institution_settings_ai_daily_question_limit_check
    check (ai_daily_question_limit between 0 and 100000);

grant update (exam_bank_max_questions, exam_bank_max_file_mb, ai_daily_question_limit)
  on public.institution_settings to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Вопросы: длина и предел банка
-- -----------------------------------------------------------------------------
alter table public.exam_bank_questions drop constraint exam_bank_questions_text_length;
alter table public.exam_bank_questions add constraint exam_bank_questions_text_length
  check (char_length(text) between 1 and 20000);

create or replace function public.exam_bank_questions_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_options jsonb := '[]'::jsonb;
  v_item jsonb;
  v_text text;
  v_seen text[] := '{}';
  v_status text;
begin
  new.text := btrim(replace(coalesce(new.text, ''), '**', ''));
  new.topic := public.exam_clean_text(new.topic);
  new.explanation := btrim(replace(coalesce(new.explanation, ''), '**', ''));
  if new.text = '' then
    raise exception 'Пустой текст вопроса' using errcode = '23514';
  end if;
  if jsonb_typeof(new.options) is distinct from 'array' then
    raise exception 'Варианты ответа — список' using errcode = '23514';
  end if;
  for v_item in select value from jsonb_array_elements(new.options) loop
    if jsonb_typeof(v_item) <> 'string' then
      raise exception 'Вариант ответа — текст' using errcode = '23514';
    end if;
    v_text := btrim(replace(v_item #>> '{}', '**', ''));
    if v_text = '' then
      raise exception 'Пустой вариант ответа' using errcode = '23514';
    end if;
    if char_length(v_text) > 20000 then
      raise exception 'Вариант ответа длиннее 20000 символов' using errcode = '23514';
    end if;
    if lower(v_text) = any (v_seen) then
      raise exception 'Варианты ответа повторяются' using errcode = '23514';
    end if;
    v_seen := v_seen || lower(v_text);
    v_options := v_options || to_jsonb(v_text);
  end loop;
  new.options := v_options;
  if new.answer_source <> 'ai' then
    new.ai_confidence := null;
    new.confirmed := true;
  elsif tg_op = 'INSERT' or new.correct is distinct from old.correct then
    -- Ответ ИИ (новый или заменённый ИИ) подтверждает только человек
    new.confirmed := false;
  end if;
  if tg_op = 'INSERT' then
    -- Предел банка — exam_bank_questions_limit (раз на оператор)
    new.created_at := now();
  else
    new.institution_id := old.institution_id;
    new.bank_id := old.bank_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  select b.status into v_status from public.exam_banks b
   where b.institution_id = new.institution_id and b.id = new.bank_id;
  if v_status = 'published'
     and not public.exam_bank_question_ready(new.correct, new.answer_source, new.confirmed) then
    raise exception 'Материалы опубликованы: у вопроса должен быть подтверждённый правильный ответ. Снимите материалы с публикации, чтобы оставить вопрос без ответа'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

-- Предел банка (настройка учреждения): раз на оператор insert
create function public.exam_bank_questions_limit()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
begin
  for v_row in
    select n.institution_id, n.bank_id,
           (select count(*) from public.exam_bank_questions q
             where q.institution_id = n.institution_id and q.bank_id = n.bank_id) as total,
           coalesce((select s.exam_bank_max_questions from public.institution_settings s
                      where s.institution_id = n.institution_id), 20000) as max_questions
      from (select distinct institution_id, bank_id from new_rows) n
  loop
    if v_row.total > v_row.max_questions then
      raise exception 'В материалах экзамена не больше % вопросов (настройка учреждения)', v_row.max_questions
        using errcode = '23514';
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.exam_bank_questions_limit() from public, anon, authenticated;
create trigger exam_bank_questions_limit after insert on public.exam_bank_questions
  referencing new table as new_rows
  for each statement execute function public.exam_bank_questions_limit();

-- -----------------------------------------------------------------------------
-- 3. Импорт: один insert, порция до 1000
-- -----------------------------------------------------------------------------
create or replace function public.exam_bank_import(p_exam uuid, p_questions jsonb, p_replace boolean default false)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_bank record;
  v_pos int;
  v_n int;
  v_unready boolean;
begin
  if not public.exam_bank_editor(p_exam) then
    raise exception 'Нет доступа к материалам этого экзамена' using errcode = '42501';
  end if;
  if jsonb_typeof(p_questions) is distinct from 'array' then
    raise exception 'Нет вопросов' using errcode = '22023';
  end if;
  if jsonb_array_length(p_questions) > 1000 then
    raise exception 'За один раз — не больше 1000 вопросов: загружайте порциями' using errcode = '22023';
  end if;

  select b.id, b.status into v_bank from public.exam_banks b
   where b.institution_id = public.current_institution() and b.exam_id = p_exam;
  if not found then
    insert into public.exam_banks (exam_id) values (p_exam) returning id, status into v_bank;
  end if;

  v_unready := exists (
    select 1 from jsonb_array_elements(p_questions) q
     where not public.exam_bank_question_ready(
       nullif(q ->> 'correct', '')::smallint,
       coalesce(q ->> 'answer_source', 'teacher'),
       coalesce(q ->> 'answer_source', 'teacher') <> 'ai'));
  if p_replace or (v_unready and v_bank.status = 'published') then
    update public.exam_banks set status = 'draft' where id = v_bank.id;
    v_bank.status := 'draft';
  end if;
  if p_replace then
    delete from public.exam_bank_questions where bank_id = v_bank.id;
  end if;

  select coalesce(max(position), 0) into v_pos from public.exam_bank_questions where bank_id = v_bank.id;
  insert into public.exam_bank_questions
    (bank_id, position, text, options, correct, topic, explanation, answer_source, ai_confidence)
  select v_bank.id, v_pos + q.n, coalesce(q.v ->> 'text', ''), coalesce(q.v -> 'options', '[]'::jsonb),
         nullif(q.v ->> 'correct', '')::smallint, coalesce(q.v ->> 'topic', ''),
         coalesce(q.v ->> 'explanation', ''), coalesce(q.v ->> 'answer_source', 'teacher'),
         nullif(q.v ->> 'ai_confidence', '')
    from jsonb_array_elements(p_questions) with ordinality as q(v, n)
   order by q.n;
  get diagnostics v_n = row_count;
  return jsonb_build_object('bank_id', v_bank.id, 'added', v_n, 'status', v_bank.status);
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Дневной лимит ИИ учреждения
-- -----------------------------------------------------------------------------
alter table public.ai_rate_events
  add column if not exists institution_id uuid references public.institutions (id) on delete cascade,
  add column if not exists items integer not null default 1 check (items between 1 and 1000);
create index if not exists ai_rate_events_institution_feature
  on public.ai_rate_events (institution_id, feature, created_at desc)
  where institution_id is not null;

alter table public.ai_rate_events drop constraint if exists ai_rate_events_feature_check;
alter table public.ai_rate_events add constraint ai_rate_events_feature_check
  check (feature in ('blink', 'generate', 'regenerate', 'exam-bank', 'exam-bank-batch',
                     'exam-bank-questions'));

-- Начало суток по Алматы
create function public.exam_bank_ai_day_start()
returns timestamptz
language sql stable set search_path = ''
as $$
  select (date_trunc('day', now() at time zone 'Asia/Almaty')) at time zone 'Asia/Almaty'
$$;
revoke execute on function public.exam_bank_ai_day_start() from public, anon, authenticated;

create function public.exam_bank_ai_usage_of(p_inst uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  with lim as (
    select coalesce((select s.ai_daily_question_limit from public.institution_settings s
                      where s.institution_id = p_inst), 1500) as v
  ), used as (
    select coalesce(sum(e.items), 0)::int as v from public.ai_rate_events e
     where e.institution_id = p_inst and e.feature = 'exam-bank-questions'
       and e.created_at >= public.exam_bank_ai_day_start()
  )
  select jsonb_build_object('limit', lim.v, 'used', used.v,
                            'remaining', greatest(0, lim.v - used.v))
    from lim, used
$$;
revoke execute on function public.exam_bank_ai_usage_of(uuid) from public, anon, authenticated;

-- Остаток на сегодня — преподавателю и админу своего учреждения
create function public.exam_bank_ai_left()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_role text;
  v_inst uuid;
begin
  select p.role::text, p.institution_id into v_role, v_inst from public.profiles p
   where p.id = auth.uid();
  if v_inst is null or v_role not in ('teacher', 'admin') then
    raise exception 'Нет доступа' using errcode = '42501';
  end if;
  return public.exam_bank_ai_usage_of(v_inst);
end;
$$;
revoke execute on function public.exam_bank_ai_left() from public, anon;
grant execute on function public.exam_bank_ai_left() to authenticated;

-- Списать p_items вопросов (только секретным ключом, после проверок маршрута)
create function public.take_exam_bank_ai(p_profile uuid, p_items int)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inst uuid;
  v_usage jsonb;
begin
  if p_items is null or p_items < 1 or p_items > 1000 then
    raise exception 'Неверное число вопросов' using errcode = '22023';
  end if;
  select p.institution_id into v_inst from public.profiles p
   where p.id = p_profile and p.role in ('teacher', 'admin');
  if v_inst is null then
    raise exception 'Нет доступа' using errcode = '42501';
  end if;
  -- Параллельные запросы учреждения — по очереди
  perform pg_advisory_xact_lock(hashtext('exam_bank_ai:' || v_inst::text));
  v_usage := public.exam_bank_ai_usage_of(v_inst);
  if (v_usage ->> 'remaining')::int < p_items then
    return v_usage || jsonb_build_object('ok', false);
  end if;
  insert into public.ai_rate_events (profile_id, feature, institution_id, items, created_at)
  values (p_profile, 'exam-bank-questions', v_inst, p_items, now());
  return jsonb_build_object('ok', true,
    'limit', (v_usage ->> 'limit')::int,
    'used', (v_usage ->> 'used')::int + p_items,
    'remaining', (v_usage ->> 'remaining')::int - p_items);
end;
$$;
revoke execute on function public.take_exam_bank_ai(uuid, int) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. Часовые лимиты пользователя: 30 задач и 300 пачек в час
-- -----------------------------------------------------------------------------
create or replace function public.take_ai_quota(p_feature text)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_cooldown int;
  v_per_hour int;
  v_per_day int;
  v_now timestamptz := now();
  v_last timestamptz;
  v_count int;
  v_oldest timestamptz;
begin
  if v_uid is null then
    raise exception 'Войдите в аккаунт' using errcode = '42501';
  end if;
  select p.role::text into v_role from public.profiles p
   where p.id = v_uid and p.institution_id is not null;

  if p_feature = 'blink' and v_role = 'student' then
    v_cooldown := 3; v_per_hour := 30; v_per_day := 100;
  elsif p_feature = 'blink' and v_role = 'teacher' then
    v_cooldown := 3; v_per_hour := 60; v_per_day := 200;
  elsif p_feature = 'generate' and v_role = 'teacher' then
    v_cooldown := 10;
  elsif p_feature = 'regenerate' and v_role = 'teacher' then
    v_cooldown := 3;
  elsif p_feature = 'exam-bank' and v_role in ('teacher', 'admin') then
    v_cooldown := 2; v_per_hour := 30;
  elsif p_feature = 'exam-bank-batch' and v_role in ('teacher', 'admin') then
    v_cooldown := 1; v_per_hour := 300;
  else
    raise exception 'Нет доступа' using errcode = '42501';
  end if;

  -- Параллельные запросы одного пользователя — по очереди
  perform pg_advisory_xact_lock(hashtext('ai_quota:' || v_uid::text || ':' || p_feature));

  select max(created_at) into v_last from public.ai_rate_events
   where profile_id = v_uid and feature = p_feature;
  if v_last is not null and v_last > v_now - make_interval(secs => v_cooldown) then
    return jsonb_build_object('ok', false, 'reason', 'cooldown', 'retry_after',
      greatest(1, ceil(extract(epoch from v_last + make_interval(secs => v_cooldown) - v_now)))::int);
  end if;

  if v_per_hour is not null then
    select count(*), min(created_at) into v_count, v_oldest from public.ai_rate_events
     where profile_id = v_uid and feature = p_feature and created_at > v_now - interval '1 hour';
    if v_count >= v_per_hour then
      return jsonb_build_object('ok', false, 'reason', 'hour', 'retry_after',
        greatest(1, ceil(extract(epoch from v_oldest + interval '1 hour' - v_now)))::int);
    end if;
  end if;

  if v_per_day is not null then
    select count(*), min(created_at) into v_count, v_oldest from public.ai_rate_events
     where profile_id = v_uid and feature = p_feature and created_at > v_now - interval '24 hours';
    if v_count >= v_per_day then
      return jsonb_build_object('ok', false, 'reason', 'day', 'retry_after',
        greatest(1, ceil(extract(epoch from v_oldest + interval '24 hours' - v_now)))::int);
    end if;
  end if;

  insert into public.ai_rate_events (profile_id, feature, created_at)
  values (v_uid, p_feature, v_now);
  -- Старше суток для лимитов не нужны
  delete from public.ai_rate_events
   where profile_id = v_uid and created_at < v_now - interval '25 hours';
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.take_ai_quota(text) from public, anon;
grant execute on function public.take_ai_quota(text) to authenticated;
