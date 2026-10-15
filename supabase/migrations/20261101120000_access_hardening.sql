-- =============================================================================
-- Доступ к данным: SECURITY DEFINER функции не доверяют учреждению и id из
-- параметров, когда их вызывает клиент.
--
-- 1. grade_final / slot_start / slot_end / lesson_starts_at / lesson_ends_at
--    принимали p_institution и были открыты authenticated: из клиента можно
--    было прочитать доли итога и звонки чужого учреждения. Клиенту они не
--    нужны — их зовут функции базы (от владельца) и триггер grades_set_final,
--    который теперь SECURITY DEFINER (считает только по своей строке).
-- 2. file_institution(bucket, name) отдавал учреждение любого задания /
--    профиля по id из пути. Нужен только политике Storage «institution: own
--    files» (сравнение со своим учреждением) — клиентским ролям теперь
--    отвечает только про своё учреждение, иначе null.
-- 3. notify_deadlines() из клиента (api.checkDeadlines при открытии кабинета
--    студента) обходил задания всех учреждений — теперь только напоминания
--    самого вошедшего; pg_cron (postgres) — как раньше, все.
-- =============================================================================

-- 1. Триггер итога — от владельца, вспомогательные функции клиенту закрыты
create or replace function public.grades_set_final()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- Всегда по формуле учреждения строки: напрямую final не записать
  new.final := public.grade_final(new.institution_id, new.rk1, new.rk2, new.exam);
  return new;
end;
$$;
revoke execute on function public.grades_set_final() from public, anon, authenticated;

revoke execute on function public.grade_final(uuid, smallint, smallint, smallint) from public, anon, authenticated;
revoke execute on function public.slot_start(uuid, smallint) from public, anon, authenticated;
revoke execute on function public.slot_end(uuid, smallint) from public, anon, authenticated;
revoke execute on function public.lesson_starts_at(uuid, date, smallint) from public, anon, authenticated;
revoke execute on function public.lesson_ends_at(uuid, date, smallint) from public, anon, authenticated;

-- 2. Учреждение файла — клиентским ролям только своё.
-- Разбор пути — прежний (20261025120200_institution_rls), в отдельной функции;
-- file_institution меняется через create or replace: политика Storage
-- ссылается на неё по OID
create function public.file_institution_any(p_bucket text, p_name text)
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
  end if;
  return null;
end;
$$;
revoke execute on function public.file_institution_any(text, text) from public, anon, authenticated;

create or replace function public.file_institution(p_bucket text, p_name text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_inst uuid := public.file_institution_any(p_bucket, p_name);
begin
  -- Клиент (политика Storage под authenticated): только своё учреждение.
  -- role — SET ROLE запроса, внутри SECURITY DEFINER не меняется
  if current_setting('role', true) in ('anon', 'authenticated')
     and v_inst is distinct from public.current_institution() then
    return null;
  end if;
  return v_inst;
end;
$$;
revoke execute on function public.file_institution(text, text) from public, anon;
grant execute on function public.file_institution(text, text) to authenticated;

-- 3. Напоминания о сроках: из клиента — только свои
create or replace function public.notify_deadlines()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  v_row record;
  v_n int := 0;
  v_client boolean := current_setting('role', true) in ('anon', 'authenticated');
begin
  if v_client and auth.uid() is null then
    return 0;
  end if;
  for v_row in
    select a.id, a.institution_id, a.title, a.deadline, a.subject_id, s.profile_id
      from public.assignments a
      join public.students s
        on s.institution_id = a.institution_id and s.group_id = a.group_id
       and s.status = 'active' and s.archived_at is null
       and s.profile_id is not null
     where a.deadline > now() and a.deadline <= now() + interval '24 hours'
       and (not v_client or s.profile_id = auth.uid())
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
      'Сдать до ' || public.notify_when(v_row.deadline) || ': '
        || public.subject_name(v_row.institution_id, v_row.subject_id),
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
