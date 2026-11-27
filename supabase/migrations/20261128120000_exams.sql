-- =============================================================================
-- Экзамены и подготовка к сессии.
--
--   * exams — экзамен / зачёт / ИГА группы: дисциплина (текст — в учреждении
--     бывают дисциплины вне справочника), необязательная связь с модулем
--     (module_id: тесты группы × дисциплины модуля — материал подготовки),
--     форма (компьютерное тестирование / устно / письменно / практика /
--     другое), дата и время (Алматы), корпус, аудитория, тип аудитории,
--     преподаватель (teacher_id или просто ФИО teacher_name, если его нет в
--     системе), примечание. Тексты чистит триггер exams_clean: без «*», без
--     управляющих символов и лишних пробелов (= cleanExamText() в
--     lib/exams/exams.ts). Конец позже начала — check exams_time_order.
--   * Видимость (RLS): студент — экзамены своей группы; преподаватель —
--     читает и меняет экзамены своих групп (my_teaching_groups) и своих
--     модулей; админ — всё своё учреждение; другое учреждение — ничего.
--   * exam_practice_attempts — тренировки студента (режимы training / exam /
--     mistakes): ответы по вопросам и верно ли, балл. Пишет только
--     submit_exam_practice() — балл считает база по ключам. Читают: студент —
--     свои, преподаватель — по своим экзаменам, админ — учреждение.
--   * exam_practice_pool(exam) — пул подготовки: вопросы и ключи ТОЛЬКО
--     завершённых тестов (status = finished) группы × дисциплины модуля
--     экзамена — их уже нельзя сдать, ключи после завершения студентам и так
--     открываются (test_review). Активные тесты и черновики — никогда. Плюс
--     модули этой группы × дисциплины (студенту — только нескрытые) с
--     названиями материалов — темы для Blink.
--   * Напоминания: notify_exam_reminders() из inbox_maintenance() (pg_cron
--     раз в час) — студентам группы за 3 дня и за 1 день, тип exam, один раз
--     на экзамен и срок; выключается настройкой «Дедлайны».
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода (после 20261127120000).
-- Код без миграции: раздел «Экзамены» пишет «Функция появится после
-- обновления базы данных», остальное работает как раньше. Миграция без кода:
-- таблицы пустые, старый клиент о них не знает.
-- Проверки: разделы exams, tenants и security в scripts/rls-test.sql,
-- scripts/exams.test.ts.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Экзамены
-- -----------------------------------------------------------------------------
create table public.exams (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  group_id text not null,
  subject text not null
    constraint exams_subject_format check (char_length(subject) between 1 and 200),
  module_id uuid,
  kind text not null default 'exam'
    constraint exams_kind_check check (kind in ('exam', 'credit', 'iga')),
  format text not null default 'other'
    constraint exams_format_check
      check (format in ('computer_test', 'oral', 'written', 'practice', 'other')),
  date date not null,
  starts_at time not null,
  ends_at time not null,
  building text not null default ''
    constraint exams_building_length check (char_length(building) <= 100),
  room text not null default ''
    constraint exams_room_length check (char_length(room) <= 60),
  room_type text not null default ''
    constraint exams_room_type_length check (char_length(room_type) <= 100),
  teacher_id text,
  teacher_name text not null default ''
    constraint exams_teacher_name_length check (char_length(teacher_name) <= 200),
  note text not null default ''
    constraint exams_note_length check (char_length(note) <= 500),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exams_time_order check (ends_at > starts_at),
  constraint exams_institution_id_id_key unique (institution_id, id),
  constraint exams_group_id_fkey foreign key (institution_id, group_id)
    references public.groups (institution_id, id) on update cascade on delete cascade,
  constraint exams_module_id_fkey foreign key (institution_id, module_id)
    references public.modules (institution_id, id) on delete set null (module_id),
  constraint exams_teacher_id_fkey foreign key (institution_id, teacher_id)
    references public.teachers (institution_id, id) on update cascade on delete set null (teacher_id)
);
create index exams_group_date on public.exams (institution_id, group_id, date);
create index exams_module on public.exams (institution_id, module_id) where module_id is not null;
create index exams_date on public.exams (date);

-- Текст без «*» (вставка из мессенджеров и Word: «**Философия**»), без
-- управляющих символов, с одним пробелом между словами
create function public.exam_clean_text(p text)
returns text
language sql immutable set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(replace(coalesce(p, ''), '*', ''), '[[:cntrl:]]', ' ', 'g'),
    '\s+', ' ', 'g'))
