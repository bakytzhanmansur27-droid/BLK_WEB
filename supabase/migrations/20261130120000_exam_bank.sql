-- =============================================================================
-- Банк вопросов к экзамену — единственный источник подготовки.
--
-- Было (20261128120000_exams): пул подготовки — вопросы и ключи завершённых
-- тестов модуля экзамена (exams.module_id); преподаватель группы сам создавал
-- и менял экзамены; exam_practice_pool отдавал ключи студенту.
--
-- Стало:
--   * Экзамены создаёт, меняет и удаляет только админ учреждения.
--     Преподаватель читает экзамены своих групп и те, где он назначен
--     (exams.teacher_id). exams.module_id остаётся в базе (nullable), но
--     больше нигде не используется.
--   * exam_banks — один банк на экзамен (черновик / опубликован),
--     exam_bank_questions — вопросы: текст, варианты (2–6), индекс
--     правильного (null — ответ не указан), тема, пояснение, откуда ответ
--     (teacher / file / ai), уверенность ИИ, подтверждён ли.
--   * Править банк может «редактор» экзамена — exam_bank_editor(): админ
--     учреждения или назначенный преподаватель. Студенту таблицы закрыты
--     целиком: пул (без ключей и полей ИИ) — exam_practice_pool, проверка
--     ответа — check_exam_answer / submit_exam_practice (балл считает база).
--   * Опубликовать нельзя, пока есть вопрос без ответа или ответ ИИ без
--     подтверждения (триггер exam_banks_guard); такой вопрос нельзя оставить
--     и в опубликованном банке. Новый ответ ИИ всегда не подтверждён.
--   * Публикация — уведомление студентам группы (тип exam, раз на публикацию).
--   * Лимиты ИИ: take_ai_quota('exam-bank') — 10 задач в час,
--     'exam-bank-batch' — 150 пачек в час (преподаватель и админ).
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода (после 20261129120000).
-- Старый клиент с новой схемой: пул приходит в новом формате — раздел
-- подготовки пишет «Пока нет данных»; создание экзамена преподавателем —
-- отказ RLS. Проверки: разделы exams, exam_bank, tenants и security в
-- scripts/rls-test.sql, scripts/exam-bank.test.ts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Экзамены: создаёт и меняет только админ
-- -----------------------------------------------------------------------------
drop policy if exists "teacher: own groups and modules" on public.exams;
create policy "teacher: read own" on public.exams
  for select to authenticated
  using (
    group_id in (select public.my_teaching_groups())
    or (teacher_id is not null and teacher_id = (select public.current_teacher_id()))
  );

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
  return null;
end;
$$;
revoke execute on function public.exam_access(uuid) from public, anon, authenticated;

-- Кто правит материалы экзамена: админ учреждения или назначенный преподаватель
create function public.exam_bank_editor(p_exam uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.exams e
     where e.institution_id = public.current_institution() and e.id = p_exam
       and (public.is_admin()
            or (e.teacher_id is not null and e.teacher_id = public.current_teacher_id()))
  )
