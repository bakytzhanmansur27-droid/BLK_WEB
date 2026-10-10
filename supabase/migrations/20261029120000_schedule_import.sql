-- =============================================================================
-- Импорт расписания из Excel, копирование и очистка расписания группы
-- (lib/data/schedule-import.ts: planSchedule → schedulePayload).
--
-- import_schedule(p) — одна транзакция:
--   1. новые дисциплины и аудитории (если файл на них ссылается);
--   2. удаление пар (режим «Заменить» — пары групп из файла, которых нет в
--      файле; очистка группы) — отметки посещаемости удаляются каскадом,
--      предпросмотр предупреждает об этом и просит подтверждения;
--   3. изменение пар (та же группа, день и пара — отметки сохраняются);
--   4. новые пары;
--   5. компетенции преподавателей (teacher_subjects) — чтобы в составителе
--      расписания преподаватель был среди ведущих дисциплину;
--   6. итоговая проверка конфликтов: пары пишутся с conflict_ack = true
--      (промежуточные состояния — например, обмен преподавателями двух
--      групп — не конфликт), затем у неподтверждённых conflict_ack
--      снимается — триггер lessons_check_conflicts проверяет итоговое
--      расписание и откатывает всё, если конфликт есть;
--   7. итог IMPORT в audit_log (построчно пишет триггер audit).
--
-- security definer (итог — в audit_log, клиенту закрытый), поэтому
-- учреждение задаётся явно: current_institution() вошедшего админа во всех
-- вставках, удалениях и изменениях; ссылки (группа, преподаватель,
-- дисциплина, аудитория) — составные ключи того же учреждения.
--
-- Учебный план (curriculum) не дополняется: дисциплины студента и доступ
-- преподавателя (teaches_group / teaches_subject, QR, журнал, ведомость)
-- берутся из самих пар расписания.
-- =============================================================================

create or replace function public.import_schedule(p jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_inst uuid := public.current_institution();
  v_source text := coalesce(p ->> 'source', 'import');
  x jsonb;
  v_id uuid;
  v_ids uuid[] := '{}';
  v_check uuid[] := '{}';
  v_subjects int := 0;
  v_rooms int := 0;
  v_deleted int := 0;
  v_updated int := 0;
  v_n int;
begin
  if not public.is_admin() or v_inst is null then
    raise exception 'Менять расписание может только администратор' using errcode = '42501';
  end if;
  if v_source not in ('import', 'copy', 'clear') then
    raise exception 'Неизвестная операция: %', v_source;
  end if;

  insert into public.subjects (institution_id, id, name, credits)
  select v_inst, e ->> 'id', e ->> 'name', (e ->> 'credits')::smallint
    from jsonb_array_elements(coalesce(p -> 'subjects', '[]'::jsonb)) e;
  get diagnostics v_subjects = row_count;

  insert into public.rooms (institution_id, id, name, capacity, building, type)
  select v_inst, e ->> 'id', e ->> 'name', (e ->> 'capacity')::smallint,
         coalesce(e ->> 'building', 'Главный корпус'),
         coalesce(e ->> 'type', 'lecture')::public.room_type
    from jsonb_array_elements(coalesce(p -> 'rooms', '[]'::jsonb)) e;
  get diagnostics v_rooms = row_count;

  delete from public.lessons
   where institution_id = v_inst
     and id in (select (e)::uuid from jsonb_array_elements_text(coalesce(p -> 'delete', '[]'::jsonb)) e);
  get diagnostics v_deleted = row_count;
  if v_deleted <> jsonb_array_length(coalesce(p -> 'delete', '[]'::jsonb)) then
    raise exception 'Расписание изменилось — обновите страницу и повторите'
      using errcode = 'P0002';
  end if;

  for x in select e from jsonb_array_elements(coalesce(p -> 'update', '[]'::jsonb)) e loop
    update public.lessons
       set subject_id = x ->> 'subject_id',
           teacher_id = x ->> 'teacher_id',
           room_id = x ->> 'room_id',
           type = (x ->> 'type')::public.lesson_type,
           conflict_ack = true
     where institution_id = v_inst and id = (x ->> 'id')::uuid
    returning id into v_id;
    if v_id is null then
      raise exception 'Расписание изменилось — обновите страницу и повторите'
        using errcode = 'P0002';
    end if;
    v_updated := v_updated + 1;
    v_ids := v_ids || v_id;
    if not coalesce((x ->> 'ack')::boolean, false) then v_check := v_check || v_id; end if;
    v_id := null;
  end loop;

  for x in select e from jsonb_array_elements(coalesce(p -> 'insert', '[]'::jsonb)) e loop
    insert into public.lessons
      (institution_id, day, slot, group_id, subject_id, teacher_id, room_id, type, conflict_ack)
    values (v_inst, (x ->> 'day')::smallint, (x ->> 'slot')::smallint, x ->> 'group_id',
            x ->> 'subject_id', x ->> 'teacher_id', x ->> 'room_id',
            (x ->> 'type')::public.lesson_type, true)
    returning id into v_id;
    v_ids := v_ids || v_id;
    if not coalesce((x ->> 'ack')::boolean, false) then v_check := v_check || v_id; end if;
  end loop;

  insert into public.teacher_subjects (institution_id, teacher_id, subject_id)
  select distinct v_inst, l.teacher_id, l.subject_id
    from public.lessons l
   where l.institution_id = v_inst and l.id = any (v_ids)
  on conflict do nothing;

  -- Итоговое расписание: неподтверждённые пары проходят обычную проверку
  update public.lessons set conflict_ack = false
   where institution_id = v_inst and id = any (v_check);

  v_n := cardinality(v_ids) - v_updated;
  insert into public.audit_log (actor_id, action, table_name, record_id, new_data, institution_id)
  values (auth.uid(), 'IMPORT', 'lessons', null,
          jsonb_build_object(
            'source', v_source,
            'groups', coalesce(p -> 'groups', '[]'::jsonb),
            'inserted', v_n, 'updated', v_updated, 'deleted', v_deleted,
            'subjects', v_subjects, 'rooms', v_rooms),
          v_inst);

  return jsonb_build_object(
    'inserted', v_n, 'updated', v_updated, 'deleted', v_deleted,
    'subjects', v_subjects, 'rooms', v_rooms);
end;
$$;

revoke all on function public.import_schedule(jsonb) from public, anon;
grant execute on function public.import_schedule(jsonb) to authenticated;