$$;
revoke execute on function public.exam_clean_text(text) from public, anon;

create function public.exams_clean()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_module record;
begin
  new.subject := public.exam_clean_text(new.subject);
  new.building := public.exam_clean_text(new.building);
  new.room := public.exam_clean_text(new.room);
  new.room_type := public.exam_clean_text(new.room_type);
  new.teacher_name := public.exam_clean_text(new.teacher_name);
  new.note := btrim(replace(coalesce(new.note, ''), '*', ''));
  if new.subject = '' then
    raise exception 'Укажите дисциплину' using errcode = '23514';
  end if;
  -- Модуль — той же группы (тесты подготовки — по его группе × дисциплине)
  if new.module_id is not null then
    select group_id, teacher_id into v_module from public.modules
     where institution_id = new.institution_id and id = new.module_id;
    if not found or v_module.group_id <> new.group_id then
      raise exception 'Модуль относится к другой группе' using errcode = '23514';
    end if;
  end if;
  -- Преподаватель из системы — ФИО из его записи
  if new.teacher_id is not null then
    select full_name into new.teacher_name from public.teachers
     where institution_id = new.institution_id and id = new.teacher_id;
    new.teacher_name := coalesce(new.teacher_name, '');
  end if;
  if tg_op = 'UPDATE' then
    new.created_by := old.created_by;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function public.exams_clean() from public, anon, authenticated;
create trigger exams_clean before insert or update on public.exams
  for each row execute function public.exams_clean();

alter table public.exams enable row level security;
revoke all on public.exams from public, anon, authenticated;
grant select, insert, update, delete on public.exams to authenticated;

create policy "admin: all" on public.exams
  for all to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "student: own group" on public.exams
  for select to authenticated
  using (group_id = (select public.current_student_group()));
create policy "teacher: own groups and modules" on public.exams
  for all to authenticated
  using (
    group_id in (select public.my_teaching_groups())
    or module_id in (select m.id from public.modules m
                      where m.teacher_id = (select public.current_teacher_id()))
  )
  with check (
    group_id in (select public.my_teaching_groups())
    or module_id in (select m.id from public.modules m
                      where m.teacher_id = (select public.current_teacher_id()))
  );
create policy "institution: own" on public.exams
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.exams
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- -----------------------------------------------------------------------------
-- 2. Тренировки
-- -----------------------------------------------------------------------------
create table public.exam_practice_attempts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  exam_id uuid not null,
  student_id text not null,
  mode text not null
    constraint exam_practice_mode_check check (mode in ('training', 'exam', 'mistakes')),
  -- [{"q": question_id, "a": [варианты], "ok": true|false}]
  answers jsonb not null default '[]'::jsonb
    constraint exam_practice_answers_array check (jsonb_typeof(answers) = 'array'),
  correct smallint not null,
  total smallint not null constraint exam_practice_total check (total between 1 and 500),
  score smallint not null constraint exam_practice_score check (score between 0 and 100),
  started_at timestamptz,
  finished_at timestamptz not null default now(),
  constraint exam_practice_correct check (correct between 0 and total),
  constraint exam_practice_institution_id_id_key unique (institution_id, id),
  constraint exam_practice_exam_id_fkey foreign key (institution_id, exam_id)
    references public.exams (institution_id, id) on delete cascade,
  constraint exam_practice_student_id_fkey foreign key (institution_id, student_id)
    references public.students (institution_id, id) on update cascade on delete cascade
);
create index exam_practice_exam_student
  on public.exam_practice_attempts (institution_id, exam_id, student_id, finished_at);

alter table public.exam_practice_attempts enable row level security;
revoke all on public.exam_practice_attempts from public, anon, authenticated;
-- Запись — только submit_exam_practice() (балл считает база)
grant select on public.exam_practice_attempts to authenticated;

create policy "admin: all" on public.exam_practice_attempts
  for select to authenticated
  using ((select public.is_admin()));
create policy "student: own" on public.exam_practice_attempts
  for select to authenticated
  using (student_id = (select public.current_student_id()));
-- Преподаватель: попытки по экзаменам, которые ему видны (RLS exams выше:
-- студенту и админу эта политика ничего не добавляет — у них свои)
create policy "teacher: own exams" on public.exam_practice_attempts
  for select to authenticated
  using ((select public.current_teacher_id()) is not null
         and exam_id in (select e.id from public.exams e));