$$;
revoke execute on function public.exam_bank_editor(uuid) from public, anon;
grant execute on function public.exam_bank_editor(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. Банк и вопросы
-- -----------------------------------------------------------------------------
create table public.exam_banks (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  exam_id uuid not null,
  owner_id uuid default auth.uid() references public.profiles (id) on delete set null,
  status text not null default 'draft'
    constraint exam_banks_status_check check (status in ('draft', 'published')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_banks_institution_id_id_key unique (institution_id, id),
  constraint exam_banks_exam_key unique (institution_id, exam_id),
  constraint exam_banks_exam_id_fkey foreign key (institution_id, exam_id)
    references public.exams (institution_id, id) on delete cascade
);

create table public.exam_bank_questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  bank_id uuid not null,
  position integer not null default 0,
  text text not null
    constraint exam_bank_questions_text_length check (char_length(text) between 1 and 2000),
  options jsonb not null
    constraint exam_bank_questions_options_array
      check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 6),
  correct smallint
    constraint exam_bank_questions_correct_range
      check (correct is null or (correct >= 0 and correct < jsonb_array_length(options))),
  topic text not null default ''
    constraint exam_bank_questions_topic_length check (char_length(topic) <= 200),
  explanation text not null default ''
    constraint exam_bank_questions_explanation_length check (char_length(explanation) <= 1000),
  answer_source text not null default 'teacher'
    constraint exam_bank_questions_source_check check (answer_source in ('teacher', 'file', 'ai')),
  ai_confidence text
    constraint exam_bank_questions_confidence_check
      check (ai_confidence is null or ai_confidence in ('high', 'medium', 'low')),
  confirmed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_bank_questions_institution_id_id_key unique (institution_id, id),
  constraint exam_bank_questions_bank_id_fkey foreign key (institution_id, bank_id)
    references public.exam_banks (institution_id, id) on delete cascade
);
create index exam_bank_questions_bank on public.exam_bank_questions (institution_id, bank_id, position);

/** Вопрос готов к публикации: есть ответ, ответ ИИ подтверждён. */
create function public.exam_bank_question_ready(p_correct smallint, p_source text, p_confirmed boolean)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_correct is not null and (p_source <> 'ai' or p_confirmed)
$$;
revoke execute on function public.exam_bank_question_ready(smallint, text, boolean) from public, anon;

-- Банк: создаётся черновиком; публикация — только готового (≥ 1 вопрос, все
-- с ответом, ответы ИИ подтверждены); экзамен и владелец не меняются
create function public.exam_banks_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_total int;
  v_missing int;
  v_pending int;
begin
  if tg_op = 'INSERT' then
    new.status := 'draft';
    new.published_at := null;
    new.owner_id := coalesce(auth.uid(), new.owner_id);
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;
  new.institution_id := old.institution_id;
  new.exam_id := old.exam_id;
  new.owner_id := old.owner_id;
  new.created_at := old.created_at;
  new.updated_at := now();
  if new.status = 'published' and old.status is distinct from 'published' then
    select count(*),
           count(*) filter (where q.correct is null),
           count(*) filter (where q.correct is not null and q.answer_source = 'ai' and not q.confirmed)
      into v_total, v_missing, v_pending
      from public.exam_bank_questions q
     where q.institution_id = new.institution_id and q.bank_id = new.id;
    if v_total = 0 then
      raise exception 'Нет вопросов — публиковать нечего' using errcode = '23514';
    end if;
    if v_missing > 0 then
      raise exception 'Нельзя опубликовать: вопросов без правильного ответа — %', v_missing
        using errcode = '23514';
    end if;
    if v_pending > 0 then
      raise exception 'Нельзя опубликовать: ответов ИИ ждут подтверждения — %', v_pending
        using errcode = '23514';
    end if;
    new.published_at := now();
  elsif new.status = 'published' then
    new.published_at := old.published_at;
  end if;
  return new;
end;
$$;
revoke execute on function public.exam_banks_guard() from public, anon, authenticated;
create trigger exam_banks_guard before insert or update on public.exam_banks
  for each row execute function public.exam_banks_guard();

-- Вопрос: тексты без лишних пробелов, варианты непустые и разные, не больше
-- 1000 в банке; новый ответ ИИ — не подтверждён; в опубликованном банке
-- вопрос должен оставаться готовым
create function public.exam_bank_questions_guard()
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
    if char_length(v_text) > 500 then
      raise exception 'Вариант ответа длиннее 500 символов' using errcode = '23514';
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
    new.created_at := now();
    if (select count(*) from public.exam_bank_questions q
         where q.institution_id = new.institution_id and q.bank_id = new.bank_id) >= 1000 then
      raise exception 'В материалах экзамена не больше 1000 вопросов' using errcode = '23514';
    end if;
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
revoke execute on function public.exam_bank_questions_guard() from public, anon, authenticated;
create trigger exam_bank_questions_guard before insert or update on public.exam_bank_questions
  for each row execute function public.exam_bank_questions_guard();

