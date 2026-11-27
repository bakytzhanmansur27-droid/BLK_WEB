-- =============================================================================
-- Напоминания об экзаменах при переносе.
--
-- Было (20261128120000_exams): ключ напоминания — 'exam-3d:<id>' / 'exam-1d:<id>'.
-- Экзамен перенесли — старое «через 3 дня» оставалось в ленте с прежней
-- датой, а для новой даты напоминание не приходило (ключ «один раз» уже
-- занят).
--
-- Стало: ключ включает дату и время начала ('exam-3d:<id>:<дата> <время>'),
-- а перенос (дата, время, группа) удаляет прежние напоминания этого экзамена
-- — следующий запуск inbox-maintenance пришлёт напоминание по новой дате.
-- Повторный запуск по-прежнему ничего не дублирует.
--
-- ПОРЯДОК ВЫКАТА: после 20261128120000_exams; код не меняется.
-- Проверки: раздел exams в scripts/rls-test.sql, E2E exams-reminders.
-- =============================================================================

create or replace function public.notify_exam_reminders()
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
      'exam-' || v_row.days || 'd:' || v_row.id || ':'
        || to_char(v_row.date, 'YYYY-MM-DD') || ' ' || to_char(v_row.starts_at, 'HH24:MI'),
      'once');
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke execute on function public.notify_exam_reminders() from public, anon, authenticated;

-- Перенос: дата, время начала или группа — прежние напоминания убираются
create function public.exams_reschedule_unnotify()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.date is distinct from old.date
     or new.starts_at is distinct from old.starts_at
     or new.group_id is distinct from old.group_id then
    delete from public.inbox where kind = 'exam' and ref ->> 'examId' = old.id::text;
  end if;
  return new;
end;
$$;
revoke execute on function public.exams_reschedule_unnotify() from public, anon, authenticated;
create trigger exams_reschedule_unnotify after update on public.exams
  for each row execute function public.exams_reschedule_unnotify();