create policy "institution: own" on public.exam_practice_attempts
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));
create policy "developer: no institution data" on public.exam_practice_attempts
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Кому открыт экзамен: студент его группы, преподаватель группы или модуля,
-- админ — всё в учреждении вошедшего. Только для функций ниже.
create function public.exam_access(p_exam uuid)
returns text
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_exam record;
  v_teacher text := public.current_teacher_id();
begin
  select e.group_id, e.module_id into v_exam from public.exams e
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
       v_exam.group_id in (select public.my_teaching_groups())
       or exists (select 1 from public.modules m
                   where m.institution_id = public.current_institution()
                     and m.id = v_exam.module_id and m.teacher_id = v_teacher)) then
    return 'teacher';
  end if;
  return null;
end;
$$;
revoke execute on function public.exam_access(uuid) from public, anon, authenticated;

-- Вопросы пула: завершённые тесты группы × дисциплины модуля экзамена
create function public.exam_pool_questions(p_inst uuid, p_exam uuid)
returns table (test_id uuid, test_title text, question_id uuid, q_position smallint,
               text text, options jsonb, correct smallint[])
language sql stable security definer set search_path = ''
as $$
  select t.id, t.title, q.id, q.position, q.text, q.options, k.correct_options
    from public.exams e
    join public.modules m on m.institution_id = e.institution_id and m.id = e.module_id
    join public.tests t on t.institution_id = m.institution_id
                       and t.group_id = m.group_id and t.subject_id = m.subject_id
                       and t.status = 'finished'
    join public.test_questions q on q.institution_id = t.institution_id and q.test_id = t.id
    join public.test_question_keys k on k.question_id = q.id
   where e.institution_id = p_inst and e.id = p_exam
   order by t.started_at nulls last, t.id, q.position
$$;
revoke execute on function public.exam_pool_questions(uuid, uuid) from public, anon, authenticated;

-- Пул подготовки: { tests: [{id, title, questions: [{id, position, text,
-- options, correct}]}], modules: [{id, title, description, materials}] }
create function public.exam_practice_pool(p_exam uuid)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inst uuid := public.current_institution();
  v_who text := public.exam_access(p_exam);
  v_tests jsonb;
  v_modules jsonb;
begin
  if v_who is null then
    raise exception 'Экзамен не найден' using errcode = '42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.test_id, 'title', x.test_title, 'questions', x.questions)
           order by x.first_pos), '[]'::jsonb)
    into v_tests
    from (
      select p.test_id, p.test_title, min(p.ord) as first_pos,
             jsonb_agg(jsonb_build_object(
               'id', p.question_id, 'position', p.q_position, 'text', p.text,
               'options', p.options, 'correct', to_jsonb(p.correct))
               order by p.q_position) as questions
        from (select q.*, row_number() over () as ord
                from public.exam_pool_questions(v_inst, p_exam) q) p
       group by p.test_id, p.test_title
    ) x;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', m.id, 'title', m.title, 'description', m.description,
           'materials', coalesce((
             select jsonb_agg(mt.name order by mt.name)
               from public.materials mt
              where mt.institution_id = m.institution_id and mt.module_id = m.id), '[]'::jsonb))
           order by m.position), '[]'::jsonb)
    into v_modules
    from public.exams e
    join public.modules base on base.institution_id = e.institution_id and base.id = e.module_id
    join public.modules m on m.institution_id = base.institution_id
                         and m.group_id = base.group_id and m.subject_id = base.subject_id
   where e.institution_id = v_inst and e.id = p_exam
     and (v_who <> 'student' or not m.hidden);
  return jsonb_build_object('tests', v_tests, 'modules', v_modules);
end;
$$;
revoke execute on function public.exam_practice_pool(uuid) from public, anon;
grant execute on function public.exam_practice_pool(uuid) to authenticated;