-- Публикация → уведомление студентам группы (раз на публикацию)
create function public.exam_banks_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_exam record;
  v_n int;
  v_row record;
begin
  if new.status <> 'published' or old.status = 'published' then
    return new;
  end if;
  select e.id, e.subject, e.group_id into v_exam from public.exams e
   where e.institution_id = new.institution_id and e.id = new.exam_id;
  select count(*) into v_n from public.exam_bank_questions q
   where q.institution_id = new.institution_id and q.bank_id = new.id;
  for v_row in
    select s.profile_id from public.students s
     where s.institution_id = new.institution_id and s.group_id = v_exam.group_id
       and s.status = 'active' and s.archived_at is null and s.profile_id is not null
  loop
    perform public.notify(v_row.profile_id, 'exam',
      'Преподаватель загрузил материалы к экзамену ' || v_exam.subject,
      'Вопросов: ' || v_n || '. Тренировка — в разделе «Расписание → Экзамены».',
      'exam', jsonb_build_object('examId', v_exam.id),
      'exam-bank:' || new.id || ':' || extract(epoch from new.published_at)::bigint, 'once');
  end loop;
  return new;
end;
$$;
revoke execute on function public.exam_banks_notify() from public, anon, authenticated;
create trigger exam_banks_notify after update on public.exam_banks
  for each row execute function public.exam_banks_notify();

alter table public.exam_banks enable row level security;
alter table public.exam_bank_questions enable row level security;
revoke all on public.exam_banks from public, anon, authenticated;
revoke all on public.exam_bank_questions from public, anon, authenticated;
grant select, insert, update, delete on public.exam_banks to authenticated;
grant select, insert, update, delete on public.exam_bank_questions to authenticated;

-- Студенту — ни одной политики: только RPC ниже
create policy "editor: all" on public.exam_banks
  for all to authenticated
  using ((select public.exam_bank_editor(exam_id)))
  with check ((select public.exam_bank_editor(exam_id)));
create policy "institution: own" on public.exam_banks
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.exam_banks
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

create policy "editor: all" on public.exam_bank_questions
  for all to authenticated
  using (bank_id in (select b.id from public.exam_banks b))
  with check (bank_id in (select b.id from public.exam_banks b));
create policy "institution: own" on public.exam_bank_questions
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.exam_bank_questions
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- -----------------------------------------------------------------------------
-- 3. Импорт и сводка (security invoker: права — RLS выше)
-- -----------------------------------------------------------------------------

-- p_questions: [{text, options, correct, topic, explanation, answer_source,
-- ai_confidence}]. p_replace — заменить материалы целиком. Банк создаётся
-- при первом импорте; добавление неготовых вопросов в опубликованный банк
-- снимает его с публикации (иначе вопрос не сохранить).
create function public.exam_bank_import(p_exam uuid, p_questions jsonb, p_replace boolean default false)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_bank record;
  v_pos int;
  v_q jsonb;
  v_n int := 0;
  v_unready boolean;
begin
  if not public.exam_bank_editor(p_exam) then
    raise exception 'Нет доступа к материалам этого экзамена' using errcode = '42501';
  end if;
  if jsonb_typeof(p_questions) is distinct from 'array' then
    raise exception 'Нет вопросов' using errcode = '22023';
  end if;
  if jsonb_array_length(p_questions) > 1000 then
    raise exception 'В материалах экзамена не больше 1000 вопросов' using errcode = '22023';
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
  for v_q in select value from jsonb_array_elements(p_questions) loop
    v_pos := v_pos + 1;
    insert into public.exam_bank_questions
      (bank_id, position, text, options, correct, topic, explanation, answer_source, ai_confidence)
    values (v_bank.id, v_pos, coalesce(v_q ->> 'text', ''), coalesce(v_q -> 'options', '[]'::jsonb),
            nullif(v_q ->> 'correct', '')::smallint, coalesce(v_q ->> 'topic', ''),
            coalesce(v_q ->> 'explanation', ''), coalesce(v_q ->> 'answer_source', 'teacher'),
            nullif(v_q ->> 'ai_confidence', ''));
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('bank_id', v_bank.id, 'added', v_n, 'status', v_bank.status);
end;
$$;
revoke execute on function public.exam_bank_import(uuid, jsonb, boolean) from public, anon;
grant execute on function public.exam_bank_import(uuid, jsonb, boolean) to authenticated;

