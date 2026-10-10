-- =============================================================================
-- Центр уведомлений (этап 1: лента, автоматические уведомления, напоминания).
--
-- inbox — личная лента: одна строка на получателя. Строки создаёт только
-- база (триггеры и RPC ниже, security definer); клиент читает свои строки и
-- отмечает прочитанными через mark_inbox_read().
--
-- Автоматические уведомления:
--   студенту — оценка в ведомости (РК1 / РК2 / экзамен, с итогом), балл за
--              занятие (журнал), новое задание, работа проверена / на
--              доработке, опубликован тест, открыт разбор теста, отметка
--              «отсутствовал», напоминание о дедлайне;
--   преподавателю — новые сдачи по его заданиям;
--   всем адресатам — объявления (notifications: админ — студентам,
--              преподавателям, всем или группе; преподаватель — своим группам).
-- Тип можно выключить в profiles.settings.notify (кроме объявлений).
--
-- Повторы: key + mode в notify():
--   once  — не больше одного уведомления на ключ (напоминание, новое задание…);
--   merge — есть непрочитанное с тем же ключом — обновить текст и время,
--           иначе новое (оценки, балл за занятие, сдачи, отсутствие).
--
-- Напоминания о дедлайнах — notify_deadlines(): pg_cron раз в час (если есть)
-- и при загрузке данных приложения; повторно не создаются (once).
-- Push (Web Push) — этап 2.
-- =============================================================================

-- Объявление «всем» (студентам и преподавателям). Новое значение enum нельзя
-- использовать в той же транзакции, поэтому ниже — сравнение через ::text.
alter type public.notification_audience add value if not exists 'everyone';

-- -----------------------------------------------------------------------------
-- Лента
-- -----------------------------------------------------------------------------
create table public.inbox (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'grade', 'lesson_score', 'assignment_new', 'submission_reviewed',
    'test_published', 'test_review', 'absent', 'deadline',
    'submission_new', 'announcement'
  )),
  title text not null check (length(title) between 1 and 160),
  body text not null default '' check (length(body) <= 600),
  -- Куда ведёт клик (раздел кабинета): grades, assignments, test,
  -- test-review, attendance, review, announcement
  target text not null,
  -- subject_id / assignment_id / test_id / lesson_id / date / level
  ref jsonb not null default '{}' check (jsonb_typeof(ref) = 'object'),
  key text,
  notification_id uuid references public.notifications (id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);

create index inbox_profile_created on public.inbox (profile_id, created_at desc);
create index inbox_key on public.inbox (profile_id, key);
create index on public.inbox (notification_id);
-- Одно непрочитанное на ключ (merge обновляет его)
create unique index inbox_unread_key on public.inbox (profile_id, key)
  where read_at is null and key is not null;

alter table public.inbox enable row level security;
revoke all on public.inbox from anon, authenticated;
grant select on public.inbox to authenticated;

-- Каждый видит только свою ленту (админ — тоже только свою)
create policy "self: own inbox" on public.inbox
  for select to authenticated
  using (profile_id = (select auth.uid()));

alter publication supabase_realtime add table public.inbox;

-- -----------------------------------------------------------------------------
-- Объявления: «всем» видят все адресаты; запись — как раньше
-- (админ — любые, преподаватель — только своим группам)
-- -----------------------------------------------------------------------------
drop policy "recipients: read" on public.notifications;
create policy "recipients: read" on public.notifications
  for select to authenticated
  using (
    author_id = (select auth.uid())
    or (audience::text = 'everyone' and (
      (select public.current_student_id()) is not null
      or (select public.current_teacher_id()) is not null
    ))
    or (audience = 'all_students' and (select public.current_student_id()) is not null)
    or (audience = 'teachers' and (select public.current_teacher_id()) is not null)
    or (audience = 'group' and (
      group_id = (select public.current_student_group())
      or public.teaches_group(group_id)
    ))
  );

-- -----------------------------------------------------------------------------
-- Ядро: настройки получателя и запись в ленту
-- -----------------------------------------------------------------------------

-- Тип уведомления → ключ profiles.settings.notify (null — не выключается)
create function public.notify_setting(p_kind text)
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
    when 'submission_new' then 'submissions'
  end