-- Сдать тренировку: p_answers = { question_id: [варианты] }. Только студент
-- группы экзамена; вопросы не из пула пропускаются. Не чаще 120 за час.
create function public.submit_exam_practice(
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
    select p.question_id, p.correct
      from public.exam_pool_questions(v_inst, p_exam) p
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
    v_ok := v_given = (select array_agg(distinct c::int order by c::int) from unnest(v_q.correct) c);
    if v_ok then v_correct := v_correct + 1; end if;
    v_rows := v_rows || jsonb_build_array(jsonb_build_object(
      'q', v_q.question_id, 'a', to_jsonb(v_given), 'ok', v_ok, 'correct', to_jsonb(v_q.correct)));
  end loop;
  if v_total = 0 then
    raise exception 'Нет вопросов для проверки' using errcode = '22023';
  end if;
  v_total := least(v_total, 500);

  insert into public.exam_practice_attempts
    (institution_id, exam_id, student_id, mode, answers, correct, total, score, started_at)
  values (v_inst, p_exam, v_student, p_mode,
          (select coalesce(jsonb_agg(r - 'correct'), '[]'::jsonb) from jsonb_array_elements(v_rows) r),
          v_correct, v_total, (v_correct * 100 / v_total),
          case when p_started_at between now() - interval '1 day' and now() then p_started_at end)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'correct', v_correct, 'total', v_total,
    'score', v_correct * 100 / v_total, 'results', v_rows);
end;
$$;
revoke execute on function public.submit_exam_practice(uuid, text, jsonb, timestamptz) from public, anon;
grant execute on function public.submit_exam_practice(uuid, text, jsonb, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Напоминания: за 3 дня и за 1 день до экзамена (Алматы), один раз
-- -----------------------------------------------------------------------------
alter table public.inbox drop constraint inbox_kind_check;
alter table public.inbox add constraint inbox_kind_check check (kind in (
  'grade', 'lesson_score', 'assignment_new', 'submission_reviewed',
  'test_published', 'test_review', 'absent', 'deadline',
  'submission_new', 'announcement', 'support',
  'payment', 'payment_due', 'payment_review',
  'exam'
));

create or replace function public.notify_setting(p_kind text)
returns text
language sql immutable set search_path = ''
as $$
  select case p_kind
    when 'grade' then 'grades'
    when 'lesson_score' then 'lessonScores'
    when 'assignment_new' then 'assignments'
    when 'submission_reviewed' then 'assignments'
    when 'test_published' then 'tests'
    when 'test_review' then 'tests'
    when 'absent' then 'attendance'
    when 'deadline' then 'deadlines'
    when 'exam' then 'deadlines'
    when 'submission_new' then 'submissions'
  end
$$;

create function public.notify_exam_reminders()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_row record;
  v_n int := 0;
  v_what text;
begin
  for v_row in
    select e.id, e.subject, e.kind, e.date, e.starts_at, e.room, e.building,
           e.date - v_today as days, s.profile_id
      from public.exams e
      join public.students s
        on s.institution_id = e.institution_id and s.group_id = e.group_id
       and s.status = 'active' and s.archived_at is null and s.profile_id is not null
     where e.date - v_today in (1, 3)
  loop
    v_what := case v_row.kind when 'credit' then 'Зачёт' when 'iga' then 'ИГА' else 'Экзамен' end;
    perform public.notify(v_row.profile_id, 'exam',
      v_what || ' ' || case v_row.days when 1 then 'завтра' else 'через 3 дня' end
        || ': ' || v_row.subject,
      to_char(v_row.date, 'DD.MM.YYYY') || ', ' || to_char(v_row.starts_at, 'HH24:MI')
        || case when v_row.room <> '' then ', ауд. ' || v_row.room else '' end
        || case when v_row.building <> '' then ', ' || v_row.building else '' end
        || '. Подготовка — в разделе «Расписание → Экзамены».',
      'exam', jsonb_build_object('examId', v_row.id),
      'exam-' || v_row.days || 'd:' || v_row.id, 'once');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.notify_exam_reminders() from public, anon, authenticated;

create or replace function public.inbox_maintenance()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.notify_deadlines();
  perform public.notify_payment_reminders();
  perform public.notify_exam_reminders();
  delete from public.inbox where created_at < now() - interval '90 days';
end;
$$;
revoke execute on function public.inbox_maintenance() from public, anon, authenticated;

-- Экзамен удалён — его напоминания тоже
create function public.exams_unnotify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.inbox where kind = 'exam' and ref ->> 'examId' = old.id::text;
  return old;
end;
$$;
revoke execute on function public.exams_unnotify() from public, anon, authenticated;
create trigger exams_unnotify after delete on public.exams
  for each row execute function public.exams_unnotify();
