-- =============================================================================
-- BLK_WEB — кабинеты преподавателя и студента
--
-- 1. Автопривязка учётных записей: подтверждённый email совпал с записью
--    преподавателя/студента → profile_id + роль.
-- 2. publish_test(): тест, вопросы и ключи одной транзакцией.
-- 3. Storage: бакеты materials и submissions с политиками по папкам.
-- 4. Realtime: оценки, посещаемость, сдачи и т.д. сразу доходят до клиентов.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Привязка учётной записи к преподавателю/студенту по email
-- -----------------------------------------------------------------------------
-- Только после подтверждения email: иначе чужой человек мог бы
-- зарегистрироваться на адрес преподавателя и «занять» его запись.
create function public.link_person(p_user_id uuid, p_email text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_teacher public.teachers;
  v_student public.students;
begin
  if p_email is null then
    return;
  end if;

  select * into v_teacher from public.teachers
  where lower(email) = lower(p_email) and profile_id is null
  limit 1;
  if v_teacher.id is null then
    select * into v_student from public.students
    where lower(email) = lower(p_email) and profile_id is null
    limit 1;
  end if;
  if v_teacher.id is null and v_student.id is null then
    return;
  end if;

  if v_teacher.id is not null then
    update public.teachers set profile_id = p_user_id where id = v_teacher.id;
  else
    update public.students set profile_id = p_user_id where id = v_student.id;
  end if;

  -- Админа не понижаем
  update public.profiles
     set role = case
                  when role = 'admin' then role
                  when v_teacher.id is not null then 'teacher'::public.user_role
                  else 'student'::public.user_role
                end,
         full_name = case
                       when full_name = '' then coalesce(v_teacher.full_name, v_student.full_name)
                       else full_name
                     end
   where id = p_user_id;
end;
$$;

-- Вызывается только триггером — не как RPC
revoke execute on function public.link_person(uuid, text) from public, anon, authenticated;

create function public.handle_user_confirmed()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null
     and (tg_op = 'INSERT' or old.email_confirmed_at is null) then
    perform public.link_person(new.id, new.email);
  end if;
  return new;
end;
$$;

-- Имя сортируется после on_auth_user_created: профиль к этому моменту уже создан
create trigger on_auth_user_linked
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.handle_user_confirmed();

-- Уже существующие подтверждённые пользователи
select public.link_person(id, email) from auth.users where email_confirmed_at is not null;

-- -----------------------------------------------------------------------------
-- 2. Публикация теста: всё или ничего. security invoker — действуют политики RLS
-- (преподаватель, дисциплина его у этой группы).
-- p_questions: [{ "text": "...", "options": ["..."], "correct": [0, 2] }]
-- -----------------------------------------------------------------------------
create function public.publish_test(
  p_title text,
  p_subject_id text,
  p_group_id text,
  p_time_limit smallint,
  p_questions jsonb
)
returns uuid
language plpgsql security invoker set search_path = ''
as $$
declare
  v_teacher text := public.current_teacher_id();
  v_test uuid;
  v_question jsonb;
  v_question_id uuid;
  v_position smallint := 0;
begin
  if v_teacher is null then
    raise exception 'Публиковать тесты могут только преподаватели';
  end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) = 0 then
    raise exception 'В тесте должен быть хотя бы один вопрос';
  end if;

  insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
  values (p_title, p_subject_id, p_group_id, v_teacher, p_time_limit, 'active', now())
  returning id into v_test;

  for v_question in select value from jsonb_array_elements(p_questions) loop
    v_position := v_position + 1;
    insert into public.test_questions (test_id, position, text, options)
    values (v_test, v_position, v_question ->> 'text', v_question -> 'options')
    returning id into v_question_id;

    insert into public.test_question_keys (question_id, correct_options)
    select v_question_id, array_agg(value::smallint order by value::smallint)
    from jsonb_array_elements_text(v_question -> 'correct');
  end loop;

  return v_test;
end;
$$;

revoke execute on function public.publish_test(text, text, text, smallint, jsonb) from public, anon;
grant execute on function public.publish_test(text, text, text, smallint, jsonb) to authenticated;

-- Разбор ответов: ключи отдаются студенту только после того, как он сдал тест
-- (автор теста и админ видят их и так — по RLS test_question_keys).
create function public.test_review(p_test_id uuid)
returns table (question_id uuid, correct_options smallint[])
language sql stable security definer set search_path = ''
as $$
  select k.question_id, k.correct_options
  from public.test_question_keys k
  join public.test_questions q on q.id = k.question_id
  where q.test_id = p_test_id
    and (
      exists (
        select 1 from public.test_results r
        where r.test_id = p_test_id and r.student_id = public.current_student_id()
      )
      or exists (
        select 1 from public.tests t
        where t.id = p_test_id and t.teacher_id = public.current_teacher_id()
      )
      or public.is_admin()
    )
  order by q.position
$$;

revoke execute on function public.test_review(uuid) from public, anon;
grant execute on function public.test_review(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. Storage
--   materials:   {teacher_id}/{uuid}.{ext}
--   submissions: {assignment_id}/{student_id}/{uuid}.{ext}
-- Исходное имя файла хранится в таблицах (materials.name, submissions.file_name):
-- ключи Storage не допускают кириллицу.
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values
  ('materials', 'materials', false, 26214400),     -- 25 МБ
  ('submissions', 'submissions', false, 20971520)  -- 20 МБ
on conflict (id) do nothing;

create policy "materials: teacher uploads to own folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = (select public.current_teacher_id())
  );
create policy "materials: teacher deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'materials'
    and (storage.foldername(name))[1] = (select public.current_teacher_id())
  );
-- Читать можно свои файлы и файлы, чью запись в materials видно по RLS
create policy "materials: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'materials'
    and (
      (storage.foldername(name))[1] = (select public.current_teacher_id())
      or exists (select 1 from public.materials m where m.storage_path = objects.name)
    )
  );

create policy "submissions: student uploads own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'submissions'
    and (storage.foldername(name))[2] = (select public.current_student_id())
    and exists (
      select 1 from public.assignments a
      where a.id::text = (storage.foldername(name))[1]
        and a.group_id = (select public.current_student_group())
    )
  );
create policy "submissions: student deletes own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'submissions'
    and (storage.foldername(name))[2] = (select public.current_student_id())
  );
-- Студент — свои файлы; преподаватель — сдачи по своим заданиям (RLS submissions)
create policy "submissions: read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'submissions'
    and (
      (storage.foldername(name))[2] = (select public.current_student_id())
      or exists (select 1 from public.submissions s where s.storage_path = objects.name)
    )
  );

create policy "admin: all files" on storage.objects
  for all to authenticated
  using (bucket_id in ('materials', 'submissions') and (select public.is_admin()))
  with check (bucket_id in ('materials', 'submissions') and (select public.is_admin()));

-- -----------------------------------------------------------------------------
-- 4. Realtime: изменения приходят клиентам с учётом RLS
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table
  public.attendance,
  public.grades,
  public.assignments,
  public.submissions,
  public.materials,
  public.tests,
  public.test_results,
  public.notifications,
  public.dean_requests;