$$;

create function public.notify(
  p_profile uuid,
  p_kind text,
  p_title text,
  p_body text,
  p_target text,
  p_ref jsonb default '{}',
  p_key text default null,
  p_mode text default 'once' -- once | merge
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_setting text := public.notify_setting(p_kind);
  v_title text := left(btrim(p_title), 160);
  v_body text := left(btrim(coalesce(p_body, '')), 600);
begin
  if p_profile is null then
    return; -- у человека нет аккаунта
  end if;
  if v_setting is not null and exists (
    select 1 from public.profiles
     where id = p_profile
       and (settings -> 'notify' ->> v_setting) = 'false'
  ) then
    return; -- тип выключен в настройках
  end if;

  if p_key is not null and p_mode = 'merge' then
    update public.inbox
       set title = v_title, body = v_body, ref = p_ref, created_at = now()
     where profile_id = p_profile and key = p_key and read_at is null;
    if found then
      return;
    end if;
  elsif p_key is not null then
    if exists (select 1 from public.inbox where profile_id = p_profile and key = p_key) then
      return;
    end if;
  end if;

  insert into public.inbox (profile_id, kind, title, body, target, ref, key)
  values (p_profile, p_kind, v_title, v_body, p_target, p_ref, p_key)
  on conflict (profile_id, key) where read_at is null and key is not null do nothing;
end;
$$;

-- Убрать уведомление, которое стало неправдой (оценку стёрли, отсутствие исправили)
create function public.unnotify(p_profile uuid, p_key text, p_unread_only boolean default true)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.inbox
   where profile_id = p_profile and key = p_key
     and (not p_unread_only or read_at is null)
$$;

-- Аккаунт активного студента (null — нет аккаунта, архив, академ, отчислен)
create function public.student_profile(p_student_id text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select profile_id from public.students
   where id = p_student_id and status = 'active' and archived_at is null
$$;

create function public.teacher_profile(p_teacher_id text)
returns uuid
language sql stable security definer set search_path = ''
as $$
  select profile_id from public.teachers
   where id = p_teacher_id and archived_at is null
$$;

-- «12.10, 23:59» по времени вуза
create function public.notify_when(p_at timestamptz)
returns text
language sql stable set search_path = ''
as $$ select to_char(p_at at time zone 'Asia/Almaty', 'DD.MM, HH24:MI') $$;

create function public.subject_name(p_subject_id text)
returns text
language sql stable security definer set search_path = ''
as $$ select coalesce((select name from public.subjects where id = p_subject_id), p_subject_id) $$;

-- -----------------------------------------------------------------------------
-- Ведомость: РК1 / РК2 / экзамен (итог — в тексте). Пересчёт итогов при смене
-- долей (blk.recalc) — не «новая оценка».
-- -----------------------------------------------------------------------------
create function public.grades_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
  v_point text;
  v_label text;
  v_new smallint;
  v_old smallint;
  v_key text;
begin
  if current_setting('blk.recalc', true) = 'on' then
    return null;
  end if;
  v_profile := public.student_profile(new.student_id);
  if v_profile is null then
    return null;
  end if;
  v_subject := public.subject_name(new.subject_id);

  foreach v_point in array array['rk1', 'rk2', 'exam'] loop
    v_new := (to_jsonb(new) ->> v_point)::smallint;
    v_old := case when tg_op = 'UPDATE' then (to_jsonb(old) ->> v_point)::smallint end;
    continue when v_new is not distinct from v_old;
    v_key := format('grade:%s:%s:%s', new.subject_id, new.semester, v_point);
    if v_new is null then
      perform public.unnotify(v_profile, v_key);
      continue;
    end if;
    v_label := case v_point when 'rk1' then 'РК1' when 'rk2' then 'РК2' else 'Экзамен' end;
    perform public.notify(
      v_profile, 'grade',
      'Новая оценка: ' || v_subject,
      v_label || ' — ' || v_new
        || coalesce(' · итог ' || new.final, ''),
      'grades',
      jsonb_build_object('subject_id', new.subject_id),
      v_key, 'merge'
    );
  end loop;
  return null;
end;
$$;

create trigger grades_notify
  after insert or update of rk1, rk2, exam on public.grades
  for each row execute function public.grades_notify();

-- -----------------------------------------------------------------------------
-- Журнал: балл за занятие и «отсутствовал». Одно уведомление на студента
-- за пару (пара + дата); правка той же отметки обновляет непрочитанное.
-- Старые даты (импорт, правка задним числом больше двух недель) — без уведомлений.
-- Триггер на любое обновление: status ставит attendance_sync_status из present.
-- -----------------------------------------------------------------------------
create function public.attendance_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_lesson public.lessons;
  v_subject text;
  v_when text;
  v_ref jsonb;
  v_score_key text := format('score:%s:%s', new.lesson_id, new.date);
  v_absent_key text := format('absent:%s:%s', new.lesson_id, new.date);
begin
  if new.date < (now() at time zone 'Asia/Almaty')::date - 14 then
    return null;
  end if;
  v_profile := public.student_profile(new.student_id);
  if v_profile is null then
    return null;
  end if;
  select * into v_lesson from public.lessons where id = new.lesson_id;
  v_subject := public.subject_name(v_lesson.subject_id);
  v_when := to_char(new.date, 'DD.MM') || ', ' || (v_lesson.slot + 1) || '-я пара';
  v_ref := jsonb_build_object('subject_id', v_lesson.subject_id,
                              'lesson_id', new.lesson_id, 'date', new.date);

  -- Балл за занятие
  if new.score is distinct from (case when tg_op = 'UPDATE' then old.score end) then
    if new.score is null then
      perform public.unnotify(v_profile, v_score_key);
    else
      perform public.notify(
        v_profile, 'lesson_score',
        'Оценка за занятие: ' || v_subject,
        new.score || ' баллов · ' || v_when,
        'grades', v_ref, v_score_key, 'merge'
      );
    end if;
  end if;

  -- Отсутствие
  if new.status = 'absent'
     and (tg_op = 'INSERT' or old.status is distinct from 'absent') then
    perform public.notify(
      v_profile, 'absent',
      'Отмечено отсутствие',
      v_subject || ' · ' || v_when,
      'attendance', v_ref, v_absent_key, 'merge'
    );
  elsif tg_op = 'UPDATE' and old.status = 'absent' and new.status <> 'absent' then
    -- Исправили на «был» / «уваж.» — уведомление об отсутствии больше неправда
    perform public.unnotify(v_profile, v_absent_key, false);
  end if;
  return null;
end;
$$;

create trigger attendance_notify
  after insert or update on public.attendance
  for each row execute function public.attendance_notify();

-- -----------------------------------------------------------------------------
-- Задания: новое — студентам группы; удалено — уведомления о нём убираются
-- -----------------------------------------------------------------------------
create function public.assignments_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
begin
  if tg_op = 'DELETE' then
    delete from public.inbox where ref ->> 'assignment_id' = old.id::text;
    return null;
  end if;
  v_subject := public.subject_name(new.subject_id);
  for v_profile in
    select profile_id from public.students
     where group_id = new.group_id and status = 'active' and archived_at is null
       and profile_id is not null
  loop
    perform public.notify(
      v_profile, 'assignment_new',
      'Новое задание: ' || v_subject,
      new.title || ' · сдать до ' || public.notify_when(new.deadline),
      'assignments',
      jsonb_build_object('assignment_id', new.id, 'subject_id', new.subject_id),
      'assignment:' || new.id, 'once'
    );
  end loop;
  return null;
end;
$$;

create trigger assignments_notify
  after insert or delete on public.assignments
  for each row execute function public.assignments_notify();

-- -----------------------------------------------------------------------------
-- Сдачи: студенту — «проверено» / «на доработку»; преподавателю — новые сдачи
-- (одно непрочитанное на задание: «ждут проверки: N»)
-- -----------------------------------------------------------------------------
create function public.submissions_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_assignment public.assignments;
  v_subject text;
  v_profile uuid;
  v_waiting int;
  v_name text;
begin
  select * into v_assignment from public.assignments where id = new.assignment_id;
  v_subject := public.subject_name(v_assignment.subject_id);

  -- Проверка (submissions_guard ставит reviewed_at при каждой записи преподавателя)
  if tg_op = 'UPDATE' and new.reviewed_at is not null
     and new.reviewed_at is distinct from old.reviewed_at
     and new.status in ('graded', 'returned') then
    v_profile := public.student_profile(new.student_id);
    perform public.notify(
      v_profile, 'submission_reviewed',
      case new.status when 'graded' then 'Работа проверена: ' else 'Работа на доработке: ' end
        || v_subject,
      v_assignment.title || ' · ' ||
        case new.status
          when 'graded' then new.grade || ' из ' || v_assignment.max_score
          else left(coalesce(new.feedback, ''), 200)
        end,
      'assignments',
      jsonb_build_object('assignment_id', new.assignment_id, 'subject_id', v_assignment.subject_id),
      'review:' || new.id, 'merge'
    );
  end if;

  -- Новая сдача или пересдача
  if new.status = 'submitted'
     and (tg_op = 'INSERT' or new.submitted_at is distinct from old.submitted_at) then
    v_profile := public.teacher_profile(v_assignment.teacher_id);
    select count(*) into v_waiting from public.submissions
     where assignment_id = new.assignment_id and status = 'submitted';
    select full_name into v_name from public.students where id = new.student_id;
    perform public.notify(
      v_profile, 'submission_new',
      'Новые работы: ' || v_assignment.title,
      case when v_waiting > 1
        then 'Ждут проверки: ' || v_waiting || ' · последняя — ' || coalesce(v_name, new.student_id)
        else coalesce(v_name, new.student_id) || ' · ' || v_assignment.group_id
      end,
      'review',
      jsonb_build_object('assignment_id', new.assignment_id, 'subject_id', v_assignment.subject_id),
      'submissions:' || new.assignment_id, 'merge'
    );
  end if;
  return null;
end;
$$;

create trigger submissions_notify
  after insert or update on public.submissions
  for each row execute function public.submissions_notify();

-- -----------------------------------------------------------------------------
-- Тесты: опубликован — студентам группы; завершён — открыт разбор тем, кто
-- сдавал. Черновики не видны студентам и не уведомляют.
-- -----------------------------------------------------------------------------
create function public.tests_notify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_profile uuid;
  v_subject text;
begin
  if tg_op = 'DELETE' then
    delete from public.inbox where ref ->> 'test_id' = old.id::text;
    return null;
  end if;
  v_subject := public.subject_name(new.subject_id);

  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active') then
    for v_profile in
      select profile_id from public.students
       where group_id = new.group_id and status = 'active' and archived_at is null
         and profile_id is not null
    loop
      perform public.notify(
        v_profile, 'test_published',
        'Новый тест: ' || v_subject,
        new.title || ' · ' || new.time_limit_min || ' мин',
        'test',
        jsonb_build_object('test_id', new.id, 'subject_id', new.subject_id),
        'test:' || new.id, 'once'
      );
    end loop;
  end if;

  if tg_op = 'UPDATE' and new.status = 'finished' and old.status <> 'finished' then
    for v_profile in
      select public.student_profile(r.student_id) from public.test_results r
       where r.test_id = new.id
    loop
      perform public.notify(
        v_profile, 'test_review',
        'Разбор теста открыт',
        new.title || ' · ' || v_subject,
        'test-review',
        jsonb_build_object('test_id', new.id, 'subject_id', new.subject_id),
        'test-review:' || new.id, 'once'
      );
    end loop;
  end if;
  return null;
end;
$$;

create trigger tests_notify
  after insert or update of status or delete on public.tests
  for each row execute function public.tests_notify();

-- -----------------------------------------------------------------------------
-- Объявления → ленты адресатов (автору — нет). Не выключаются в настройках.
-- -----------------------------------------------------------------------------
create function public.notifications_fanout()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.inbox (profile_id, kind, title, body, target, ref, notification_id)
  select p.profile_id, 'announcement', left(new.title, 160), left(new.message, 600),
         'announcement', jsonb_build_object('level', new.type), new.id
    from (
      select s.profile_id from public.students s
       where s.status = 'active' and s.archived_at is null
         and (new.audience::text in ('all_students', 'everyone')
              or (new.audience::text = 'group' and s.group_id = new.group_id))
      union
      select t.profile_id from public.teachers t
       where t.status = 'active' and t.archived_at is null
         and new.audience::text in ('teachers', 'everyone')
    ) p
   where p.profile_id is not null
     and p.profile_id is distinct from new.author_id;
  return null;
end;
$$;

create trigger notifications_fanout
  after insert on public.notifications
  for each row execute function public.notifications_fanout();

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------

-- Отметить прочитанными свои уведомления: ids = null — все
create function public.mark_inbox_read(p_ids uuid[] default null)
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_n int;
begin
  if auth.uid() is null then
    raise exception 'Войдите, чтобы отметить уведомления' using errcode = '42501';
  end if;
  update public.inbox
     set read_at = now()
   where profile_id = auth.uid() and read_at is null
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- Напоминания: срок сдачи — в ближайшие 24 часа, работа не сдана (или
-- возвращена на доработку). Один раз на задание. Возвращает число новых.
create function public.notify_deadlines()
returns int
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_n int := 0;
begin
  for v_row in
    select a.id, a.title, a.deadline, a.subject_id, s.profile_id
      from public.assignments a
      join public.students s
        on s.group_id = a.group_id and s.status = 'active' and s.archived_at is null
       and s.profile_id is not null
     where a.deadline > now() and a.deadline <= now() + interval '24 hours'
       and not exists (
         select 1 from public.submissions sub
          where sub.assignment_id = a.id and sub.student_id = s.id
            and sub.status <> 'returned'
       )
       and not exists (
         select 1 from public.inbox i
          where i.profile_id = s.profile_id and i.key = 'deadline:' || a.id
       )
  loop
    perform public.notify(
      v_row.profile_id, 'deadline',
      'Сдать до ' || public.notify_when(v_row.deadline) || ': ' || public.subject_name(v_row.subject_id),
      v_row.title || ' — работа ещё не сдана',
      'assignments',
      jsonb_build_object('assignment_id', v_row.id, 'subject_id', v_row.subject_id),
      'deadline:' || v_row.id, 'once'
    );
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;

-- Раз в час: напоминания + уведомления старше 90 дней удаляются
create function public.inbox_maintenance()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  perform public.notify_deadlines();
  delete from public.inbox where created_at < now() - interval '90 days';
end;
$$;

-- Сколько получили и прочитали объявление: админ — все, преподаватель — свои
create function public.announcement_stats()
returns table (notification_id uuid, recipients int, read_count int)
language sql stable security definer set search_path = ''
as $$
  select i.notification_id, count(*)::int, count(i.read_at)::int
    from public.inbox i
    join public.notifications n on n.id = i.notification_id
   where public.is_admin() or n.author_id = auth.uid()
   group by i.notification_id
$$;

-- Внутренние функции — только триггерам и крону
revoke execute on function public.notify(uuid, text, text, text, text, jsonb, text, text) from public, anon, authenticated;
revoke execute on function public.unnotify(uuid, text, boolean) from public, anon, authenticated;
revoke execute on function public.student_profile(text) from public, anon, authenticated;
revoke execute on function public.teacher_profile(text) from public, anon, authenticated;
revoke execute on function public.subject_name(text) from public, anon, authenticated;
revoke execute on function public.inbox_maintenance() from public, anon, authenticated;
revoke execute on function public.notify_setting(text) from public, anon;
revoke execute on function public.notify_when(timestamptz) from public, anon;

revoke execute on function public.mark_inbox_read(uuid[]) from public, anon;
revoke execute on function public.notify_deadlines() from public, anon;
revoke execute on function public.announcement_stats() from public, anon;
grant execute on function public.mark_inbox_read(uuid[]) to authenticated;
grant execute on function public.notify_deadlines() to authenticated;
grant execute on function public.announcement_stats() to authenticated;

-- -----------------------------------------------------------------------------
-- pg_cron: напоминания раз в час (в :05), даже если никто не открывает
-- приложение. Без расширения — только при загрузке данных (RPC выше).
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule(
      'inbox-maintenance',
      '5 * * * *',
      'select public.inbox_maintenance()'
    );
  end if;
exception
  when others then
    raise notice 'pg_cron недоступен (%), напоминания — только через RPC', sqlerrm;
end;
$$;