-- Сводка по экзаменам (что видно по RLS): статус, вопросов, без ответа, ждут
-- подтверждения
create function public.exam_bank_stats(p_exams uuid[])
returns table (exam_id uuid, bank_id uuid, status text, total int, no_answer int,
               pending int, published_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select b.exam_id, b.id, b.status,
         count(q.id)::int,
         (count(q.id) filter (where q.correct is null))::int,
         (count(q.id) filter (where q.correct is not null and q.answer_source = 'ai' and not q.confirmed))::int,
         b.published_at
    from public.exam_banks b
    left join public.exam_bank_questions q on q.institution_id = b.institution_id and q.bank_id = b.id
   where b.exam_id = any (p_exams)
   group by b.exam_id, b.id, b.status, b.published_at
$$;
revoke execute on function public.exam_bank_stats(uuid[]) from public, anon;
grant execute on function public.exam_bank_stats(uuid[]) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. Пул подготовки = вопросы опубликованного банка
-- -----------------------------------------------------------------------------
drop function if exists public.exam_pool_questions(uuid, uuid);

create function public.exam_bank_pool(p_inst uuid, p_exam uuid)
returns table (question_id uuid, q_position int, text text, options jsonb, correct smallint,
               topic text, explanation text)
language sql stable security definer set search_path = ''
as $$
  select q.id, q.position, q.text, q.options, q.correct, q.topic, q.explanation
    from public.exam_banks b
    join public.exam_bank_questions q on q.institution_id = b.institution_id and q.bank_id = b.id
   where b.institution_id = p_inst and b.exam_id = p_exam and b.status = 'published'
     and q.correct is not null
   order by q.position, q.id
$$;
revoke execute on function public.exam_bank_pool(uuid, uuid) from public, anon, authenticated;

-- { published, questions: [{id, position, text, options, topic}] } — без
-- ключей, пояснений и полей ИИ (всем, кому открыт экзамен)
create or replace function public.exam_practice_pool(p_exam uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inst uuid := public.current_institution();
  v_questions jsonb;
begin
  if public.exam_access(p_exam) is null then
    raise exception 'Экзамен не найден' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', p.question_id, 'position', p.q_position, 'text', p.text,
           'options', p.options, 'topic', p.topic)
           order by p.q_position, p.question_id), '[]'::jsonb)
    into v_questions
    from public.exam_bank_pool(v_inst, p_exam) p;
  return jsonb_build_object(
    'published', exists (select 1 from public.exam_banks b
                          where b.institution_id = v_inst and b.exam_id = p_exam
                            and b.status = 'published'),
    'questions', v_questions);
end;
$$;

-- Проверка одного ответа в «Тренировке» и «Работе над ошибками»: верно ли,
-- правильный вариант и пояснение — только по вопросу, на который ответили
create function public.check_exam_answer(p_exam uuid, p_question uuid, p_answer int)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_q record;
begin
  if public.current_student_id() is null
     or public.exam_access(p_exam) is distinct from 'student' then
    raise exception 'Экзамен не найден' using errcode = '42501';
  end if;
  select p.correct, p.explanation into v_q
    from public.exam_bank_pool(public.current_institution(), p_exam) p
   where p.question_id = p_question;
  if not found then
    raise exception 'Вопрос не найден' using errcode = '22023';
  end if;
  return jsonb_build_object('ok', p_answer = v_q.correct,
    'correct', jsonb_build_array(v_q.correct), 'explanation', v_q.explanation);
