-- =============================================================================
-- Массовое создание групп: импорт групп из Excel и создание недостающих групп
-- при импорте студентов (lib/data/import.ts: validateGroups, studentImportPlan).
--
-- Обе функции — security invoker: пишут под сессией админа, поэтому RLS
-- («admin: all», «institution: own») оставляет запись в его учреждении,
-- а триггер audit видит, кто добавил. Итог IMPORT пишет Route Handler.
--
-- Атомарность: функция — одна транзакция.
--   * import_groups — все группы одним insert: ошибка любой строки — ни одной.
--   * import_students — сначала новые группы (сбой — откат всего импорта),
--     затем студенты построчно в подтранзакциях (строку, которую не приняла
--     база, пропускаем, как раньше), в конце удаляются новые группы, где не
--     осталось ни одного студента: созданных групп без студентов не бывает.
-- =============================================================================

create or replace function public.import_groups(p_groups jsonb)
returns text[]
language plpgsql security invoker set search_path = ''
as $$
declare
  v_ids text[];
begin
  if not public.is_admin() then
    raise exception 'Импортировать может только администратор' using errcode = '42501';
  end if;
  with ins as (
    insert into public.groups (id, course, program, curator_id)
    select g ->> 'id',
           (g ->> 'course')::smallint,
           coalesce(g ->> 'program', ''),
           nullif(g ->> 'curator_id', '')
      from jsonb_array_elements(coalesce(p_groups, '[]'::jsonb)) with ordinality x (g, n)
     order by n
    returning id
  )
  select coalesce(array_agg(id), '{}') into v_ids from ins;
  return v_ids;
end;
$$;

-- p_groups: [{ id, course, program? }] — новые группы (только те, на которые
-- ссылается хоть одна проверенная строка);
-- p_students: [{ row, id, full_name, email, group_id, status, iin? }].
-- Ответ: { added: [row…], failed: [{ row, code, message }], groups: [id…] } —
-- groups — созданные и оставшиеся группы.
create or replace function public.import_students(p_groups jsonb, p_students jsonb)
returns jsonb
language plpgsql security invoker set search_path = ''
as $$
declare
  v_created text[];
  v_removed text[];
  s jsonb;
  v_added jsonb := '[]'::jsonb;
  v_failed jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'Импортировать может только администратор' using errcode = '42501';
  end if;

  v_created := public.import_groups(p_groups);

  for s in select x from jsonb_array_elements(coalesce(p_students, '[]'::jsonb)) x loop
    begin
      insert into public.students (id, full_name, email, group_id, status)
      values (s ->> 'id', s ->> 'full_name', s ->> 'email', s ->> 'group_id',
              coalesce(s ->> 'status', 'active')::public.student_status);
      if nullif(s ->> 'iin', '') is not null then
        insert into public.student_private (student_id, iin) values (s ->> 'id', s ->> 'iin');
      end if;
      v_added := v_added || jsonb_build_array(s -> 'row');
    exception when others then
      v_failed := v_failed || jsonb_build_array(
        jsonb_build_object('row', s -> 'row', 'code', sqlstate, 'message', sqlerrm));
    end;
  end loop;

  with del as (
    delete from public.groups g
     where g.id = any (v_created)
       and not exists (select 1 from public.students st
                        where st.institution_id = g.institution_id and st.group_id = g.id)
    returning g.id
  )
  select coalesce(array_agg(id), '{}') into v_removed from del;

  return jsonb_build_object(
    'added', v_added,
    'failed', v_failed,
    'groups', to_jsonb(array(select c from unnest(v_created) c where c <> all (v_removed))));
end;
$$;

revoke all on function public.import_groups(jsonb) from public, anon;
revoke all on function public.import_students(jsonb, jsonb) from public, anon;
grant execute on function public.import_groups(jsonb) to authenticated;
grant execute on function public.import_students(jsonb, jsonb) to authenticated;