end;
$$;
revoke execute on function public.check_exam_answer(uuid, uuid, int) from public, anon;
grant execute on function public.check_exam_answer(uuid, uuid, int) to authenticated;

create or replace function public.submit_exam_practice(
  p_exam uuid, p_mode text, p_answers jsonb, p_started_at timestamptz default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inst uuid := public.current_institution();
  v_student text := public.current_student_id();
  v_rows jsonb := '[]'::jsonb;
  v_correct int := 0;
  v_total int := 0;
  v_q record;
  v_given int[];
  v_ok boolean;
  v_id uuid;
begin
  if v_student is null or public.exam_access(p_exam) is distinct from 'student' then
    raise exception 'Экзамен не найден' using errcode = '42501';
  end if;
  if p_mode not in ('training', 'exam', 'mistakes') then
    raise exception 'Неизвестный режим тренировки' using errcode = '22023';
  end if;
  if jsonb_typeof(p_answers) is distinct from 'object' then
    raise exception 'Нет ответов' using errcode = '22023';
  end if;
  if (select count(*) from public.exam_practice_attempts
       where institution_id = v_inst and student_id = v_student
         and finished_at > now() - interval '1 hour') >= 120 then
    raise exception 'Слишком много тренировок подряд — сделайте перерыв' using errcode = 'P0001';
  end if;

  for v_q in
    select p.question_id, p.correct, p.explanation
      from public.exam_bank_pool(v_inst, p_exam) p
     where p_answers ? p.question_id::text
  loop
    v_total := v_total + 1;
    exit when v_total > 500;
    select coalesce(array_agg(distinct x::int order by x::int), '{}')
      into v_given
      from jsonb_array_elements_text(
             case when jsonb_typeof(p_answers -> v_q.question_id::text) = 'array'
                  then p_answers -> v_q.question_id::text else '[]'::jsonb end) x
     where x ~ '^[0-9]{1,2}$';
    v_ok := v_given = array[v_q.correct::int];
    if v_ok then v_correct := v_correct + 1; end if;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'q', v_q.question_id, 'a', to_jsonb(v_given), 'ok', v_ok,
      'correct', jsonb_build_array(v_q.correct), 'explanation', v_q.explanation));
  end loop;
  if v_total = 0 then
    raise exception 'Нет вопросов для проверки' using errcode = '22023';
  end if;
  v_total := least(v_total, 500);

  insert into public.exam_practice_attempts
    (institution_id, exam_id, student_id, mode, answers, correct, total, score, started_at)
  values (v_inst, p_exam, v_student, p_mode,
          (select coalesce(jsonb_agg(r - 'correct' - 'explanation'), '[]'::jsonb)
             from jsonb_array_elements(v_rows) r),
          v_correct, v_total, (v_correct * 100 / v_total),
          case when p_started_at between now() - interval '1 day' and now() then p_started_at end)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'correct', v_correct, 'total', v_total,
    'score', v_correct * 100 / v_total, 'results', v_rows);
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Лимиты ИИ: «Умный разбор» и «Найти ответы»
-- -----------------------------------------------------------------------------
alter table public.ai_rate_events drop constraint if exists ai_rate_events_feature_check;
alter table public.ai_rate_events add constraint ai_rate_events_feature_check
  check (feature in ('blink', 'generate', 'regenerate', 'exam-bank', 'exam-bank-batch'));

alter table public.ai_usage drop constraint if exists ai_usage_feature_check;
alter table public.ai_usage add constraint ai_usage_feature_check
  check (feature in ('blink', 'generate-test', 'blink-memory', 'exam-bank'));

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
    v_cooldown := 2; v_per_hour := 10;
  elsif p_feature = 'exam-bank-batch' and v_role in ('teacher', 'admin') then
    v_cooldown := 1; v_per_hour := 150;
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
