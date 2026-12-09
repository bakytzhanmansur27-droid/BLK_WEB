-- =============================================================================
-- Проверка RLS под разными ролями — для Supabase SQL Editor (и db:verify-seed).
--
-- Запуск: вставить файл целиком в SQL Editor → Run. Результат — таблица
-- PASS / FAIL / SKIP. Данные не меняются: каждая попытка записи выполняется
-- в подтранзакции и откатывается.
--
-- Нужны тестовые аккаунты (supabase/link-test-accounts.sql):
--   b.sarsenbaev@blk.edu (T-001), d.seitkazy@blk.edu (ST-24002) и хотя бы один
--   профиль с role = 'admin' в их учреждении (берётся первый по created_at)
-- и демо-данные (seed.sql): пары, задания, сдачи, оценки.
-- Миграции до 20261203120000_ui_prefs должны быть применены.
-- Раздел tenants создаёт второе учреждение с теми же кодами (группа CS-2401,
-- T-001, ST-24002), своими админом, преподавателем и студентом, раздел
-- groups — группу «ИС 2-23 (каз)», раздел import — учреждение с админом,
-- который импортирует группы и студентов, раздел schedule — учреждение с
-- админом, который импортирует расписание, — и тоже всё откатывают.
-- =============================================================================

-- Записи от postgres без явного учреждения — в учреждение тестовых аккаунтов
-- (уточняется в начале основного блока; до него — №1)
select set_config('blk.institution', '00000000-0000-4000-8000-000000000001', false);

drop table if exists pg_temp.rls_results;
create temp table rls_results (
  n serial primary key,
  area text not null,
  check_name text not null,
  result text not null,
  detail text
);

-- Войти как пользователь (email) или как anon (null) — до конца подтранзакции
create or replace function pg_temp.login(p_email text)
returns uuid
language plpgsql
as $$
declare
  v_uid uuid;
begin
  if p_email is null then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '{"role": "anon"}', true);
    set local role anon;
    return null;
  end if;
  select id into v_uid from auth.users where lower(email) = lower(p_email);
  if v_uid is null then
    raise exception 'Нет пользователя % — создайте тестовые аккаунты', p_email;
  end if;
  perform set_config('request.jwt.claim.sub', v_uid::text, true);
  perform set_config('request.jwt.claims',
    -- aal2 — вход с пройденной 2FA (админу и разработчику без неё база закрыта);
    -- раздел security проверяет и aal1 — через blk.test_aal (pg_temp.val_aal)
    json_build_object('sub', v_uid, 'role', 'authenticated', 'email', p_email,
      'aal', coalesce(nullif(current_setting('blk.test_aal', true), ''), 'aal2'))::text, true);
  set local role authenticated;
  return v_uid;
end;
$$;

-- Выполнить запрос от имени пользователя и откатить: 'ok:<строк>' или 'error: <текст>'
create or replace function pg_temp.run(p_email text, p_sql text)
returns text
language plpgsql
as $$
declare
  v_n bigint;
begin
  begin
    perform pg_temp.login(p_email);
    execute p_sql;
    get diagnostics v_n = row_count;
    raise exception 'ok:%', v_n;
  exception when others then
    return case when sqlerrm like 'ok:%' then sqlerrm else 'error: ' || sqlerrm end;
  end;
end;
$$;

-- Первое значение запроса от имени пользователя (с откатом) или 'error: <текст>'
create or replace function pg_temp.val(p_email text, p_sql text)
returns text
language plpgsql
as $$
declare
  v text;
begin
  begin
    perform pg_temp.login(p_email);
    execute p_sql into v;
    raise exception 'ok:%', coalesce(v, 'null');
  exception when others then
    return case when sqlerrm like 'ok:%' then substr(sqlerrm, 4) else 'error: ' || sqlerrm end;
  end;
end;
$$;

-- Снова postgres без пользователя: auth.uid() в Supabase читает и claim.sub,
-- и request.jwt.claims — после login() нужно сбросить оба (вызывать после reset role)
create or replace function pg_temp.clear_claims()
returns void
language sql
as $$
  select set_config('request.jwt.claim.sub', '', true), set_config('request.jwt.claims', '', true)
$$;

-- Записать результат: true — PASS, false — FAIL, null — SKIP
create or replace function pg_temp.check(p_area text, p_name text, p_ok boolean, p_detail text default null)
returns void
language sql
as $$
  insert into pg_temp.rls_results (area, check_name, result, detail)
  values (p_area, p_name,
          case when p_ok then 'PASS' when p_ok is null then 'SKIP' else 'FAIL' end,
          p_detail)
$$;

-- Запрет: ошибка доступа или 0 затронутых строк
create or replace function pg_temp.denied(p_result text)
returns boolean
language sql
as $$ select p_result = 'ok:0' or p_result like 'error:%' $$;

-- Последняя прошедшая (или сегодняшняя) дата для дня недели пары (0 = Пн), Алматы
create or replace function pg_temp.last_date(p_day smallint)
returns date
language sql
as $$
  select d - ((extract(isodow from d)::int - 1 - p_day + 7) % 7)
    from (select (now() at time zone 'Asia/Almaty')::date as d) x
$$;

do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;  -- email первого профиля с role = 'admin' (не разработчика) того же учреждения
  v_inst uuid;  -- учреждение тестовых аккаунтов
  v_year smallint;  -- текущий семестр учреждения (current_term): учебный год…
  v_sem smallint;   -- …и семестр — запись преподавателя в ведомость только в него

  v_sid text;
  v_suid uuid;
  v_sgroup text;
  v_tid text;
  v_tuid uuid;

  v_s_lesson public.lessons;
  v_assign_open uuid;
  v_assign_other uuid;
  v_other_path text;
  v_graded_path text;
  v_t_lesson public.lessons;
  v_t_student text;
  v_t_sub public.submissions;
  v_foreign_subject text;

  r text;
  v text;
  v_err text;
  v_n int;
  v_gid uuid;

  v_test uuid;
  v_test2 uuid;
  v_q uuid;
  v_q2 uuid;
  t_nostart text;
  t_remaining int;
  t_late_score int;
  t_late_flag boolean;
  t_review_active int;
  t_ok_score int;
  t_review_finished int;
  t_review_rows text;
  t_q_direct_finished int;
  v_test3 uuid;
  t_q3_direct int;
  t_review3 int;
  p_cols text;
  p_stu_iin text;
  p_stu_phone text;
  p_tea_iin text;
  p_tea_phone text;
  p_adm_iin text;
  p_adm_phone text;
  p_stu_write text;
  p_tea_write text;
  p_tea_phone_write text;
  p_adm_write text;
  p_anon text;

  n_other_group text;
  n_tea_lesson_group text;
  n_stu_foreign int;
  n_tea_foreign int;
  n_adm_foreign int;
  n_stu_insert text;
  n_stu_update text;
  n_stu_notify text;
  n_mark_foreign text;
  n_mark_own text;
  n_stu_announce text;
  n_tea_own_group text;
  n_tea_other_group text;
  n_tea_teachers text;
  n_tea_everyone text;
  n_fanout_stu int;
  n_fanout_tea int;
  n_fanout_author int;
  n_grade_rows int;
  n_grade_body text;
  n_grade_after_read int;
  n_grade_off int;
  n_score_rows int;
  n_score_body text;
  n_score_with_grades_off int;
  n_absent int;
  n_absent_fixed int;
  n_assign int;
  n_deadline int;
  n_deadline_rpc text;
  n_sub_teacher text;
  n_sub_reviewed text;
  n_test int;
  n_test_review int;
  n_err text;
  n_assign_id uuid;
  n_sub_id uuid;
  n_test_id uuid;
  n_ids uuid[];
  n_date date;

  -- Web Push (20261021120000_web_push)
  w_err text;
  w_stu_own text;
  w_stu_foreign text;
  w_tea_foreign text;
  w_stu_insert text;
  w_stu_update text;
  w_stu_delete_foreign text;
  w_stu_delete_own text;
  w_bad_endpoint text;
  w_moved uuid;
  w_stu_claim text;
  w_stu_finish text;
  w_anon text;
  w_grade_id uuid;
  w_info boolean;
  w_important boolean;
  w_pending boolean;
  w_claimed int;
  w_claimed_again int;
  w_finished boolean;
  w_merge_pending boolean;
  w_merge_claimed int;
  w_read_pending boolean;
  w_no_sub boolean;

  -- Панель разработчика (20261022120000_dev_panel, 20261023120100_developer_role_apply)
  dev text;  -- email первого профиля с is_developer = true
  d_duid uuid;
  d_has boolean;
  d_err text;
  d_stu_health text;
  d_tea_usage text;
  d_adm_ai text;
  d_adm_tickets text;
  d_adm_maint text;
  d_stu_reply text;
  d_stu_is_dev text;
  d_stu_flag text;
  d_adm_flag text;
  d_adm_role text;
  d_rpc_flag boolean;
  d_ai_stu text;
  d_ai_tea_insert text;
  d_ai_adm text;
  d_ai_anon text;
  d_ticket uuid;
  d_ticket_insert text;
  d_ticket_update text;
  d_ticket_limit text;
  d_own int;
  d_foreign_stu text;
  d_foreign_tea text;
  d_foreign_adm text;
  d_dev_role text;
  d_dev_grades text;
  d_dev_students text;
  d_dev_private text;
  d_dev_teachers text;
  d_dev_lessons text;
  d_dev_inst text;
  d_dev_files text;
  d_dev_write text;
  d_dev_ticket text;
  d_adm_sees_dev text;
  d_adm_demote text;
  d_dev_fanout int;
  d_notif_id uuid;
  d_dev_linked int;
  d_link_email text;
  d_link_role text;
  d_link_count int;
  d_usage_dev boolean;
  d_dev_list jsonb;
  d_reply_seen text;
  d_reply_inbox int;
  d_open_stu text;
  d_maint_stu text;
  d_maint_tea text;
  d_maint_adm text;
  d_maint_anon text;
  d_maint_dev text;
  d_maint_status text;
  d_maint_flag text;
  d_set_by_dev boolean;

  -- Личные данные: второй студент для проверки ИИН (не тестовый)
  p_other text;
begin
  -- ---------------------------------------------------------------------------
  -- Подготовка: кто есть кто и данные для сценариев (от postgres)
  -- ---------------------------------------------------------------------------
  select s.id, s.profile_id, s.group_id, s.institution_id into v_sid, v_suid, v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  -- Записи от postgres без явного учреждения — в учреждение тестовых аккаунтов
  perform set_config('blk.institution', v_inst::text, false);
  select t.academic_year, t.semester into v_year, v_sem from public.current_term(v_inst) t;
  select t.id, t.profile_id into v_tid, v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  perform pg_temp.check('setup', 'тестовый студент привязан к записи', v_sid is not null,
    coalesce(v_sid || ' · ' || v_sgroup, 'нет — запустите supabase/link-test-accounts.sql'));
  perform pg_temp.check('setup', 'тестовый преподаватель привязан к записи', v_tid is not null,
    coalesce(v_tid, 'нет — запустите supabase/link-test-accounts.sql'));
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id
   limit 1;
  perform pg_temp.check('setup', 'есть админ (profiles.role = admin)', adm is not null,
    coalesce(adm, 'нет — назначьте роль admin в profiles'));
  if v_sid is null or v_tid is null or adm is null then
    return;
  end if;

  select * into v_s_lesson from public.lessons
   where institution_id = v_inst and group_id = v_sgroup order by day, slot limit 1;
  select a.id into v_assign_open from public.assignments a
   where a.institution_id = v_inst and a.group_id = v_sgroup
     and not exists (select 1 from public.submissions s
                      where s.assignment_id = a.id and s.student_id = v_sid and s.status = 'graded')
   order by a.created_at desc limit 1;
  select id into v_assign_other from public.assignments
   where institution_id = v_inst and id is distinct from v_assign_open order by created_at limit 1;
  select storage_path into v_other_path from public.submissions
   where institution_id = v_inst and student_id <> v_sid and storage_path is not null
   order by (assignment_id = v_assign_open) desc limit 1;
  select storage_path into v_graded_path from public.submissions
   where institution_id = v_inst and student_id = v_sid and status = 'graded' limit 1;

  select * into v_t_lesson from public.lessons
   where institution_id = v_inst and teacher_id = v_tid order by day, slot limit 1;
  select id into v_t_student from public.students
   where institution_id = v_inst and group_id = v_t_lesson.group_id
     and status = 'active' and archived_at is null
   order by id limit 1;
  select s.* into v_t_sub from public.submissions s
    join public.assignments a on a.id = s.assignment_id
   where a.institution_id = v_inst and a.teacher_id = v_tid limit 1;
  select s.id into v_foreign_subject from public.subjects s
   where s.institution_id = v_inst
     and not exists (select 1 from public.lessons l
                      where l.institution_id = v_inst
                        and l.group_id = v_t_lesson.group_id and l.subject_id = s.id and l.teacher_id = v_tid)
     and not exists (select 1 from public.curriculum c
                      where c.institution_id = v_inst
                        and c.group_id = v_t_lesson.group_id and c.subject_id = s.id and c.teacher_id = v_tid)
   limit 1;

  -- ---------------------------------------------------------------------------
  -- Студент: видит только своё
  -- ---------------------------------------------------------------------------
  v := pg_temp.val(stu, format('select count(*) from public.grades where student_id <> %L', v_sid));
  perform pg_temp.check('student', 'чужие оценки не видны', v = '0', v);
  v := pg_temp.val(stu, format('select count(*) from public.attendance where student_id <> %L', v_sid));
  perform pg_temp.check('student', 'чужая посещаемость не видна', v = '0', v);
  v := pg_temp.val(stu, format('select count(*) from public.submissions where student_id <> %L', v_sid));
  perform pg_temp.check('student', 'чужие сдачи не видны', v = '0', v);
  v := pg_temp.val(stu, format('select count(*) from public.test_results where student_id <> %L', v_sid));
  perform pg_temp.check('student', 'чужие результаты тестов не видны', v = '0', v);
  v := pg_temp.val(stu, format('select count(*) from public.dean_requests where student_id <> %L', v_sid));
  perform pg_temp.check('student', 'чужие заявки в деканат не видны', v = '0', v);
  v := pg_temp.val(stu, 'select count(*) from public.students');
  perform pg_temp.check('student', 'в students — только своя запись', v = '1', v);
  v := pg_temp.val(stu, 'select count(*) from public.profiles');
  perform pg_temp.check('student', 'в profiles — только свой профиль', v = '1', v);
  v := pg_temp.val(stu, 'select count(*) from public.test_question_keys');
  perform pg_temp.check('student', 'ключи тестов не видны', v = '0', v);
  v := pg_temp.val(stu, 'select count(*) from public.audit_log');
  perform pg_temp.check('student', 'audit_log не виден', v = '0', v);
  r := pg_temp.run(stu, 'select secret from public.attendance_sessions');
  perform pg_temp.check('student', 'секрет QR-сессий не читается', r like 'error:%permission denied%', r);

  -- Студент: не ставит себе оценки и посещаемость
  r := pg_temp.run(stu, format(
    'insert into public.grades (student_id, subject_id, semester, rk1) values (%L, %L, 1, 100)',
    v_sid, coalesce(v_s_lesson.subject_id, (select id from public.subjects limit 1))));
  perform pg_temp.check('student', 'не может вставить себе оценку', r like 'error:%row-level security%', r);
  r := pg_temp.run(stu, format('update public.grades set rk1 = 100 where student_id = %L', v_sid));
  perform pg_temp.check('student', 'не может изменить свою оценку', r = 'ok:0', r);
  if v_s_lesson.id is not null then
    r := pg_temp.run(stu, format(
      'insert into public.attendance (lesson_id, date, student_id, status) values (%L, %L, %L, ''present'')',
      v_s_lesson.id, pg_temp.last_date(v_s_lesson.day), v_sid));
    perform pg_temp.check('student', 'не может вставить себе посещаемость', r like 'error:%row-level security%', r);
    r := pg_temp.run(stu, format('select public.open_attendance_session(%L)', v_s_lesson.id));
    perform pg_temp.check('student', 'не может открыть QR-сессию', r like 'error:%', r);
  else
    perform pg_temp.check('student', 'не может вставить себе посещаемость', null, 'у группы нет пар');
  end if;
  r := pg_temp.run(stu, format('update public.attendance set status = ''present'' where student_id = %L', v_sid));
  perform pg_temp.check('student', 'не может изменить свою посещаемость', r = 'ok:0', r);
  r := pg_temp.run(stu, format('update public.test_results set score = 100 where student_id = %L', v_sid));
  perform pg_temp.check('student', 'не может изменить результат теста', r = 'ok:0', r);
  r := pg_temp.run(stu, format(
    'insert into public.test_results (test_id, student_id, correct_count, total, score)
     select id, %L, 1, 1, 100 from public.tests limit 1', v_sid));
  perform pg_temp.check('student', 'не может вставить результат теста', r like 'error:%row-level security%' or r = 'ok:0', r);

  -- Профиль и роли (п. 8)
  r := pg_temp.run(stu, 'update public.profiles set role = ''admin'' where id = auth.uid()');
  perform pg_temp.check('student', 'не может сделать себя админом', r = 'ok:0' or r like 'error:%', r);
  r := pg_temp.run(stu, 'update public.profiles set full_name = ''X'', email = ''x@x.x'' where id = auth.uid()');
  perform pg_temp.check('student', 'профиль напрямую не меняется (только update_my_profile)', r = 'ok:0', r);
  r := pg_temp.run(stu, 'update public.institution_settings set name = ''X''');
  perform pg_temp.check('student', 'настройки учреждения не меняются', pg_temp.denied(r), r);

  -- audit_log (п. 10)
  r := pg_temp.run(stu, 'insert into public.audit_log (action, table_name) values (''INSERT'', ''x'')');
  perform pg_temp.check('student', 'в audit_log не пишет', r like 'error:%', r);
  r := pg_temp.run(stu, 'delete from public.audit_log');
  perform pg_temp.check('student', 'из audit_log не удаляет', pg_temp.denied(r), r);

  -- Сдачи: путь, дата, перенос (п. 1–3)
  if v_assign_open is not null and v_other_path is not null then
    r := pg_temp.run(stu, format(
      'insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes)
       values (%L, %L, ''x.pdf'', %L, 1)
       on conflict (assignment_id, student_id) do update
         set storage_path = excluded.storage_path, status = ''submitted'', grade = null, reviewed_by = null',
      v_assign_open, v_sid, v_other_path));
    perform pg_temp.check('student', 'п.1: сдача с путём чужого файла отклоняется', r like '%папке своего задания%', r);
  else
    perform pg_temp.check('student', 'п.1: сдача с путём чужого файла отклоняется', null, 'нет задания или чужой сдачи');
  end if;
  if v_assign_open is not null then
    v := pg_temp.val(stu, format(
      'insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes, submitted_at)
       values (%1$L, %2$L, ''x.pdf'', %1$L || ''/'' || %2$L || ''/rls-test.pdf'', 1, ''2000-01-01'')
       on conflict (assignment_id, student_id) do update
         set storage_path = excluded.storage_path, submitted_at = excluded.submitted_at,
             status = ''submitted'', grade = null, reviewed_by = null
       returning (submitted_at > now() - interval ''1 minute'')::text',
      v_assign_open, v_sid));
    perform pg_temp.check('student', 'п.2: submitted_at ставит сервер', v = 'true', v);
  else
    perform pg_temp.check('student', 'п.2: submitted_at ставит сервер', null, 'нет задания без оценки');
  end if;
  if v_assign_open is not null and v_assign_other is not null then
    v_err := null;
    begin
      perform pg_temp.login(stu);
      insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes)
      values (v_assign_open, v_sid, 'x.pdf', v_assign_open || '/' || v_sid || '/rls-test.pdf', 1)
      on conflict (assignment_id, student_id) do update
        set storage_path = excluded.storage_path, status = 'submitted', grade = null, reviewed_by = null;
      update public.submissions set assignment_id = v_assign_other
       where assignment_id = v_assign_open and student_id = v_sid;
      raise exception '__rollback__';
    exception when others then
      v_err := sqlerrm;
    end;
    perform pg_temp.check('student', 'п.3: сдачу не перенести в другое задание', v_err like '%перенести%', v_err);
  else
    perform pg_temp.check('student', 'п.3: сдачу не перенести в другое задание', null, 'нужно два задания');
  end if;

  -- Storage (п. 9 и чужие файлы)
  v := pg_temp.val(stu, format(
    'select count(*) from storage.objects
      where bucket_id = ''submissions'' and (storage.foldername(name))[2] is distinct from %L', v_sid));
  perform pg_temp.check('student', 'Storage: чужие файлы сдач не видны', v = '0', v);
  if v_graded_path is not null then
    r := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''submissions'' and name = %L', v_graded_path));
    if r like '%Direct deletion%' then
      -- Supabase запрещает прямое удаление из storage.objects — проверяем текст политики
      perform pg_temp.check('student', 'п.9: файл оценённой работы не удалить',
        exists (select 1 from pg_policies
                 where schemaname = 'storage' and policyname = 'submissions: student deletes own'
                   and qual like '%graded%'),
        'прямое удаление закрыто Supabase; политика содержит проверку graded');
    else
      perform pg_temp.check('student', 'п.9: файл оценённой работы не удалить', r = 'ok:0', r);
    end if;
  else
    perform pg_temp.check('student', 'п.9: файл оценённой работы не удалить', null, 'нет оценённой сдачи');
  end if;

  -- Тесты: старт, лимит времени, ключи после завершения (п. 6)
  if v_s_lesson.id is not null then
    begin
      insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
      values ('rls-test', v_s_lesson.subject_id, v_sgroup, v_s_lesson.teacher_id, 1, 'active', now())
      returning id into v_test;
      insert into public.test_questions (test_id, position, text, options)
      values (v_test, 1, '2 + 2?', '["3", "4"]') returning id into v_q;
      insert into public.test_question_keys (question_id, correct_options) values (v_q, '{1}');
      insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
      values ('rls-test 2', v_s_lesson.subject_id, v_sgroup, v_s_lesson.teacher_id, 1, 'active', now())
      returning id into v_test2;
      insert into public.test_questions (test_id, position, text, options)
      values (v_test2, 1, '2 + 2?', '["3", "4"]') returning id into v_q2;
      insert into public.test_question_keys (question_id, correct_options) values (v_q2, '{1}');
      -- Третий тест студент не сдаёт
      insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
      values ('rls-test 3', v_s_lesson.subject_id, v_sgroup, v_s_lesson.teacher_id, 1, 'active', now())
      returning id into v_test3;
      insert into public.test_questions (test_id, position, text, options)
      values (v_test3, 1, '3 + 3?', '["6", "7"]');

      perform pg_temp.login(stu);
      begin
        perform public.submit_test(v_test, jsonb_build_object(v_q::text, jsonb_build_array(1)), false);
        t_nostart := 'принято';
      exception when others then
        t_nostart := sqlerrm;
      end;
      t_remaining := (public.start_test(v_test) ->> 'remaining_sec')::int;
      reset role;

      update public.test_attempts set started_at = now() - interval '5 minutes' where test_id = v_test;

      perform pg_temp.login(stu);
      select score, timed_out into t_late_score, t_late_flag
        from public.submit_test(v_test, jsonb_build_object(v_q::text, jsonb_build_array(1)), false);
      select count(*) into t_review_active from public.test_review(v_test)
       where correct_options is not null;
      perform public.start_test(v_test2);
      select score into t_ok_score
        from public.submit_test(v_test2, jsonb_build_object(v_q2::text, jsonb_build_array(1)), false);
      reset role;

      update public.tests set status = 'finished' where id in (v_test2, v_test3);

      perform pg_temp.login(stu);
      select count(*) into t_review_finished from public.test_review(v_test2)
       where correct_options is not null;
      select string_agg(format('%s|%s|%s|%s', question_text, question_options, answer, correct_options), '; ')
        into t_review_rows from public.test_review(v_test2);
      select count(*) into t_q_direct_finished from public.test_questions where test_id = v_test2;
      select count(*) into t_q3_direct from public.test_questions where test_id = v_test3;
      select count(*) into t_review3 from public.test_review(v_test3);
      reset role;
      raise exception '__rollback__';
    exception when others then
      if sqlerrm <> '__rollback__' then
        v_err := sqlerrm;
      else
        v_err := null;
      end if;
    end;
    perform pg_temp.check('student', 'п.6: без start_test тест не сдать', t_nostart like '%не начат%', t_nostart);
    perform pg_temp.check('student', 'п.6: start_test отдаёт остаток времени', t_remaining between 1 and 60,
      coalesce(t_remaining::text, v_err));
    perform pg_temp.check('student', 'п.6: сдача после лимита + 30 с — 0 баллов, «время вышло»',
      t_late_score = 0 and t_late_flag, coalesce(t_late_score || ' / ' || t_late_flag, v_err));
    perform pg_temp.check('student', 'п.6: сдача в срок засчитывается', t_ok_score = 100,
      coalesce(t_ok_score::text, v_err));
    perform pg_temp.check('student', 'п.6: ключи не отдаются, пока тест активен', t_review_active = 0,
      coalesce(t_review_active::text, v_err));
    perform pg_temp.check('student', 'п.6: ключи отдаются после завершения теста', t_review_finished = 1,
      coalesce(t_review_finished::text, v_err));
    perform pg_temp.check('student', 'п.6: после завершения разбор — вопрос, варианты, свой ответ и ключ (test_review)',
      t_review_rows = '2 + 2?|["3", "4"]|{1}|{1}', coalesce(t_review_rows, v_err));
    perform pg_temp.check('student', 'п.6: вопросы завершённого теста напрямую не читаются (только через test_review)',
      t_q_direct_finished = 0, coalesce(t_q_direct_finished::text, v_err));
    perform pg_temp.check('student', 'п.6: без результата вопросы завершённого теста не видны ни напрямую, ни в разборе',
      t_q3_direct = 0 and t_review3 = 0, coalesce(t_q3_direct || ' / ' || t_review3, v_err));
  else
    perform pg_temp.check('student', 'п.6: тесты', null, 'у группы нет пар — не из чего собрать тест');
  end if;

  -- Пропуск QR (п. 7)
  v := pg_temp.val(stu, 'select public.attendance_claim_ttl()::text');
  perform pg_temp.check('student', 'п.7: пропуск QR живёт 3 минуты', v = '00:03:00', v);

  -- ---------------------------------------------------------------------------
  -- Без входа (anon)
  -- ---------------------------------------------------------------------------
  v := pg_temp.val(null, 'select count(*) from public.grades');
  perform pg_temp.check('anon', 'оценки не видны', v = '0' or v like 'error:%', v);
  v := pg_temp.val(null, 'select count(*) from public.students');
  perform pg_temp.check('anon', 'студенты не видны', v = '0' or v like 'error:%', v);
  v := pg_temp.val(null, 'select count(*) from public.profiles');
  perform pg_temp.check('anon', 'профили не видны', v = '0' or v like 'error:%', v);
  r := pg_temp.run(null, format('select public.student_group(%L)', v_sid));
  perform pg_temp.check('anon', 'п.11: student_group() недоступна', r like 'error:%permission denied%', r);
  r := pg_temp.run(null, 'select public.is_admin()');
  perform pg_temp.check('anon', 'п.11: is_admin() недоступна', r like 'error:%permission denied%', r);
  r := pg_temp.run(null, 'select public.claim_attendance_token(''x'')');
  perform pg_temp.check('anon', 'claim_attendance_token доступна (вход по QR камерой)', r like '%QR%', r);

  -- ---------------------------------------------------------------------------
  -- Преподаватель: только свои группы и дисциплины
  -- ---------------------------------------------------------------------------
  v := pg_temp.val(tea,
    'select count(*) from public.grades g
      where not public.teaches_subject(public.student_group(g.student_id), g.subject_id)
        and not public.curates_student(g.student_id)');
  perform pg_temp.check('teacher', 'видит оценки только своих дисциплин', v = '0', v);
  v := pg_temp.val(tea,
    'select count(*) from public.attendance a join public.lessons l on l.id = a.lesson_id
      where l.teacher_id <> public.current_teacher_id() and not public.curates_student(a.student_id)');
  perform pg_temp.check('teacher', 'видит посещаемость только своих пар', v = '0', v);
  v := pg_temp.val(tea, 'select count(*) from public.students where not public.teaches_group(group_id)');
  perform pg_temp.check('teacher', 'видит студентов только своих групп', v = '0', v);
  v := pg_temp.val(tea,
    'select count(*) from public.submissions s
      where not exists (select 1 from public.assignments a
                         where a.id = s.assignment_id and a.teacher_id = public.current_teacher_id())');
  perform pg_temp.check('teacher', 'видит сдачи только по своим заданиям', v = '0', v);
  v := pg_temp.val(tea,
    'select count(*) from public.test_question_keys k
      where not exists (select 1 from public.test_questions q join public.tests t on t.id = q.test_id
                         where q.id = k.question_id and t.teacher_id = public.current_teacher_id())');
  perform pg_temp.check('teacher', 'видит ключи только своих тестов', v = '0', v);
  v := pg_temp.val(tea, 'select count(*) from public.audit_log');
  perform pg_temp.check('teacher', 'audit_log не виден', v = '0', v);
  r := pg_temp.run(tea, 'select secret from public.attendance_sessions');
  perform pg_temp.check('teacher', 'секрет QR-сессий не читается', r like 'error:%permission denied%', r);

  if v_foreign_subject is not null and v_t_student is not null then
    r := pg_temp.run(tea, format(
      'insert into public.grades (student_id, subject_id, academic_year, semester, rk1) values (%L, %L, %s, %s, 90)',
      v_t_student, v_foreign_subject, v_year, v_sem));
    perform pg_temp.check('teacher', 'не ставит оценку по чужой дисциплине', r like 'error:%row-level security%', r);
  else
    perform pg_temp.check('teacher', 'не ставит оценку по чужой дисциплине', null, 'нет чужой дисциплины');
  end if;
  r := pg_temp.run(tea, format('update public.grades set rk1 = 1 where subject_id = %L', v_foreign_subject));
  perform pg_temp.check('teacher', 'не меняет оценки по чужой дисциплине', r = 'ok:0', r);
  r := pg_temp.run(tea, 'insert into public.lessons (day, slot, group_id, subject_id, teacher_id, room_id, type)
                         select 0, 0, group_id, subject_id, teacher_id, room_id, type from public.lessons limit 1');
  perform pg_temp.check('teacher', 'не меняет расписание', r like 'error:%' or r = 'ok:0', r);
  r := pg_temp.run(tea, 'update public.profiles set role = ''admin''');
  perform pg_temp.check('teacher', 'не меняет роли (свою и чужие)', r = 'ok:0', r);
  r := pg_temp.run(tea, 'update public.institution_settings set name = ''X''');
  perform pg_temp.check('teacher', 'настройки учреждения не меняются', pg_temp.denied(r), r);
  r := pg_temp.run(tea, 'delete from public.audit_log');
  perform pg_temp.check('teacher', 'из audit_log не удаляет', pg_temp.denied(r), r);

  if v_t_lesson.id is not null and v_t_student is not null then
    -- п. 4: прямая запись в журнал — всегда ручная правка, автор — сам преподаватель
    v := pg_temp.val(tea, format(
      'insert into public.attendance (lesson_id, date, student_id, status, method, marked_by)
       values (%L, %L, %L, ''present'', ''qr'', gen_random_uuid())
       on conflict (lesson_id, date, student_id) do update
         set status = ''present'', method = ''qr'', marked_by = gen_random_uuid()
       returning method::text || ''/'' || (marked_by = auth.uid())::text',
      v_t_lesson.id, pg_temp.last_date(v_t_lesson.day), v_t_student));
    perform pg_temp.check('teacher', 'п.4: прямая запись в журнал — method manual, автор — он сам',
      v = 'manual/true', v);

    -- п. 12: updated_by в ведомости — всегда вошедший
    v := pg_temp.val(tea, format(
      'insert into public.grades (student_id, subject_id, academic_year, semester, rk1, updated_by)
       values (%L, %L, %s, %s, 50, gen_random_uuid())
       on conflict (institution_id, student_id, subject_id, academic_year, semester) do update
         set rk1 = 50, updated_by = gen_random_uuid()
       returning (updated_by = auth.uid())::text',
      v_t_student, v_t_lesson.subject_id, v_year, v_sem));
    perform pg_temp.check('teacher', 'п.12: updated_by оценки — сам преподаватель', v = 'true', v);

    -- Семестры (миграция 20261106120000_grade_terms): в закрытый семестр
    -- (прошлый учебный год) преподаватель не пишет, админ — пишет
    r := pg_temp.run(tea, format(
      'insert into public.grades (student_id, subject_id, academic_year, semester, rk1)
       values (%L, %L, %s, 1, 50)', v_t_student, v_t_lesson.subject_id, v_year - 1));
    perform pg_temp.check('teacher', 'не пишет в закрытый семестр ведомости (прошлый учебный год)',
      r like 'error:%Ведомость этого семестра закрыта%', r);
    r := pg_temp.run(adm, format(
      'insert into public.grades (student_id, subject_id, academic_year, semester, rk1)
       values (%L, %L, %s, 1, 50)', v_t_student, v_t_lesson.subject_id, v_year - 1));
    perform pg_temp.check('admin', 'пишет в любой семестр ведомости', r = 'ok:1', r);
    r := pg_temp.run(tea, format('select public.current_term(%L)', v_inst));
    perform pg_temp.check('teacher', 'current_term() закрыта клиенту', r like 'error:%permission denied%', r);

    -- п. 10: флаг blk.recalc не отключает аудит вне пересчёта
    v_n := null;
    v_err := null;
    begin
      perform pg_temp.login(tea);
      perform set_config('blk.recalc', 'on', true);
      insert into public.grades (student_id, subject_id, academic_year, semester, rk1)
      values (v_t_student, v_t_lesson.subject_id, v_year, v_sem, 51)
      on conflict (institution_id, student_id, subject_id, academic_year, semester) do update set rk1 = 51
      returning id into v_gid;
      reset role;
      select count(*) into v_n from public.audit_log
       where table_name = 'grades' and record_id = v_gid::text and created_at = now();
      raise exception '__rollback__';
    exception when others then
      if sqlerrm <> '__rollback__' then v_err := sqlerrm; end if;
    end;
    perform pg_temp.check('teacher', 'п.10: blk.recalc из сессии не отключает аудит', v_n >= 1,
      coalesce('записей аудита: ' || v_n, v_err));
  else
    perform pg_temp.check('teacher', 'п.4/10/12: журнал и ведомость', null, 'у преподавателя нет пар');
  end if;

  if v_t_sub.id is not null then
    -- п. 3: при проверке файл, дата и автор сдачи не меняются
    v := pg_temp.val(tea, format(
      'update public.submissions
          set storage_path = ''x/y/z.pdf'', submitted_at = ''2000-01-01'', student_id = %L,
              file_name = ''подмена.pdf'', status = ''returned'', feedback = ''rls-test'',
              grade = null, reviewed_by = auth.uid()
        where id = %L
       returning (storage_path = %L and student_id = %L and file_name = %L
                  and submitted_at = %L::timestamptz)::text',
      v_sid, v_t_sub.id, v_t_sub.storage_path, v_t_sub.student_id, v_t_sub.file_name,
      v_t_sub.submitted_at));
    perform pg_temp.check('teacher', 'п.3: при проверке файл, дата и автор сдачи не меняются', v = 'true', v);
  else
    perform pg_temp.check('teacher', 'п.3: при проверке файл, дата и автор сдачи не меняются', null, 'нет сдач по заданиям');
  end if;

  r := pg_temp.run(tea, format(
    'insert into public.materials (teacher_id, category, name, storage_path, size_bytes)
     values (%L, ''lecture'', ''x.pdf'', ''T-999/x.pdf'', 1)', v_tid));
  perform pg_temp.check('teacher', 'п.1: материал с путём вне своей папки отклоняется',
    r like '%папке преподавателя%', r);

  -- ---------------------------------------------------------------------------
  -- Админ
  -- ---------------------------------------------------------------------------
  r := pg_temp.run(adm, 'update public.institution_settings set name = name');
  perform pg_temp.check('admin', 'меняет настройки учреждения', r = 'ok:1', r);
  r := pg_temp.run(adm, format('update public.profiles set role = ''teacher'' where id = %L', v_suid));
  perform pg_temp.check('admin', 'меняет роли', r = 'ok:1', r);
  v := pg_temp.val(adm, 'select count(*) from public.audit_log');
  perform pg_temp.check('admin', 'читает audit_log', v not like 'error:%', v);
  r := pg_temp.run(adm, 'insert into public.audit_log (action, table_name) values (''INSERT'', ''x'')');
  perform pg_temp.check('admin', 'audit_log: вставка запрещена', r like 'error:%permission denied%', r);
  r := pg_temp.run(adm, 'update public.audit_log set action = ''DELETE''');
  perform pg_temp.check('admin', 'audit_log: изменение запрещено', r like 'error:%permission denied%', r);
  r := pg_temp.run(adm, 'delete from public.audit_log');
  perform pg_temp.check('admin', 'audit_log: удаление запрещено', r like 'error:%permission denied%', r);
  r := pg_temp.run(adm, 'truncate public.audit_log');
  perform pg_temp.check('admin', 'audit_log: truncate запрещён', r like 'error:%permission denied%', r);

  -- ---------------------------------------------------------------------------
  -- Личные данные: ИИН и телефон преподавателя — только админу
  -- (миграция 20261019120000_private_contacts)
  -- ---------------------------------------------------------------------------
  select string_agg(table_name || '.' || column_name, ', ') into p_cols
    from information_schema.columns
   where table_schema = 'public'
     and ((table_name = 'students' and column_name = 'iin')
       or (table_name = 'teachers' and column_name = 'phone'));
  perform pg_temp.check('private', 'в students нет iin, в teachers нет phone', p_cols is null,
    coalesce(p_cols, 'нет'));

  -- ИИН студента-теста и студента группы преподавателя, телефон преподавателя —
  -- временно (откатываются вместе с блоком), чтобы было что прятать
  select id into p_other from public.students
   where institution_id = v_inst and id <> v_sid and status = 'active' and archived_at is null
   order by (group_id = v_t_lesson.group_id) desc, id
   limit 1;
  begin
    insert into public.student_private (student_id, iin)
    values (v_sid, '990101300009'), (p_other, '990101300017')
    on conflict do nothing;
    insert into public.teacher_private (teacher_id, phone)
    values (v_tid, '+7 700 000 00 00')
    on conflict do nothing;

    p_stu_iin := pg_temp.val(stu, 'select count(*) from public.student_private');
    p_stu_phone := pg_temp.val(stu, 'select count(*) from public.teacher_private');
    p_tea_iin := pg_temp.val(tea, 'select count(*) from public.student_private');
    p_tea_phone := pg_temp.val(tea, 'select count(*) from public.teacher_private');
    p_adm_iin := pg_temp.val(adm, format(
      'select count(*) from public.student_private where student_id in (%L, %L)', v_sid, p_other));
    p_adm_phone := pg_temp.val(adm, format(
      'select count(*) from public.teacher_private where teacher_id = %L', v_tid));
    p_stu_write := pg_temp.run(stu, format(
      'update public.student_private set iin = %L where student_id = %L', '990101300025', v_sid));
    p_tea_write := pg_temp.run(tea, format(
      'insert into public.student_private (student_id, iin) values (%L, %L)
       on conflict (institution_id, student_id) do update set iin = excluded.iin', v_t_student, '990101300033'));
    p_tea_phone_write := pg_temp.run(tea, format(
      'update public.teacher_private set phone = %L where teacher_id = %L', '+7 700 111 11 11', v_tid));
    p_adm_write := pg_temp.run(adm, format(
      'update public.student_private set iin = %L where student_id = %L', '990101300025', v_sid));
    p_anon := pg_temp.run(null, 'select * from public.student_private');
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then raise; end if;
  end;

  perform pg_temp.check('private', 'студент не видит ИИН (и свой тоже)', p_stu_iin = '0', p_stu_iin);
  perform pg_temp.check('private', 'студент не видит телефоны преподавателей', p_stu_phone = '0', p_stu_phone);
  perform pg_temp.check('private', 'преподаватель не видит ИИН студентов своих групп', p_tea_iin = '0', p_tea_iin);
  perform pg_temp.check('private', 'преподаватель не видит телефоны (и свой тоже)', p_tea_phone = '0', p_tea_phone);
  perform pg_temp.check('private', 'admin видит ИИН (тестового и ещё одного студента)',
    p_adm_iin = case when p_other is null then '1' else '2' end, p_adm_iin || ' · ' || coalesce(p_other, 'другого студента нет'));
  perform pg_temp.check('private', 'admin видит телефон преподавателя', p_adm_phone = '1', p_adm_phone);
  perform pg_temp.check('private', 'студент не меняет ИИН', pg_temp.denied(p_stu_write), p_stu_write);
  perform pg_temp.check('private', 'преподаватель не записывает ИИН', pg_temp.denied(p_tea_write), p_tea_write);
  perform pg_temp.check('private', 'преподаватель не меняет телефон', pg_temp.denied(p_tea_phone_write), p_tea_phone_write);
  perform pg_temp.check('private', 'admin меняет ИИН', p_adm_write = 'ok:1', p_adm_write);
  perform pg_temp.check('private', 'anon: нет доступа к ИИН', p_anon like 'error:%permission denied%', p_anon);

  -- ---------------------------------------------------------------------------
  -- Уведомления (миграция 20261020120000_notifications): своя лента, запись
  -- только триггерами, объявления — админ / преподаватель своим группам
  -- ---------------------------------------------------------------------------
  select id into n_other_group from public.groups g
   where g.institution_id = v_inst
     and not exists (select 1 from public.lessons l
                      where l.institution_id = v_inst and l.group_id = g.id and l.teacher_id = v_tid)
     and not exists (select 1 from public.curriculum c
                      where c.institution_id = v_inst and c.group_id = g.id and c.teacher_id = v_tid)
   limit 1;
  n_tea_lesson_group := v_t_lesson.group_id;

  begin
    -- Все типы включены (настройки по умолчанию) — до отката блока
    update public.profiles set settings = '{}' where id in (v_suid, v_tuid);

    -- Строки в лентах студента и преподавателя (от postgres)
    insert into public.inbox (profile_id, kind, title, target)
    values (v_suid, 'deadline', 'rls-test студент', 'assignments'),
           (v_tuid, 'submission_new', 'rls-test преподаватель', 'review');

    n_stu_foreign := pg_temp.val(stu, 'select count(*) from public.inbox where profile_id <> auth.uid()')::int;
    n_tea_foreign := pg_temp.val(tea, 'select count(*) from public.inbox where profile_id <> auth.uid()')::int;
    n_adm_foreign := pg_temp.val(adm, 'select count(*) from public.inbox where profile_id <> auth.uid()')::int;
    n_stu_insert := pg_temp.run(stu, format(
      'insert into public.inbox (profile_id, kind, title, target) values (%L, ''grade'', ''x'', ''grades'')', v_suid));
    n_stu_update := pg_temp.run(stu, 'update public.inbox set title = ''подмена''');
    n_stu_notify := pg_temp.run(stu, format(
      'select public.notify(%L, ''grade'', ''x'', ''x'', ''grades'')', v_tuid));
    -- Чужой id студент не видит — передаём его напрямую
    select array_agg(id) into n_ids from public.inbox where profile_id = v_tuid;
    n_mark_foreign := pg_temp.val(stu, format('select public.mark_inbox_read(%L::uuid[])', n_ids));
    n_mark_own := pg_temp.val(stu, 'select public.mark_inbox_read(null)');

    -- Объявления
    n_stu_announce := pg_temp.run(stu, format(
      'insert into public.notifications (title, message, audience, group_id, author_id)
       values (''x'', ''x'', ''group'', %L, auth.uid())', v_sgroup));
    n_tea_own_group := pg_temp.run(tea, format(
      'insert into public.notifications (title, message, audience, group_id, author_id)
       values (''x'', ''x'', ''group'', %L, auth.uid())', n_tea_lesson_group));
    n_tea_other_group := pg_temp.run(tea, format(
      'insert into public.notifications (title, message, audience, group_id, author_id)
       values (''x'', ''x'', ''group'', %L, auth.uid())', n_other_group));
    n_tea_teachers := pg_temp.run(tea,
      'insert into public.notifications (title, message, audience, author_id)
       values (''x'', ''x'', ''teachers'', auth.uid())');
    n_tea_everyone := pg_temp.run(tea,
      'insert into public.notifications (title, message, audience, author_id)
       values (''x'', ''x'', ''everyone'', auth.uid())');

    -- Объявление админа «всем» → в ленты студента и преподавателя, не автору
    perform pg_temp.login(adm);
    insert into public.notifications (title, message, audience, author_id)
    values ('rls-test всем', 'текст', 'everyone', auth.uid());
    reset role;
    select count(*) filter (where profile_id = v_suid),
           count(*) filter (where profile_id = v_tuid),
           count(*) filter (where profile_id = (select id from auth.users where lower(email) = adm))
      into n_fanout_stu, n_fanout_tea, n_fanout_author
      from public.inbox i join public.notifications n on n.id = i.notification_id
     where n.title = 'rls-test всем';

    -- Ведомость: одно непрочитанное на дисциплину × контрольную точку
    insert into public.grades (student_id, subject_id, semester, rk1)
    values (v_sid, v_s_lesson.subject_id, 11, 70);
    update public.grades set rk1 = 75 where institution_id = v_inst and student_id = v_sid and subject_id = v_s_lesson.subject_id and semester = 11;
    select count(*), max(body) into n_grade_rows, n_grade_body from public.inbox
     where profile_id = v_suid and key = format('grade:%s:%s:11:rk1', v_s_lesson.subject_id, v_year);
    update public.inbox set read_at = now()
     where profile_id = v_suid and key = format('grade:%s:%s:11:rk1', v_s_lesson.subject_id, v_year);
    update public.grades set rk1 = 80 where institution_id = v_inst and student_id = v_sid and subject_id = v_s_lesson.subject_id and semester = 11;
    select count(*) into n_grade_after_read from public.inbox
     where profile_id = v_suid and key = format('grade:%s:%s:11:rk1', v_s_lesson.subject_id, v_year);

    -- Выключенный тип «Оценки» не создаёт уведомлений, «Оценки за занятия» — независимы
    update public.profiles set settings = jsonb_build_object('notify', jsonb_build_object('grades', false))
     where id = v_suid;
    update public.grades set rk2 = 60 where institution_id = v_inst and student_id = v_sid and subject_id = v_s_lesson.subject_id and semester = 11;
    select count(*) into n_grade_off from public.inbox
     where profile_id = v_suid and key = format('grade:%s:%s:11:rk2', v_s_lesson.subject_id, v_year);

    -- Журнал: балл за занятие (одно на пару), отсутствие и его исправление
    n_date := pg_temp.last_date(v_s_lesson.day);
    insert into public.attendance (lesson_id, date, student_id, present, status, score)
    values (v_s_lesson.id, n_date, v_sid, true, 'present', 81)
    on conflict (lesson_id, date, student_id) do update set present = true, status = 'present', score = 81;
    update public.attendance set score = 92
     where lesson_id = v_s_lesson.id and date = n_date and student_id = v_sid;
    select count(*), max(body) into n_score_rows, n_score_body from public.inbox
     where profile_id = v_suid and key = format('score:%s:%s', v_s_lesson.id, n_date);
    n_score_with_grades_off := n_score_rows;
    update public.attendance set present = false, status = 'absent'
     where lesson_id = v_s_lesson.id and date = n_date and student_id = v_sid;
    select count(*) into n_absent from public.inbox
     where profile_id = v_suid and key = format('absent:%s:%s', v_s_lesson.id, n_date);
    update public.attendance set present = true, status = 'excused'
     where lesson_id = v_s_lesson.id and date = n_date and student_id = v_sid;
    select count(*) into n_absent_fixed from public.inbox
     where profile_id = v_suid and key = format('absent:%s:%s', v_s_lesson.id, n_date);

    -- Новое задание со сроком через 2 часа → «новое задание», напоминание — один раз
    insert into public.assignments (subject_id, group_id, teacher_id, title, deadline)
    values (v_s_lesson.subject_id, v_sgroup, v_tid, 'rls-test задание', now() + interval '2 hours')
    returning id into n_assign_id;
    select count(*) into n_assign from public.inbox
     where profile_id = v_suid and key = 'assignment:' || n_assign_id;
    n_deadline_rpc := pg_temp.val(stu, 'select public.notify_deadlines()');
    perform public.notify_deadlines();
    select count(*) into n_deadline from public.inbox
     where profile_id = v_suid and key = 'deadline:' || n_assign_id;

    -- Сдача → преподавателю; проверка → студенту
    insert into public.submissions (assignment_id, student_id, file_name, storage_path, size_bytes)
    values (n_assign_id, v_sid, 'x.pdf', n_assign_id || '/' || v_sid || '/x.pdf', 1)
    returning id into n_sub_id;
    select max(title) into n_sub_teacher from public.inbox
     where profile_id = v_tuid and key = 'submissions:' || n_assign_id;
    update public.submissions set status = 'graded', grade = 90, reviewed_at = now()
     where id = n_sub_id;
    select max(title) into n_sub_reviewed from public.inbox
     where profile_id = v_suid and key = 'review:' || n_sub_id;

    -- Тест: опубликован → студентам группы; завершён → разбор сдававшим
    insert into public.tests (title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
    values ('rls-test тест', v_s_lesson.subject_id, v_sgroup, v_tid, 10, 'active', now())
    returning id into n_test_id;
    select count(*) into n_test from public.inbox
     where profile_id = v_suid and key = 'test:' || n_test_id;
    insert into public.test_results (test_id, student_id, correct_count, total, score)
    values (n_test_id, v_sid, 1, 1, 100);
    update public.tests set status = 'finished' where id = n_test_id;
    select count(*) into n_test_review from public.inbox
     where profile_id = v_suid and key = 'test-review:' || n_test_id;

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then n_err := sqlerrm; end if;
  end;

  perform pg_temp.check('notifications', 'сценарии выполнились без ошибок', n_err is null, n_err);
  perform pg_temp.check('notifications', 'студент видит только свою ленту', n_stu_foreign = 0, n_stu_foreign::text);
  perform pg_temp.check('notifications', 'преподаватель видит только свою ленту', n_tea_foreign = 0, n_tea_foreign::text);
  perform pg_temp.check('notifications', 'админ видит только свою ленту', n_adm_foreign = 0, n_adm_foreign::text);
  perform pg_temp.check('notifications', 'в inbox напрямую не пишет', n_stu_insert like 'error:%permission denied%', n_stu_insert);
  perform pg_temp.check('notifications', 'inbox напрямую не меняет', n_stu_update like 'error:%permission denied%', n_stu_update);
  perform pg_temp.check('notifications', 'notify() недоступна клиенту', n_stu_notify like 'error:%permission denied%', n_stu_notify);
  perform pg_temp.check('notifications', 'mark_inbox_read не трогает чужие', n_mark_foreign = '0', n_mark_foreign);
  perform pg_temp.check('notifications', 'mark_inbox_read(null) читает свои', n_mark_own::int >= 1, n_mark_own);
  perform pg_temp.check('notifications', 'студент не создаёт объявления', n_stu_announce like 'error:%row-level security%', n_stu_announce);
  perform pg_temp.check('notifications', 'преподаватель пишет своей группе', n_tea_own_group = 'ok:1', n_tea_own_group);
  perform pg_temp.check('notifications', 'преподаватель не пишет чужой группе',
    case when n_other_group is null then null else n_tea_other_group like 'error:%row-level security%' end,
    coalesce(n_tea_other_group, 'нет чужой группы'));
  perform pg_temp.check('notifications', 'преподаватель не пишет всем преподавателям', n_tea_teachers like 'error:%row-level security%', n_tea_teachers);
  perform pg_temp.check('notifications', 'преподаватель не пишет «всем»', n_tea_everyone like 'error:%row-level security%', n_tea_everyone);
  perform pg_temp.check('notifications', 'объявление админа «всем» — студенту и преподавателю, не автору',
    n_fanout_stu = 1 and n_fanout_tea = 1 and n_fanout_author = 0,
    format('студент %s, преподаватель %s, автор %s', n_fanout_stu, n_fanout_tea, n_fanout_author));
  perform pg_temp.check('notifications', 'оценка РК: повторное изменение обновляет непрочитанное',
    n_grade_rows = 1 and n_grade_body like 'РК1 — 75%', format('%s строк · %s', n_grade_rows, n_grade_body));
  perform pg_temp.check('notifications', 'оценка РК после прочтения — новое уведомление', n_grade_after_read = 2, n_grade_after_read::text);
  perform pg_temp.check('notifications', 'выключенный тип «Оценки» не уведомляет', n_grade_off = 0, n_grade_off::text);
  perform pg_temp.check('notifications', 'балл за занятие: одно уведомление на пару, обновляется',
    n_score_rows = 1 and n_score_body like '92 баллов%', format('%s строк · %s', n_score_rows, n_score_body));
  perform pg_temp.check('notifications', '«Оценки за занятия» не зависят от «Оценки (РК/экзамен)»', n_score_with_grades_off = 1,
    n_score_with_grades_off::text);
  perform pg_temp.check('notifications', 'отсутствие уведомляет, исправление убирает',
    n_absent = 1 and n_absent_fixed = 0, format('%s → %s', n_absent, n_absent_fixed));
  perform pg_temp.check('notifications', 'новое задание — студентам группы', n_assign = 1, n_assign::text);
  perform pg_temp.check('notifications', 'напоминание о дедлайне — один раз (повторный вызов не дублирует)',
    n_deadline = 1 and n_deadline_rpc not like 'error:%', format('%s · rpc %s', n_deadline, n_deadline_rpc));
  perform pg_temp.check('notifications', 'новая сдача — преподавателю задания', n_sub_teacher like 'Новые работы:%',
    coalesce(n_sub_teacher, 'нет'));
  perform pg_temp.check('notifications', 'проверенная работа — студенту', n_sub_reviewed like 'Работа проверена:%',
    coalesce(n_sub_reviewed, 'нет'));
  perform pg_temp.check('notifications', 'тест: публикация и разбор — студенту',
    n_test = 1 and n_test_review = 1, format('%s / %s', n_test, n_test_review));

  -- ---------------------------------------------------------------------------
  -- Web Push (миграция 20261021120000_web_push): подписки — только свои,
  -- очередь push в inbox, отправитель — только секретный ключ
  -- ---------------------------------------------------------------------------
  begin
    delete from public.push_subscriptions where profile_id in (v_suid, v_tuid);
    insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
    values (v_suid, 'https://fcm.googleapis.com/fcm/send/rls-test-student', 'k', 'a'),
           (v_tuid, 'https://web.push.apple.com/rls-test-teacher', 'k', 'a');

    w_stu_own := pg_temp.val(stu, 'select count(*) from public.push_subscriptions where profile_id = auth.uid()');
    w_stu_foreign := pg_temp.val(stu, 'select count(*) from public.push_subscriptions where profile_id <> auth.uid()');
    w_tea_foreign := pg_temp.val(tea, 'select count(*) from public.push_subscriptions where profile_id <> auth.uid()');
    w_stu_insert := pg_temp.run(stu, format(
      'insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
       values (%L, ''https://fcm.googleapis.com/fcm/send/rls-x'', ''k'', ''a'')', v_suid));
    w_stu_update := pg_temp.run(stu, 'update public.push_subscriptions set p256dh = ''подмена''');
    w_stu_delete_foreign := pg_temp.run(stu,
      'delete from public.push_subscriptions where endpoint = ''https://web.push.apple.com/rls-test-teacher''');
    w_stu_delete_own := pg_temp.run(stu,
      'delete from public.push_subscriptions where endpoint = ''https://fcm.googleapis.com/fcm/send/rls-test-student''');
    w_bad_endpoint := pg_temp.run(stu,
      'select public.save_push_subscription(''https://evil.example.com/x'', ''k'', ''a'')');
    w_stu_claim := pg_temp.run(stu, 'select * from public.claim_push_batch(10)');
    w_stu_finish := pg_temp.run(stu, 'select public.finish_push_batch(''{}''::uuid[])');
    w_anon := pg_temp.run(null, 'select * from public.push_subscriptions');

    -- Браузер, где был студент, перешёл к преподавателю (общий компьютер)
    perform pg_temp.login(tea);
    perform public.save_push_subscription(
      'https://fcm.googleapis.com/fcm/send/rls-test-student', 'k2', 'a2', 'rls-test');
    reset role;
    select profile_id into w_moved from public.push_subscriptions
     where endpoint = 'https://fcm.googleapis.com/fcm/send/rls-test-student';

    -- Очередь: у студента есть подписка, у преподавателя — нет
    update public.push_subscriptions set profile_id = v_suid
     where endpoint = 'https://fcm.googleapis.com/fcm/send/rls-test-student';
    delete from public.push_subscriptions where profile_id = v_tuid;
    update public.profiles set settings = '{}' where id in (v_suid, v_tuid);

    insert into public.inbox (profile_id, kind, title, target, ref)
    values (v_suid, 'announcement', 'rls-test инфо', 'announcement', '{"level": "info"}'),
           (v_suid, 'announcement', 'rls-test важное', 'announcement', '{"level": "important"}');
    select bool_or(push_pending) filter (where title = 'rls-test инфо'),
           bool_or(push_pending) filter (where title = 'rls-test важное')
      into w_info, w_important
      from public.inbox where profile_id = v_suid and title like 'rls-test %';

    perform public.notify(v_suid, 'grade', 'rls-test оценка', 'РК1 — 70', 'grades', '{}', 'rls-test:push', 'merge');
    select id, push_pending into w_grade_id, w_pending from public.inbox
     where profile_id = v_suid and key = 'rls-test:push';
    select count(*) into w_claimed from public.claim_push_batch(500) c where c.id = w_grade_id;
    select count(*) into w_claimed_again from public.claim_push_batch(500) c where c.id = w_grade_id;
    perform public.finish_push_batch(array[w_grade_id]);
    select not push_pending and push_sent_at is not null into w_finished
      from public.inbox where id = w_grade_id;

    -- merge через минуту: в ленте — сразу, push — после паузы 30 мин
    update public.inbox set created_at = created_at - interval '1 minute' where id = w_grade_id;
    perform public.notify(v_suid, 'grade', 'rls-test оценка', 'РК1 — 75', 'grades', '{}', 'rls-test:push', 'merge');
    select push_pending into w_merge_pending from public.inbox where id = w_grade_id;
    select count(*) into w_merge_claimed from public.claim_push_batch(500) c where c.id = w_grade_id;
    update public.inbox set read_at = now() where id = w_grade_id;
    select push_pending into w_read_pending from public.inbox where id = w_grade_id;

    perform public.notify(v_tuid, 'submission_new', 'rls-test сдача', '', 'review', '{}', 'rls-test:push-t', 'merge');
    select not push_pending into w_no_sub from public.inbox
     where profile_id = v_tuid and key = 'rls-test:push-t';

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then w_err := sqlerrm; end if;
  end;

  perform pg_temp.check('push', 'сценарии выполнились без ошибок', w_err is null, w_err);
  perform pg_temp.check('push', 'студент видит свою подписку', w_stu_own = '1', w_stu_own);
  perform pg_temp.check('push', 'студент не видит чужие подписки', w_stu_foreign = '0', w_stu_foreign);
  perform pg_temp.check('push', 'преподаватель не видит чужие подписки', w_tea_foreign = '0', w_tea_foreign);
  perform pg_temp.check('push', 'напрямую подписку не создать (только RPC)', w_stu_insert like 'error:%permission denied%', w_stu_insert);
  perform pg_temp.check('push', 'подписку не изменить', w_stu_update like 'error:%permission denied%', w_stu_update);
  perform pg_temp.check('push', 'чужую подписку не удалить', w_stu_delete_foreign = 'ok:0', w_stu_delete_foreign);
  perform pg_temp.check('push', 'свою подписку удаляет', w_stu_delete_own = 'ok:1', w_stu_delete_own);
  perform pg_temp.check('push', 'endpoint не push-сервиса отклоняется', w_bad_endpoint like 'error:%', w_bad_endpoint);
  perform pg_temp.check('push', 'браузер переходит к новому аккаунту', w_moved = v_tuid, coalesce(w_moved::text, 'нет'));
  perform pg_temp.check('push', 'claim_push_batch недоступна клиенту', w_stu_claim like 'error:%permission denied%', w_stu_claim);
  perform pg_temp.check('push', 'finish_push_batch недоступна клиенту', w_stu_finish like 'error:%permission denied%', w_stu_finish);
  perform pg_temp.check('push', 'anon: нет доступа к подпискам', w_anon like 'error:%permission denied%', w_anon);
  perform pg_temp.check('push', 'объявление «Инфо» — только в ленте, «Важное» — в push',
    not w_info and w_important, format('инфо %s · важное %s', w_info, w_important));
  perform pg_temp.check('push', 'оценка → в очередь push', w_pending, w_pending::text);
  perform pg_temp.check('push', 'claim берёт строку один раз (аренда)',
    w_claimed = 1 and w_claimed_again = 0, format('%s / %s', w_claimed, w_claimed_again));
  perform pg_temp.check('push', 'finish закрывает строку', w_finished, w_finished::text);
  perform pg_temp.check('push', 'merge: снова в очереди, но не раньше 30 мин',
    w_merge_pending and w_merge_claimed = 0, format('%s / %s', w_merge_pending, w_merge_claimed));
  perform pg_temp.check('push', 'прочитанное уходит из очереди', not w_read_pending, w_read_pending::text);
  perform pg_temp.check('push', 'без подписок — не в очереди', w_no_sub, w_no_sub::text);

  -- ---------------------------------------------------------------------------
  -- Панель разработчика (миграции 20261022120000_dev_panel и
  -- 20261023120100_developer_role_apply): разработчик — отдельная роль вне
  -- учреждения (профиль с is_developer = true), dev_* — только ему, флаг и
  -- роль — только из SQL, данные учреждения ему закрыты, ai_usage закрыта,
  -- обращения — только свои, режим обслуживания блокирует всех, кроме него.
  -- Флаги и роли здесь не меняются; перед записью от postgres — сброс claims.
  -- ---------------------------------------------------------------------------
  select lower(u.email), p.id into dev, d_duid
    from public.profiles p join auth.users u on u.id = p.id
   where p.is_developer
   order by p.created_at, p.id
   limit 1;
  d_has := dev is not null;
  select (select count(*) from public.teachers where profile_id = d_duid)
       + (select count(*) from public.students where profile_id = d_duid)
    into d_dev_linked;
  perform pg_temp.check('dev', 'есть разработчик (profiles.is_developer)', case when d_has then true end,
    coalesce(dev, 'нет — проверки разработчика пропущены'));

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;

    -- Без флага (и админ учреждения) — dev_* недоступны
    d_stu_health := pg_temp.run(stu, 'select public.dev_health()');
    d_tea_usage := pg_temp.run(tea, 'select public.dev_usage()');
    d_adm_ai := pg_temp.run(adm, 'select public.dev_ai_usage()');
    d_adm_tickets := pg_temp.run(adm, 'select public.dev_tickets()');
    d_adm_maint := pg_temp.run(adm, 'select public.dev_set_maintenance(true)');
    d_stu_reply := pg_temp.run(stu, format('select public.dev_reply_ticket(%L, ''ответ'')', gen_random_uuid()));
    d_stu_is_dev := pg_temp.val(stu, 'select public.is_developer()');

    -- Флаг и роль себе не поставить: ни update, ни под админом, ни через update_my_profile
    d_stu_flag := pg_temp.run(stu, 'update public.profiles set is_developer = true where id = auth.uid()');
    d_adm_flag := pg_temp.run(adm, 'update public.profiles set is_developer = true, role = ''developer'' where id = auth.uid()');
    d_adm_role := pg_temp.run(adm, format('update public.profiles set role = ''developer'' where id = %L', v_suid));
    begin
      perform pg_temp.login(stu);
      perform public.update_my_profile(null, '{"is_developer": true}'::jsonb);
      reset role;
      perform pg_temp.clear_claims();
      select is_developer into d_rpc_flag from public.profiles where id = v_suid;
      raise exception 'blk:rollback';
    exception when others then
      if sqlerrm <> 'blk:rollback' then d_rpc_flag := true; end if;
    end;

    -- ai_usage: клиенту закрыта целиком
    insert into public.ai_usage (role, feature, model, status, latency_ms)
    values ('student', 'blink', 'rls-test', 'ok', 100);
    d_ai_stu := pg_temp.run(stu, 'select * from public.ai_usage');
    d_ai_tea_insert := pg_temp.run(tea,
      'insert into public.ai_usage (role, feature, status, latency_ms) values (''teacher'', ''blink'', ''ok'', 1)');
    d_ai_adm := pg_temp.run(adm, 'select * from public.ai_usage');
    d_ai_anon := pg_temp.run(null, 'select * from public.ai_usage');

    -- Обращения: создать — только RPC, видны только свои
    perform pg_temp.login(stu);
    d_ticket := public.create_support_ticket('rls-test: не открывается тест', '/m/student?t=secret#x', 'rls-test', '0.1.0');
    reset role;
    perform pg_temp.login(tea);
    perform public.create_support_ticket('rls-test: не грузится журнал', '/teacher', 'rls-test', '0.1.0');
    reset role;
    perform pg_temp.clear_claims();
    -- По id: на живой базе у тестового студента бывают и другие обращения
    d_own := (pg_temp.val(stu, format(
      'select count(*) from public.support_tickets where id = %L and profile_id = auth.uid()', d_ticket)))::int;
    d_foreign_stu := pg_temp.val(stu, 'select count(*) from public.support_tickets where profile_id is distinct from auth.uid()');
    d_foreign_tea := pg_temp.val(tea, 'select count(*) from public.support_tickets where profile_id is distinct from auth.uid()');
    d_foreign_adm := pg_temp.val(adm, 'select count(*) from public.support_tickets where profile_id is distinct from auth.uid()');
    d_ticket_insert := pg_temp.run(stu, format(
      'insert into public.support_tickets (profile_id, role, message) values (%L, ''student'', ''напрямую'')', v_suid));
    d_ticket_update := pg_temp.run(stu, 'update public.support_tickets set status = ''done''');
    d_ticket_limit := pg_temp.run(stu,
      'select public.create_support_ticket(''rls-test: ещё '' || g) from generate_series(1, 5) g');

    -- Режим обслуживания для не-разработчиков: PostgREST вызывает check_request()
    d_open_stu := pg_temp.run(stu, 'select public.check_request()');
    update public.app_settings set maintenance = true where id;
    d_maint_stu := pg_temp.run(stu, 'select public.check_request()');
    d_maint_tea := pg_temp.run(tea, 'select public.check_request()');
    d_maint_adm := pg_temp.run(adm, 'select public.check_request()');
    d_maint_anon := pg_temp.run(null, 'select public.check_request()');
    d_maint_status := pg_temp.run(stu,
      'select set_config(''request.path'', ''/rpc/app_status'', true), public.check_request()');
    d_maint_flag := pg_temp.val(stu, 'select public.app_status() ->> ''maintenance''');
    update public.app_settings set maintenance = false where id;

    if d_has then
      -- Разработчик вне учреждения: данные учреждения не читает
      d_dev_role := pg_temp.val(dev, 'select role::text from public.profiles where id = auth.uid()');
      d_dev_grades := pg_temp.val(dev, 'select count(*) from public.grades');
      d_dev_students := pg_temp.val(dev, 'select count(*) from public.students');
      d_dev_private := pg_temp.val(dev, 'select count(*) from public.student_private');
      d_dev_teachers := pg_temp.val(dev, 'select count(*) from public.teachers');
      d_dev_lessons := pg_temp.val(dev, 'select count(*) from public.lessons');
      d_dev_inst := pg_temp.val(dev, 'select count(*) from public.institution_settings');
      d_dev_files := pg_temp.val(dev, 'select count(*) from storage.objects');
      d_dev_write := pg_temp.run(dev, format(
        'update public.grades set rk1 = 100 where student_id = %L', v_sid));
      d_dev_ticket := pg_temp.run(dev, 'select public.create_support_ticket(''rls-test от разработчика'')');
      -- Учреждение не видит и не меняет профиль разработчика
      d_adm_sees_dev := pg_temp.val(adm, format('select count(*) from public.profiles where id = %L', d_duid));
      d_adm_demote := pg_temp.run(adm, format('update public.profiles set role = ''admin'' where id = %L', d_duid));

      -- Привязка по email разработчика не трогает: ни запись, ни роль
      select email into d_link_email from public.students
       where institution_id = v_inst and profile_id is null and email is not null and email <> '' limit 1;
      if d_link_email is not null then
        perform public.link_person(d_duid, d_link_email);
        select role::text into d_link_role from public.profiles where id = d_duid;
        select count(*) into d_link_count from public.students where profile_id = d_duid;
      end if;

      -- Объявление админа «всем» — не разработчику, даже если его аккаунт
      -- оказался привязан к записи преподавателя (как было на живой базе)
      update public.teachers set profile_id = d_duid
       where institution_id = v_inst
         and id = (select id from public.teachers
                    where institution_id = v_inst
                      and profile_id is null and status = 'active' and archived_at is null
                    order by id limit 1);
      perform pg_temp.login(adm);
      insert into public.notifications (title, message, audience, author_id)
      values ('rls-test всем (dev)', 'текст', 'everyone', auth.uid())
      returning id into d_notif_id;
      reset role;
      perform pg_temp.clear_claims();
      select count(*) into d_dev_fanout from public.inbox
       where notification_id = d_notif_id and profile_id = d_duid;

      -- Обращения без автора, ответ, агрегаты
      perform pg_temp.login(dev);
      d_dev_list := public.dev_tickets();
      perform public.dev_reply_ticket(d_ticket, 'rls-test: исправили, обновите приложение');
      perform public.dev_health();
      perform public.dev_ai_usage();
      d_usage_dev := (public.dev_usage() -> 'roles') ? 'developer';
      reset role;
      perform pg_temp.clear_claims();
      d_reply_seen := pg_temp.val(stu, format('select dev_reply from public.support_tickets where id = %L', d_ticket));
      select count(*) into d_reply_inbox from public.inbox
       where profile_id = v_suid and kind = 'support' and key = 'support:' || d_ticket;

      -- Обслуживание: разработчик работает и включает режим через RPC
      update public.app_settings set maintenance = true where id;
      d_maint_dev := pg_temp.run(dev, 'select public.check_request()');
      update public.app_settings set maintenance = false where id;
      perform pg_temp.login(dev);
      perform public.dev_set_maintenance(true, 'rls-test');
      reset role;
      perform pg_temp.clear_claims();
      select maintenance into d_set_by_dev from public.app_settings;
    end if;

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then d_err := sqlerrm; end if;
  end;

  perform pg_temp.check('dev', 'сценарии выполнились без ошибок', d_err is null, d_err);
  perform pg_temp.check('dev', 'студент не вызывает dev_health', d_stu_health like 'error:%Нет доступа%', d_stu_health);
  perform pg_temp.check('dev', 'преподаватель не вызывает dev_usage', d_tea_usage like 'error:%Нет доступа%', d_tea_usage);
  perform pg_temp.check('dev', 'админ учреждения не вызывает dev_ai_usage', d_adm_ai like 'error:%Нет доступа%', d_adm_ai);
  perform pg_temp.check('dev', 'админ учреждения не видит обращения (dev_tickets)', d_adm_tickets like 'error:%Нет доступа%', d_adm_tickets);
  perform pg_temp.check('dev', 'админ учреждения не включает обслуживание', d_adm_maint like 'error:%Нет доступа%', d_adm_maint);
  perform pg_temp.check('dev', 'студент не отвечает на обращения', d_stu_reply like 'error:%Нет доступа%', d_stu_reply);
  perform pg_temp.check('dev', 'is_developer() без флага — false', d_stu_is_dev = 'false', d_stu_is_dev);
  perform pg_temp.check('dev', 'флаг себе не поставить (update профиля)', pg_temp.denied(d_stu_flag), d_stu_flag);
  perform pg_temp.check('dev', 'админ не делает себя разработчиком', d_adm_flag like 'error:%только SQL-запросом%', d_adm_flag);
  perform pg_temp.check('dev', 'админ не назначает роль developer другим', d_adm_role like 'error:%только SQL-запросом%', d_adm_role);
  perform pg_temp.check('dev', 'update_my_profile флаг не ставит', d_rpc_flag is false, coalesce(d_rpc_flag::text, 'null'));
  perform pg_temp.check('dev', 'ai_usage: студент не читает', d_ai_stu like 'error:%permission denied%', d_ai_stu);
  perform pg_temp.check('dev', 'ai_usage: преподаватель не пишет', d_ai_tea_insert like 'error:%permission denied%', d_ai_tea_insert);
  perform pg_temp.check('dev', 'ai_usage: админ не читает', d_ai_adm like 'error:%permission denied%', d_ai_adm);
  perform pg_temp.check('dev', 'ai_usage: anon не читает', d_ai_anon like 'error:%permission denied%', d_ai_anon);
  perform pg_temp.check('dev', 'обращение: своё созданное видно', d_own = 1, d_own::text);
  perform pg_temp.check('dev', 'обращения: студент не видит чужие', d_foreign_stu = '0', d_foreign_stu);
  perform pg_temp.check('dev', 'обращения: преподаватель не видит чужие', d_foreign_tea = '0', d_foreign_tea);
  perform pg_temp.check('dev', 'обращения: админ не видит чужие', d_foreign_adm = '0', d_foreign_adm);
  perform pg_temp.check('dev', 'обращение напрямую не создать (только RPC)', d_ticket_insert like 'error:%permission denied%', d_ticket_insert);
  perform pg_temp.check('dev', 'статус своего обращения не изменить', d_ticket_update like 'error:%permission denied%', d_ticket_update);
  perform pg_temp.check('dev', 'обращения: не больше 5 в час', d_ticket_limit like 'error:%Слишком много обращений%', d_ticket_limit);
  perform pg_temp.check('dev', 'без режима обслуживания запросы проходят', d_open_stu = 'ok:1', d_open_stu);
  perform pg_temp.check('dev', 'обслуживание: студент блокируется (PT503)', d_maint_stu like 'error:%технические работы%', d_maint_stu);
  perform pg_temp.check('dev', 'обслуживание: преподаватель блокируется', d_maint_tea like 'error:%технические работы%', d_maint_tea);
  perform pg_temp.check('dev', 'обслуживание: админ учреждения блокируется', d_maint_adm like 'error:%технические работы%', d_maint_adm);
  perform pg_temp.check('dev', 'обслуживание: anon блокируется', d_maint_anon like 'error:%технические работы%', d_maint_anon);
  perform pg_temp.check('dev', 'обслуживание: /rpc/app_status открыт всем', d_maint_status = 'ok:1', d_maint_status);
  perform pg_temp.check('dev', 'app_status сообщает о режиме', d_maint_flag = 'true', d_maint_flag);

  perform pg_temp.check('dev', 'разработчик: роль developer', case when d_has then d_dev_role = 'developer' end, d_dev_role);
  perform pg_temp.check('dev', 'разработчик не читает grades', case when d_has then d_dev_grades = '0' end, d_dev_grades);
  perform pg_temp.check('dev', 'разработчик не читает students', case when d_has then d_dev_students = '0' end, d_dev_students);
  perform pg_temp.check('dev', 'разработчик не читает student_private (ИИН)', case when d_has then d_dev_private = '0' end, d_dev_private);
  perform pg_temp.check('dev', 'разработчик не читает teachers', case when d_has then d_dev_teachers = '0' end, d_dev_teachers);
  perform pg_temp.check('dev', 'разработчик не читает расписание', case when d_has then d_dev_lessons = '0' end, d_dev_lessons);
  perform pg_temp.check('dev', 'разработчик не читает настройки учреждения', case when d_has then d_dev_inst = '0' end, d_dev_inst);
  perform pg_temp.check('dev', 'разработчик не видит файлы Storage', case when d_has then d_dev_files = '0' end, d_dev_files);
  perform pg_temp.check('dev', 'разработчик не меняет оценки', case when d_has then pg_temp.denied(d_dev_write) end, d_dev_write);
  perform pg_temp.check('dev', 'разработчик не пишет обращения', case when d_has then d_dev_ticket like 'error:%' end, d_dev_ticket);
  perform pg_temp.check('dev', 'админ не видит профиль разработчика', case when d_has then d_adm_sees_dev = '0' end, d_adm_sees_dev);
  perform pg_temp.check('dev', 'админ не понижает разработчика', case when d_has then pg_temp.denied(d_adm_demote) end, d_adm_demote);
  perform pg_temp.check('dev', 'разработчик не привязан к записям учреждения', case when d_has then d_dev_linked = 0 end,
    d_dev_linked::text);
  perform pg_temp.check('dev', 'link_person не привязывает разработчика и не меняет роль',
    case when d_has and d_link_email is not null then d_link_role = 'developer' and d_link_count = 0 end,
    coalesce(d_link_role || ' · ' || d_link_count, 'нет студента без аккаунта'));
  perform pg_temp.check('dev', 'объявление «всем» разработчику не приходит (даже с привязкой)',
    case when d_has then d_dev_fanout = 0 end, d_dev_fanout::text);
  perform pg_temp.check('dev', 'dev_usage не считает разработчиков', case when d_has then not d_usage_dev end, d_usage_dev::text);
  perform pg_temp.check('dev', 'разработчик видит обращения без автора, адрес — без параметров',
    case when d_has then
      jsonb_array_length(d_dev_list) >= 2
        and not exists (select 1 from jsonb_array_elements(d_dev_list) e where e ? 'profile_id')
        and exists (select 1 from jsonb_array_elements(d_dev_list) e
                     where e ->> 'id' = d_ticket::text and e ->> 'page' = '/m/student')
    end,
    left(d_dev_list::text, 200));
  perform pg_temp.check('dev', 'ответ разработчика: виден автору и пришёл в ленту',
    case when d_has then d_reply_seen like 'rls-test: исправили%' and d_reply_inbox = 1 end,
    format('%s · %s', d_reply_seen, d_reply_inbox));
  perform pg_temp.check('dev', 'обслуживание: разработчик работает', case when d_has then d_maint_dev = 'ok:1' end, d_maint_dev);
  perform pg_temp.check('dev', 'разработчик включает обслуживание через RPC', case when d_has then d_set_by_dev end,
    coalesce(d_set_by_dev::text, 'null'));

  -- ---------------------------------------------------------------------------
  -- Схема целиком (от postgres)
  -- ---------------------------------------------------------------------------
  select string_agg(relname, ', ') into v from pg_class
   where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity;
  perform pg_temp.check('schema', 'RLS включён на всех таблицах public', v is null, coalesce(v, 'все'));

  select string_agg(proname, ', ') into v from pg_proc
   where pronamespace = 'public'::regnamespace and prosecdef
     and not exists (select 1 from unnest(coalesce(proconfig, '{}')) c where c like 'search_path=%');
  perform pg_temp.check('schema', 'у SECURITY DEFINER функций задан search_path', v is null, coalesce(v, 'у всех'));

  select string_agg(proname, ', ' order by proname) into v from pg_proc
   where pronamespace = 'public'::regnamespace and prosecdef
     and prorettype <> 'trigger'::regtype
     and has_function_privilege('anon', oid, 'execute');
  perform pg_temp.check('schema', 'anon вызывает из SECURITY DEFINER только claim_attendance_token',
    v = 'claim_attendance_token', v);

  select string_agg(tablename || ': ' || policyname, '; ') into v from pg_policies
   where schemaname = 'public' and roles @> '{public}';
  perform pg_temp.check('schema', 'нет политик для роли public (все — authenticated)', v is null, coalesce(v, 'нет'));

  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname <> all (public.platform_tables())
     and not exists (select 1 from pg_policies pp
                      where pp.schemaname = 'public' and pp.tablename = c.relname
                        and pp.policyname = 'developer: no institution data'
                        and pp.permissive = 'RESTRICTIVE');
  perform pg_temp.check('schema', 'данные учреждения закрыты разработчику на всех таблицах', v is null,
    coalesce(v, 'на всех'));

  -- Мультиарендность: у каждой таблицы учреждения — institution_id и
  -- restrictive «institution: own» (новая таблица без них — FAIL)
  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname <> all (public.platform_tables())
     and not exists (select 1 from pg_attribute a
                      where a.attrelid = c.oid and a.attname = 'institution_id'
                        and not a.attisdropped and a.atttypid = 'uuid'::regtype);
  perform pg_temp.check('schema', 'у каждой таблицы учреждения есть institution_id', v is null,
    coalesce(v, 'у всех'));

  select string_agg(c.relname, ', ' order by c.relname) into v from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and c.relname <> all (public.platform_tables())
     and not exists (select 1 from pg_policies pp
                      where pp.schemaname = 'public' and pp.tablename = c.relname
                        and pp.policyname = 'institution: own'
                        and pp.permissive = 'RESTRICTIVE'
                        and pp.qual like '%current_institution()%'
                        and pp.with_check like '%current_institution()%');
  perform pg_temp.check('schema', 'restrictive «institution: own» на каждой таблице учреждения', v is null,
    coalesce(v, 'на всех'));

  perform pg_temp.check('schema', 'Storage: restrictive «institution: own files»',
    exists (select 1 from pg_policies
             where schemaname = 'storage' and tablename = 'objects'
               and policyname = 'institution: own files' and permissive = 'RESTRICTIVE'));

  perform pg_temp.check('schema', 'у authenticated нет прав записи в audit_log',
    not (has_table_privilege('authenticated', 'public.audit_log', 'INSERT')
         or has_table_privilege('authenticated', 'public.audit_log', 'UPDATE')
         or has_table_privilege('authenticated', 'public.audit_log', 'DELETE')
         or has_table_privilege('authenticated', 'public.audit_log', 'TRUNCATE')));
end;
$$;

-- =============================================================================
-- Мультиарендность (миграции 20261025120000…20261025120300): второе
-- учреждение с теми же кодами (группа студента, T-001, ST-24002, дисциплина,
-- аудитория), своими админом, преподавателем и студентом и строкой в каждой
-- таблице учреждения. Чужое не видно и не меняется — по каждой таблице и
-- ключевым функциям. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  dev text;
  adm2 constant text := 'rls-inst2-admin@blk.test';
  tea2 constant text := 'rls-inst2-teacher@blk.test';
  stu2 constant text := 'rls-inst2-student@blk.test';
  dup constant text := 'rls-inst-dup@blk.test';

  v_inst uuid;
  v_sid text;
  v_suid uuid;
  v_sgroup text;
  v_tid text;
  v_tuid uuid;
  v_s_lesson public.lessons;
  v_other_group text;

  i2 uuid := gen_random_uuid();
  u_adm2 uuid := gen_random_uuid();
  u_tea2 uuid := gen_random_uuid();
  u_stu2 uuid := gen_random_uuid();
  u_dup uuid := gen_random_uuid();
  l2 uuid;
  pl2 uuid;
  a2 uuid;
  a3 uuid;
  t1 uuid;
  t2 uuid;
  q2 uuid;
  n2 uuid;
  n_all uuid;
  s1 public.attendance_sessions;
  s2 uuid;
  c1 uuid;
  st2 public.students;

  t text;
  v_rows bigint;
  r_adm text;
  r_adm2 text;
  r_tea text;
  r_stu text;
  r_upd text;
  r_del text;

  e_err text;
  e_tables jsonb := '{}';
  e_same_codes text;
  e_ins_group text;
  e_ins_grade text;
  e_ins_attendance text;
  e_foreign_dept text;
  e_foreign_spec text;
  e_cert_revoke text;
  e_cert_verify text;
  e_foreign_group_spec text;
  d2 uuid;
  sp2 uuid;
  e_stu2_grades text;
  e_tea2_students text;
  e_tea2_teaches text;
  e_start text;
  e_submit text;
  e_attempt text;
  e_review_adm2 text;
  e_review_tea2 text;
  e_review_adm text;
  e_open text;
  e_close text;
  e_mark text;
  e_claim text;
  e_fanout jsonb;
  e_stats text;
  e_deadline jsonb;
  e_assign_notify int;
  e_grade_notify int;
  e_dup_linked int;
  e_dup_inst uuid;
  e_dup_linked2 text;
  e_final int;
  e_recalc text;
  e_slot text;
  e_files jsonb;
  e_storage text;
  e_storage_seen text;
  e_storage_upload text;
  e_dev_list jsonb;
  e_dev_usage jsonb;
  e_dev_grades text;
  e_susp_stu2 text;
  e_susp_stu text;
  e_susp_flag text;
begin
  select s.id, s.profile_id, s.group_id, s.institution_id into v_sid, v_suid, v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id, t.profile_id into v_tid, v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select lower(u.email) into dev
    from public.profiles p join auth.users u on u.id = p.id
   where p.is_developer order by p.created_at, p.id limit 1;
  if v_sid is null or v_tid is null or adm is null then
    perform pg_temp.check('tenants', 'второе учреждение', null, 'нет тестовых аккаунтов — см. setup');
    return;
  end if;
  select * into v_s_lesson from public.lessons
   where institution_id = v_inst and group_id = v_sgroup order by day, slot limit 1;
  select l.group_id into v_other_group from public.lessons l
   where l.institution_id = v_inst and l.teacher_id = v_tid and l.group_id <> v_sgroup limit 1;
  if v_s_lesson.id is null then
    perform pg_temp.check('tenants', 'второе учреждение', null, 'у группы студента нет пар');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;

    -- -------------------------------------------------------------------------
    -- Второе учреждение: те же коды, свои люди, строка в каждой таблице
    -- -------------------------------------------------------------------------
    insert into public.institutions (id, name, city) values (i2, 'rls-test: второе учреждение', 'Астана');
    insert into public.institution_settings (institution_id, name) values (i2, 'rls-test 2');
    -- Свои звонки и доли итога (20/20/60), у учреждения тестовых — свои
    update public.institution_settings
       set slots = jsonb_set(slots, '{0,start}', '"08:00"'),
           weight_rk1 = 20, weight_rk2 = 20, weight_exam = 60
     where institution_id = i2;

    insert into public.groups (institution_id, id, course, program) values (i2, v_sgroup, 1, 'rls-test');
    insert into public.rooms (institution_id, id, name, capacity) values (i2, v_s_lesson.room_id, v_s_lesson.room_id, 30);
    insert into public.subjects (institution_id, id, name, credits) values (i2, v_s_lesson.subject_id, 'rls-test дисциплина', 5);
    insert into public.departments (institution_id, name) values (i2, 'rls-test') returning id into d2;
    insert into public.specialties (institution_id, name, department_id, level) values (i2, 'rls-test', d2, 'bachelor')
    returning id into sp2;
    insert into public.teachers (institution_id, id, full_name, email, department, position)
    values (i2, v_tid, 'Преподаватель Второй', tea2, 'rls-test', 'rls-test');
    insert into public.students (institution_id, id, full_name, email, group_id)
    values (i2, v_sid, 'Студент Второй', stu2, v_sgroup);
    insert into public.students (institution_id, id, full_name, email, group_id)
    values (i2, 'RLS-DUP', 'Дубль Второй', dup, v_sgroup),
           (v_inst, 'RLS-DUP', 'Дубль Первый', dup, v_sgroup);

    -- Аккаунты второго учреждения (как после приглашения: учреждение, роль, запись)
    insert into auth.users (id, email) values (u_adm2, adm2), (u_tea2, tea2), (u_stu2, stu2);
    update public.profiles set institution_id = i2, role = 'admin' where id = u_adm2;
    update public.profiles set institution_id = i2, role = 'teacher' where id = u_tea2;
    update public.profiles set institution_id = i2, role = 'student' where id = u_stu2;
    update public.teachers set profile_id = u_tea2 where institution_id = i2 and id = v_tid;
    update public.students set profile_id = u_stu2 where institution_id = i2 and id = v_sid;

    insert into public.teacher_subjects (institution_id, teacher_id, subject_id)
    values (i2, v_tid, v_s_lesson.subject_id);
    insert into public.curriculum (institution_id, group_id, subject_id, teacher_id, semester, credits, hours)
    values (i2, v_sgroup, v_s_lesson.subject_id, v_tid, 1, 5, 150);
    insert into public.lessons (institution_id, day, slot, group_id, subject_id, teacher_id, room_id, type)
    values (i2, v_s_lesson.day, v_s_lesson.slot, v_sgroup, v_s_lesson.subject_id, v_tid,
            v_s_lesson.room_id, 'lecture')
    returning id into l2;
    insert into public.grades (institution_id, student_id, subject_id, semester, rk1, rk2, exam)
    values (i2, v_sid, v_s_lesson.subject_id, 1, 100, 100, 0);
    insert into public.attendance (institution_id, lesson_id, date, student_id, present, status)
    values (i2, l2, pg_temp.last_date(v_s_lesson.day), v_sid, true, 'present');
    insert into public.assignments (institution_id, subject_id, group_id, teacher_id, title, deadline)
    values (i2, v_s_lesson.subject_id, v_sgroup, v_tid, 'rls-test задание 2', now() + interval '2 hours')
    returning id into a2;
    insert into public.materials (institution_id, teacher_id, subject_id, group_id, category, name, storage_path, size_bytes)
    values (i2, v_tid, v_s_lesson.subject_id, v_sgroup, 'lecture', 'x.pdf', i2 || '/' || v_tid || '/x.pdf', 1);
    insert into public.submissions (institution_id, assignment_id, student_id, file_name, storage_path, size_bytes)
    values (i2, a2, v_sid, 'x.pdf', a2 || '/' || v_sid || '/x.pdf', 1);
    -- Модуль второго — его создало задание (default_module), в нём видео
    insert into public.module_videos (institution_id, module_id, teacher_id, title, youtube_id)
    select i2, module_id, v_tid, 'rls-test видео 2', 'dQw4w9WgXcQ' from public.assignments where id = a2;
    insert into public.tests (institution_id, title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
    values (i2, 'rls-test тест 2', v_s_lesson.subject_id, v_sgroup, v_tid, 10, 'active', now())
    returning id into t2;
    insert into public.test_questions (institution_id, test_id, position, text, options)
    values (i2, t2, 1, '1 + 1?', '["1", "2"]') returning id into q2;
    insert into public.test_question_keys (institution_id, question_id, correct_options) values (i2, q2, '{1}');
    insert into public.test_attempts (institution_id, test_id, student_id) values (i2, t2, v_sid);
    insert into public.test_results (institution_id, test_id, student_id, correct_count, total, score)
    values (i2, t2, v_sid, 1, 1, 100);
    insert into public.notifications (institution_id, title, message, audience, group_id)
    values (i2, 'rls-test группе 2', 'текст', 'group', v_sgroup) returning id into n2;
    insert into public.notification_reads (institution_id, notification_id, profile_id) values (i2, n2, u_stu2);
    insert into public.dean_requests (institution_id, student_id, type, purpose, language, format)
    values (i2, v_sid, 'transcript', 'rls-test', 'ru', 'electronic');
    insert into public.attendance_sessions (institution_id, lesson_id, teacher_id, date, started_at, closed_at, secret)
    values (i2, l2, v_tid, pg_temp.last_date(v_s_lesson.day), now(), now(), 'rls-test')
    returning id into s2;
    insert into public.attendance_claims (institution_id, session_id) values (i2, s2);
    insert into public.attendance_code_attempts (institution_id, student_id) values (i2, v_sid);
    insert into public.student_private (institution_id, student_id, iin) values (i2, v_sid, '990101300009');
    insert into public.teacher_private (institution_id, teacher_id, phone) values (i2, v_tid, '+7 700 000 00 02');
    insert into public.student_funding (institution_id, student_id, funding) values (i2, v_sid, 'paid');
    insert into public.student_contacts (institution_id, student_id, phone) values (i2, v_sid, '+7 700 000 00 03');
    insert into public.login_events (institution_id, profile_id, device) values (i2, u_stu2, 'rls-test');
    insert into public.certificate_templates (institution_id, body) values (i2, 'rls-test справка {ФИО}');
    insert into public.certificates (institution_id, student_id) values (i2, v_sid);
    -- Оплата: план, платёж графика и чек (как от сервера) студента второго
    insert into public.tuition_plans (institution_id, student_id, academic_year, total)
    values (i2, v_sid, 2026, 100000) returning id into pl2;
    insert into public.payment_schedule (institution_id, plan_id, due_date, amount)
    values (i2, pl2, date '2026-09-01', 100000);
    insert into storage.objects (bucket_id, name) values ('payment-receipts', i2 || '/' || u_stu2 || '/r.pdf');
    insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
    values (i2, v_sid, pl2, 100000, date '2026-09-01', i2 || '/' || u_stu2 || '/r.pdf', 'r.pdf', 1000, 'application/pdf');
    -- Память Blink студента второго (как от сервера)
    insert into public.blink_memory (institution_id, profile_id, fact, category)
    values (i2, u_stu2, 'rls-test: готовлюсь к сессии', 'goal');
    -- Фон кабинета студента второго (как от set_my_background)
    insert into public.ui_prefs (institution_id, profile_id, background_blur) values (i2, u_stu2, 12);
    -- Экзамен группы второго и его тренировка (как от submit_exam_practice)
    if to_regclass('public.exams') is not null then
      execute format($e$
        with e as (
          insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
          values (%L, %L, 'rls-test экзамен 2', date '2026-12-14', '09:00', '11:00') returning id)
        insert into public.exam_practice_attempts (institution_id, exam_id, student_id, mode, correct, total, score)
        select %L, e.id, %L, 'training', 1, 1, 100 from e$e$, i2, v_sgroup, i2, v_sid);
    end if;
    -- Банк вопросов к этому экзамену (миграция 20261130120000_exam_bank)
    if to_regclass('public.exam_banks') is not null then
      execute format($e$
        with b as (
          insert into public.exam_banks (institution_id, exam_id)
          select %L, e.id from public.exams e where e.institution_id = %L limit 1 returning id)
        insert into public.exam_bank_questions (institution_id, bank_id, position, text, options, correct)
        select %L, b.id, 1, 'rls-test 2 + 2?', '["3", "4"]', 1 from b$e$, i2, i2, i2);
    end if;

    -- Тест и QR-сессия учреждения тестовых аккаунтов (для проверок функций)
    insert into public.tests (institution_id, title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
    values (v_inst, 'rls-test тест 1', v_s_lesson.subject_id, v_sgroup, v_s_lesson.teacher_id, 10, 'active', now())
    returning id into t1;
    insert into public.test_questions (institution_id, test_id, position, text, options)
    values (v_inst, t1, 1, '2 + 2?', '["3", "4"]');
    insert into public.attendance_sessions (institution_id, lesson_id, teacher_id, date, started_at, closed_at, secret)
    values (v_inst, v_s_lesson.id, v_s_lesson.teacher_id, pg_temp.last_date(v_s_lesson.day), now(), now(), 'rls-test')
    returning * into s1;
    insert into public.attendance_claims (institution_id, session_id) values (v_inst, s1.id) returning id into c1;

    -- -------------------------------------------------------------------------
    -- Каждая таблица учреждения: чужое не видно и не меняется
    -- -------------------------------------------------------------------------
    for t in
      select c.relname from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
         and c.relname <> all (public.platform_tables())
       order by c.relname
    loop
      execute format('select count(*) from public.%I where institution_id = %L', t, i2) into v_rows;
      r_adm := pg_temp.val(adm, format('select count(*) from public.%I where institution_id = %L', t, i2));
      r_tea := pg_temp.val(tea, format('select count(*) from public.%I where institution_id = %L', t, i2));
      r_stu := pg_temp.val(stu, format('select count(*) from public.%I where institution_id = %L', t, i2));
      r_adm2 := pg_temp.val(adm2, format(
        'select count(*) from public.%I where institution_id is distinct from %L', t, i2));
      r_upd := pg_temp.run(adm, format(
        'update public.%I set institution_id = institution_id where institution_id = %L', t, i2));
      r_del := pg_temp.run(adm, format('delete from public.%I where institution_id = %L', t, i2));
      e_tables := e_tables || jsonb_build_object(t, jsonb_build_array(
        v_rows, r_adm, r_tea, r_stu, r_adm2, r_upd, r_del));
    end loop;

    -- Записать в чужое учреждение нельзя
    e_ins_group := pg_temp.run(adm, format(
      'insert into public.groups (institution_id, id, course, program) values (%L, ''XX-0001'', 1, ''x'')', i2));
    e_ins_grade := pg_temp.run(tea, format(
      'insert into public.grades (institution_id, student_id, subject_id, semester, rk1)
       values (%L, %L, %L, 2, 50)', i2, v_sid, v_s_lesson.subject_id));
    e_ins_attendance := pg_temp.run(tea2, format(
      'insert into public.attendance (institution_id, lesson_id, date, student_id, status)
       values (%L, %L, %L, %L, ''present'')', v_inst, v_s_lesson.id, pg_temp.last_date(v_s_lesson.day), v_sid));

    -- Кафедра второго учреждения (есть только там) — своему преподавателю не назначить
    e_foreign_dept := pg_temp.run(adm, format(
      'update public.teachers set department = ''rls-test'' where institution_id = %L and id = %L', v_inst, v_tid));
    e_foreign_group_spec := pg_temp.run(adm, format(
      'update public.groups set specialty_id = %L where institution_id = %L and id = %L', sp2, v_inst, v_sgroup));
    -- Справка второго учреждения: админ первого не аннулирует, проверка по
    -- коду называет учреждение справки
    e_cert_revoke := pg_temp.run(adm, format(
      'update public.certificates set status = ''revoked'', revoke_reason = ''rls-test'' where institution_id = %L', i2));
    select public.verify_certificate(code, 'rls-test-tenants') ->> 'institution' into e_cert_verify
      from public.certificates where institution_id = i2 limit 1;
    e_foreign_spec := pg_temp.run(adm, format(
      'insert into public.specialties (name, department_id, level) values (''rls-test чужая кафедра'', %L, ''college'')', d2));

    -- Одинаковые коды — разные записи
    select format('%s/%s/%s',
             (select count(*) from public.groups where id = v_sgroup and institution_id in (v_inst, i2)),
             (select count(*) from public.students where id = v_sid and institution_id in (v_inst, i2)),
             (select count(*) from public.teachers where id = v_tid and institution_id in (v_inst, i2)))
      into e_same_codes;
    e_stu2_grades := pg_temp.val(stu2, 'select count(*) || '':'' || coalesce(max(final)::text, ''-'') from public.grades');
    e_tea2_students := pg_temp.val(tea2, format(
      'select count(*) filter (where institution_id is distinct from %L) || ''/'' || count(*) from public.students', i2));
    e_tea2_teaches := case when v_other_group is null then null
                           else pg_temp.val(tea2, format('select public.teaches_group(%L)', v_other_group)) end;

    -- Тесты: чужой тест — «не найден», ключи и разбор — не отдаются
    e_start := pg_temp.run(stu2, format('select public.start_test(%L)', t1));
    e_submit := pg_temp.run(stu2, format('select public.submit_test(%L, ''{}''::jsonb)', t1));
    e_attempt := pg_temp.val(stu2, format('select public.test_attempt(%L)', t1));
    e_review_adm2 := pg_temp.val(adm2, format('select count(*) from public.test_review(%L)', t1));
    e_review_tea2 := pg_temp.val(tea2, format('select count(*) from public.test_review(%L)', t1));
    e_review_adm := pg_temp.val(adm, format('select count(*) from public.test_review(%L)', t2));

    -- QR: чужая пара, чужая сессия, чужой студент, чужой пропуск
    e_open := pg_temp.run(tea2, format('select public.open_attendance_session(%L)', v_s_lesson.id));
    e_close := pg_temp.run(tea, format('select public.close_attendance_session(%L)', s2));
    select * into st2 from public.students where institution_id = i2 and id = v_sid;
    begin
      perform public.attendance_mark_student(st2, s1, now());
      e_mark := 'отмечен';
    exception when others then
      e_mark := sqlerrm;
    end;
    e_claim := pg_temp.run(stu2, format('select public.mark_attendance_qr(''x'', %L)', c1));

    -- Объявление «всем» админа второго — только его учреждению
    perform pg_temp.login(adm2);
    insert into public.notifications (title, message, audience, author_id)
    values ('rls-test всем 2', 'текст', 'everyone', auth.uid())
    returning id into n_all;
    reset role;
    perform pg_temp.clear_claims();
    select jsonb_build_object(
             'stu2', count(*) filter (where i.profile_id = u_stu2),
             'tea2', count(*) filter (where i.profile_id = u_tea2),
             'foreign', count(*) filter (where p.institution_id is distinct from i2))
      into e_fanout
      from public.inbox i
      join public.notifications n on n.id = i.notification_id
      join public.profiles p on p.id = i.profile_id
     where n.title = 'rls-test всем 2';
    e_stats := pg_temp.val(adm, format(
      'select count(*) from public.announcement_stats() where notification_id = %L', n_all));

    -- Задание и оценка второго — уведомления только его студенту (тот же код и группа)
    select count(*) into e_assign_notify from public.inbox
     where profile_id = v_suid and key = 'assignment:' || a2;
    select count(*) into e_grade_notify from public.inbox
     where profile_id = v_suid and created_at = now()
       and key like format('grade:%s:%%:rk1', v_s_lesson.subject_id);
    insert into public.assignments (institution_id, subject_id, group_id, teacher_id, title, deadline)
    values (i2, v_s_lesson.subject_id, v_sgroup, v_tid, 'rls-test задание 3', now() + interval '3 hours')
    returning id into a3;
    perform public.notify_deadlines();
    select jsonb_build_object(
             'own', count(*) filter (where profile_id = u_stu2),
             'foreign', count(*) filter (where profile_id = v_suid))
      into e_deadline
      from public.inbox where key = 'deadline:' || a3;

    -- Привязка по email: один email в двух учреждениях — без учреждения не привязывается
    insert into auth.users (id, email, email_confirmed_at) values (u_dup, dup, now());
    select count(*) into e_dup_linked from public.students where profile_id = u_dup;
    select institution_id into e_dup_inst from public.profiles where id = u_dup;
    update public.profiles set institution_id = i2 where id = u_dup;
    perform public.link_person(u_dup, dup);
    select string_agg(institution_id::text, ',') into e_dup_linked2 from public.students where profile_id = u_dup;

    -- Итог и время пар — по настройкам своего учреждения
    select final into e_final from public.grades where institution_id = i2 and student_id = v_sid;
    update public.institution_settings set weight_rk1 = 50, weight_rk2 = 50, weight_exam = 0
     where institution_id = i2;
    select new_data ->> 'recalculated' into e_recalc from public.audit_log
     where institution_id = i2 and table_name = 'institution_settings'
     order by id desc limit 1;
    e_slot := public.slot_start(i2, 0::smallint)::text;

    -- Storage: учреждение файла по пути
    e_files := jsonb_build_object(
      'material', public.file_institution('materials', i2 || '/' || v_tid || '/x.pdf') = i2,
      'legacy', public.file_institution('materials', v_tid || '/old.pdf')
                  is not distinct from (select id from public.institutions where legacy_paths
                                         order by created_at limit 1),
      'submission', public.file_institution('submissions', a2 || '/' || v_sid || '/x.pdf') = i2,
      'avatar', public.file_institution('avatars', u_stu2 || '/x.jpg') = i2,
      'branding', public.file_institution('branding', i2 || '/logo/x.png') = i2);
    begin
      insert into storage.objects (bucket_id, name)
      values ('materials', i2 || '/' || v_tid || '/rls-test.pdf'),
             ('materials', v_inst || '/' || v_tid || '/rls-test.pdf');
      e_storage := pg_temp.val(tea, format(
        'select count(*) from storage.objects where bucket_id = ''materials'' and name like %L', i2 || '/%'));
      e_storage_seen := pg_temp.val(tea2, format(
        'select count(*) from storage.objects where bucket_id = ''materials''
          and name in (%L, %L)', i2 || '/' || v_tid || '/rls-test.pdf', v_inst || '/' || v_tid || '/rls-test.pdf'));
    exception when others then
      e_storage := 'skip: ' || sqlerrm;
    end;
    e_storage_upload := pg_temp.run(tea2, format(
      'insert into storage.objects (bucket_id, name) values (''materials'', %L)',
      v_inst || '/' || v_tid || '/rls-test-2.pdf'));

    -- Панель разработчика: все учреждения, только числа; данные — закрыты
    if dev is not null then
      e_dev_list := (pg_temp.val(dev, 'select public.dev_institutions()::text'))::jsonb;
      e_dev_usage := (pg_temp.val(dev, format('select (public.dev_usage(%L) -> ''roles'')::text', i2)))::jsonb;
      e_dev_grades := pg_temp.val(dev, format('select count(*) from public.grades where institution_id = %L', i2));
    end if;

    -- Приостановка: вход пользователей второго закрыт, первого — нет
    update public.institutions set status = 'suspended' where id = i2;
    e_susp_stu2 := pg_temp.run(stu2, 'select public.check_request()');
    e_susp_stu := pg_temp.run(stu, 'select public.check_request()');
    e_susp_flag := pg_temp.val(stu2, 'select public.app_status() ->> ''suspended''');

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;

  perform pg_temp.check('tenants', 'сценарии выполнились без ошибок', e_err is null, e_err);

  -- Каждая таблица: [строк второго, админ, преподаватель, студент, админ второго → первое, update, delete]
  for t in select key from jsonb_object_keys(e_tables) key order by 1 loop
    perform pg_temp.check('tenants', t || ': чужое учреждение не видно и не меняется',
      (e_tables -> t ->> 0)::bigint > 0
        and ((e_tables -> t ->> 1) = '0' or (e_tables -> t ->> 1) like 'error:%')
        and ((e_tables -> t ->> 2) = '0' or (e_tables -> t ->> 2) like 'error:%')
        and ((e_tables -> t ->> 3) = '0' or (e_tables -> t ->> 3) like 'error:%')
        and ((e_tables -> t ->> 4) = '0' or (e_tables -> t ->> 4) like 'error:%')
        and pg_temp.denied(e_tables -> t ->> 5)
        and pg_temp.denied(e_tables -> t ->> 6),
      case when (e_tables -> t ->> 0)::bigint = 0
        then 'нет строк второго учреждения — добавьте их в раздел tenants'
        else (e_tables -> t)::text end);
  end loop;
  perform pg_temp.check('tenants', 'проверены все таблицы учреждения',
    (select count(*) from jsonb_object_keys(e_tables)) =
      (select count(*) from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
          and c.relname <> all (public.platform_tables())),
    (select count(*) from jsonb_object_keys(e_tables))::text);

  perform pg_temp.check('tenants', 'админ не пишет в чужое учреждение', e_ins_group like 'error:%row-level security%', e_ins_group);
  perform pg_temp.check('tenants', 'преподаватель не ставит оценку в чужом учреждении', e_ins_grade like 'error:%', e_ins_grade);
  perform pg_temp.check('tenants', 'преподаватель с тем же кодом T-001 не отмечает чужую пару', e_ins_attendance like 'error:%', e_ins_attendance);
  perform pg_temp.check('tenants', 'кафедру другого учреждения преподавателю не назначить', e_foreign_dept like 'error:%', e_foreign_dept);
  perform pg_temp.check('tenants', 'кафедру другого учреждения специальности не назначить', e_foreign_spec like 'error:%', e_foreign_spec);
  perform pg_temp.check('tenants', 'справку другого учреждения админ не аннулирует', pg_temp.denied(e_cert_revoke), e_cert_revoke);
  perform pg_temp.check('tenants', 'проверка справки по коду — учреждение справки', e_cert_verify = 'rls-test 2', e_cert_verify);
  perform pg_temp.check('tenants', 'специальность другого учреждения группе не назначить', e_foreign_group_spec like 'error:%', e_foreign_group_spec);
  perform pg_temp.check('tenants', 'одинаковые коды группы, студента и преподавателя — разные записи', e_same_codes = '2/2/2', e_same_codes);
  perform pg_temp.check('tenants', 'студент с тем же кодом видит только свою оценку (итог — по долям своего учреждения)',
    e_stu2_grades = '1:40', e_stu2_grades);
  perform pg_temp.check('tenants', 'преподаватель второго видит только студентов своей группы своего учреждения',
    e_tea2_students = '0/2', e_tea2_students);
  perform pg_temp.check('tenants', 'teaches_group — только в своём учреждении',
    case when e_tea2_teaches is null then null else e_tea2_teaches = 'false' end,
    coalesce(e_tea2_teaches, 'у T-001 одна группа'));
  perform pg_temp.check('tenants', 'start_test чужого теста — «не найден»', e_start like '%Тест не найден%', e_start);
  perform pg_temp.check('tenants', 'submit_test чужого теста — «не найден»', e_submit like '%Тест не найден%', e_submit);
  perform pg_temp.check('tenants', 'test_attempt чужого теста — пусто', e_attempt = 'null', e_attempt);
  perform pg_temp.check('tenants', 'test_review: админ и преподаватель (T-001) другого учреждения не видят вопросы и ключи',
    e_review_adm2 = '0' and e_review_tea2 = '0' and e_review_adm = '0',
    format('%s / %s / %s', e_review_adm2, e_review_tea2, e_review_adm));
  perform pg_temp.check('tenants', 'QR: преподаватель с тем же кодом не открывает чужую пару', e_open like '%Пара не найдена%', e_open);
  perform pg_temp.check('tenants', 'QR: чужую сессию не закрыть', e_close like '%не найдена%', e_close);
  perform pg_temp.check('tenants', 'QR: студент той же группы другого учреждения не отмечается', e_mark like '%не ваша группа%', e_mark);
  perform pg_temp.check('tenants', 'QR: пропуск чужого учреждения не принимается', e_claim like '%QR устарел%', e_claim);
  perform pg_temp.check('tenants', 'объявление «всем» — только своему учреждению',
    (e_fanout ->> 'stu2')::int = 1 and (e_fanout ->> 'tea2')::int = 1 and (e_fanout ->> 'foreign')::int = 0,
    e_fanout::text);
  perform pg_temp.check('tenants', 'announcement_stats — без чужих объявлений', e_stats = '0', e_stats);
  perform pg_temp.check('tenants', 'новое задание и оценка — только студенту своего учреждения',
    e_assign_notify = 0 and e_grade_notify = 0, format('%s / %s', e_assign_notify, e_grade_notify));
  perform pg_temp.check('tenants', 'напоминание о дедлайне — только своему учреждению',
    (e_deadline ->> 'own')::int = 1 and (e_deadline ->> 'foreign')::int = 0, e_deadline::text);
  perform pg_temp.check('tenants', 'link_person: email в двух учреждениях — без учреждения не привязывается, с учреждением — только к своей записи',
    e_dup_linked = 0 and e_dup_inst is null and e_dup_linked2 = i2::text,
    format('%s · %s · %s', e_dup_linked, e_dup_inst, e_dup_linked2));
  perform pg_temp.check('tenants', 'итог по долям учреждения; новые доли пересчитывают только его итоги',
    e_final = 40 and e_recalc = '1', format('итог %s · пересчитано %s', e_final, e_recalc));
  perform pg_temp.check('tenants', 'время пар — из настроек своего учреждения', e_slot = '08:00:00', e_slot);
  perform pg_temp.check('tenants', 'Storage: учреждение файла по пути (материал, прежний путь, сдача, фото, логотип)',
    e_files = '{"material": true, "legacy": true, "submission": true, "avatar": true, "branding": true}'::jsonb,
    e_files::text);
  perform pg_temp.check('tenants', 'Storage: файлы другого учреждения не видны (тот же код преподавателя)',
    case when e_storage like 'skip:%' then null else e_storage = '0' and e_storage_seen = '1' end,
    format('%s · %s', e_storage, e_storage_seen));
  perform pg_temp.check('tenants', 'Storage: в папку другого учреждения не загрузить', pg_temp.denied(e_storage_upload), e_storage_upload);
  perform pg_temp.check('tenants', 'разработчик видит все учреждения (только числа)',
    case when dev is null then null else exists (
      select 1 from jsonb_array_elements(e_dev_list) x
       where x ->> 'id' = i2::text and (x ->> 'students')::int = 2
         and (x ->> 'teachers')::int = 1 and (x ->> 'admins')::int = 1
         and not (x ? 'email')) end,
    coalesce(left(e_dev_list::text, 200), 'нет разработчика'));
  perform pg_temp.check('tenants', 'dev_usage(p_institution) — только выбранное учреждение',
    case when dev is null then null
         else e_dev_usage = '{"admin": 1, "student": 2, "teacher": 1}'::jsonb end,
    coalesce(e_dev_usage::text, 'нет разработчика'));
  perform pg_temp.check('tenants', 'разработчик не читает данные второго учреждения',
    case when dev is null then null else e_dev_grades = '0' end, coalesce(e_dev_grades, 'нет разработчика'));
  perform pg_temp.check('tenants', 'приостановка: пользователи учреждения блокируются (PT403), другие — нет',
    e_susp_stu2 like 'error:%Доступ приостановлен%' and e_susp_stu = 'ok:1' and e_susp_flag = 'true',
    format('%s · %s · %s', e_susp_stu2, e_susp_stu, e_susp_flag));
end;
$$;

-- =============================================================================
-- Кафедры (миграция 20261107120000_departments): справочник читает и меняет
-- только админ; переименование каскадом меняет преподавателей и пишет в журнал
-- одну строку — у кафедры; кафедру с преподавателями не удалить,
-- несуществующую не назначить, «без кафедры» — можно.
-- Специальности (20261107120100_specialties): читают все вошедшие, меняет
-- админ; код и название на уровне не повторяются, срок — 6…72 мес.; кафедру
-- со специальностями не удалить. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  v_name constant text := 'rls-test кафедра';
  v_renamed constant text := 'rls-test кафедра (новая)';
  adm text;
  v_inst uuid;
  v_tid text;
  v_dep uuid;
  v_audit bigint;
  r_stu text;
  r_tea text;
  r_adm text;
  r_tea_write text;
  r_moved text;
  r_audit text;
  r_delete text;
  r_missing text;
  r_none text;
  v_spec uuid;
  s_stu text;
  s_tea_write text;
  s_adm_write text;
  s_dup_code text;
  s_dup_name text;
  s_other_level text;
  s_bad_duration text;
  s_dep_delete text;
  v_sgroup text;
  s_group_set text;
  s_stu_group text;
  s_spec_delete text;
begin
  select t.id, t.institution_id into v_tid, v_inst
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_tid is null or adm is null then
    perform pg_temp.check('departments', 'кафедры', null, 'нет тестовых аккаунтов — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    insert into public.departments (institution_id, name) values (v_inst, v_name) returning id into v_dep;
    update public.teachers set department = v_name where institution_id = v_inst and id = v_tid;

    r_stu := pg_temp.val(stu, 'select count(*) from public.departments');
    r_tea := pg_temp.val(tea, 'select count(*) from public.departments');
    r_adm := pg_temp.val(adm, format('select count(*) from public.departments where id = %L', v_dep));
    r_tea_write := pg_temp.run(tea, 'insert into public.departments (name) values (''rls-test чужая'')');

    -- Переименование админом: каскад и одна строка журнала
    select coalesce(max(id), 0) into v_audit from public.audit_log;
    perform pg_temp.login(adm);
    update public.departments set name = v_renamed where id = v_dep;
    reset role;
    perform pg_temp.clear_claims();
    select department into r_moved from public.teachers where institution_id = v_inst and id = v_tid;
    select format('%s/%s',
             count(*) filter (where table_name = 'departments'),
             count(*) filter (where table_name = 'teachers'))
      into r_audit
      from public.audit_log where id > v_audit;

    r_delete := pg_temp.run(adm, format('delete from public.departments where id = %L', v_dep));
    r_missing := pg_temp.run(adm, format(
      'update public.teachers set department = %L where id = %L', 'rls-test нет такой', v_tid));
    r_none := pg_temp.run(adm, format('update public.teachers set department = null where id = %L', v_tid));

    -- Специальности
    insert into public.specialties (institution_id, code, name, department_id, level, duration_months)
    values (v_inst, 'RLS-01', 'rls-test специальность', v_dep, 'bachelor', 48)
    returning id into v_spec;
    s_stu := pg_temp.val(stu, format('select count(*) from public.specialties where id = %L', v_spec));
    s_tea_write := pg_temp.run(tea,
      'insert into public.specialties (name, level, duration_months) values (''rls-test чужая'', ''college'', 46)');
    s_adm_write := pg_temp.run(adm,
      'insert into public.specialties (name, level, duration_months) values (''rls-test колледж'', ''college'', 46)');
    s_dup_code := pg_temp.run(adm,
      'insert into public.specialties (code, name, level) values (''rls-01'', ''rls-test другая'', ''bachelor'')');
    s_dup_name := pg_temp.run(adm,
      'insert into public.specialties (name, level) values (''RLS-TEST специальность'', ''bachelor'')');
    s_other_level := pg_temp.run(adm,
      'insert into public.specialties (name, level) values (''rls-test специальность'', ''college'')');
    s_bad_duration := pg_temp.run(adm,
      'insert into public.specialties (name, level, duration_months) values (''rls-test срок'', ''college'', 100)');
    -- Преподаватель ушёл с кафедры (r_none), но к ней привязана специальность
    update public.teachers set department = null where institution_id = v_inst and id = v_tid;
    s_dep_delete := pg_temp.run(adm, format('delete from public.departments where id = %L', v_dep));

    -- Группа студента → специальность (20261107120200_group_specialty)
    select s.group_id into v_sgroup
      from public.students s join auth.users u on u.id = s.profile_id
     where lower(u.email) = stu;
    s_group_set := pg_temp.run(adm, format(
      'update public.groups set specialty_id = %L where id = %L', v_spec, v_sgroup));
    update public.groups set specialty_id = v_spec where institution_id = v_inst and id = v_sgroup;
    s_stu_group := pg_temp.val(stu, format(
      'select s.name from public.groups g join public.specialties s
          on s.institution_id = g.institution_id and s.id = g.specialty_id
        where g.id = %L', v_sgroup));
    s_spec_delete := pg_temp.run(adm, format('delete from public.specialties where id = %L', v_spec));
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then raise; end if;
  end;

  perform pg_temp.check('departments', 'студент и преподаватель не видят справочник кафедр',
    r_stu = '0' and r_tea = '0', r_stu || ' / ' || r_tea);
  perform pg_temp.check('departments', 'админ видит кафедру своего учреждения', r_adm = '1', r_adm);
  perform pg_temp.check('departments', 'преподаватель не добавляет кафедру', pg_temp.denied(r_tea_write), r_tea_write);
  perform pg_temp.check('departments', 'переименование кафедры меняет преподавателей (каскад)',
    r_moved = v_renamed, r_moved);
  perform pg_temp.check('departments', 'журнал: переименование — одна строка у кафедры, у преподавателей — ни одной',
    r_audit = '1/0', r_audit);
  perform pg_temp.check('departments', 'кафедру с преподавателями не удалить', r_delete like 'error:%', r_delete);
  perform pg_temp.check('departments', 'несуществующую кафедру не назначить', r_missing like 'error:%', r_missing);
  perform pg_temp.check('departments', 'без кафедры — можно', r_none = 'ok:1', r_none);

  perform pg_temp.check('specialties', 'студент видит специальности своего учреждения', s_stu = '1', s_stu);
  perform pg_temp.check('specialties', 'преподаватель не добавляет специальность', pg_temp.denied(s_tea_write), s_tea_write);
  perform pg_temp.check('specialties', 'админ добавляет специальность', s_adm_write = 'ok:1', s_adm_write);
  perform pg_temp.check('specialties', 'код не повторяется (без учёта регистра)', s_dup_code like 'error:%', s_dup_code);
  perform pg_temp.check('specialties', 'название не повторяется на том же уровне, на другом — можно',
    s_dup_name like 'error:%' and s_other_level = 'ok:1', s_dup_name || ' · ' || s_other_level);
  perform pg_temp.check('specialties', 'срок обучения — от 6 до 72 месяцев', s_bad_duration like 'error:%', s_bad_duration);
  perform pg_temp.check('specialties', 'кафедру со специальностями не удалить', s_dep_delete like 'error:%', s_dep_delete);
  perform pg_temp.check('specialties', 'админ привязывает группу к специальности', s_group_set = 'ok:1', s_group_set);
  perform pg_temp.check('specialties', 'студент видит специальность своей группы (шапка кабинета)',
    s_stu_group = 'rls-test специальность', s_stu_group);
  perform pg_temp.check('specialties', 'специальность с группами не удалить', s_spec_delete like 'error:%', s_spec_delete);
end;
$$;

-- =============================================================================
-- Модули курса (миграция 20261108120000_modules): студент не видит скрытый
-- модуль и модули чужой группы (ни задания, ни файлы, ни видео) и не сдаёт в
-- них; преподаватель не создаёт модуль в чужой группе или дисциплине; сдача
-- текстом; проверка не меняет текст; уведомления при скрытии; копия в другую
-- группу; порядок ↑↓ без журнала; старый клиент; квота. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  v_inst uuid;
  v_tid text;
  v_sid text;
  v_suid uuid;
  v_sgroup text;
  v_subject text;
  v_other text;          -- другая группа преподавателя с той же дисциплиной
  v_foreign_group text;  -- группа, где он не ведёт ничего
  v_foreign_subject text;  -- дисциплина, которую он не ведёт у группы студента
  v_other_teacher text;
  mh uuid;  -- скрытый модуль группы студента
  mv uuid;  -- открытый
  mo uuid;  -- модуль другой группы
  ah uuid;
  av uuid;
  ao uuid;
  v_sub uuid;
  v_copy uuid;
  v_audit bigint;
  v_order_before uuid[];
  v_order_after uuid[];
  r_create text;
  r_foreign_group text;
  r_foreign_subject text;
  r_other_teacher text;
  r_stu_create text;
  r_regroup text;
  s_hidden text;
  s_hidden_items text;
  s_visible text;
  s_other text;
  s_fn text;
  s_submit_hidden text;
  s_submit_text text;
  s_submit_empty text;
  t_answer text;
  t_hidden text;
  n_hidden int;
  n_open int;
  n_rehidden int;
  c_foreign text;
  c_copy text;
  m_moved text;
  m_audit int;
  o_module text;
  q_full text;
  q_shared text;
  v_bad text;
  v_ok text;
  v_foreign_video text;
begin
  select t.id, t.institution_id into v_tid, v_inst
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select s.id, s.profile_id, s.group_id into v_sid, v_suid, v_sgroup
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu and s.institution_id = v_inst;
  select l.subject_id into v_subject from public.lessons l
   where l.institution_id = v_inst and l.teacher_id = v_tid and l.group_id = v_sgroup
   order by l.subject_id limit 1;
  if v_tid is null or v_sid is null or v_subject is null then
    perform pg_temp.check('modules', 'модули', null, 'нет тестовых аккаунтов или пар преподавателя у группы студента');
    return;
  end if;
  select l.group_id into v_other from public.lessons l
   where l.institution_id = v_inst and l.teacher_id = v_tid and l.subject_id = v_subject
     and l.group_id <> v_sgroup
   order by l.group_id limit 1;
  select g.id into v_foreign_group from public.groups g
   where g.institution_id = v_inst
     and not exists (select 1 from public.lessons l where l.institution_id = v_inst
                       and l.teacher_id = v_tid and l.group_id = g.id)
     and not exists (select 1 from public.curriculum c where c.institution_id = v_inst
                       and c.teacher_id = v_tid and c.group_id = g.id)
   order by g.id limit 1;
  select s.id into v_foreign_subject from public.subjects s
   where s.institution_id = v_inst
     and not exists (select 1 from public.lessons l where l.institution_id = v_inst
                       and l.teacher_id = v_tid and l.group_id = v_sgroup and l.subject_id = s.id)
     and not exists (select 1 from public.curriculum c where c.institution_id = v_inst
                       and c.teacher_id = v_tid and c.group_id = v_sgroup and c.subject_id = s.id)
   order by s.id limit 1;
  select id into v_other_teacher from public.teachers
   where institution_id = v_inst and id <> v_tid order by id limit 1;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;

    -- Создание модуля преподавателем: своя группа × дисциплина — да, чужие — нет
    r_create := pg_temp.run(tea, format(
      'insert into public.modules (teacher_id, group_id, subject_id, title) values (%L, %L, %L, ''rls-test модуль'')',
      v_tid, v_sgroup, v_subject));
    r_foreign_group := case when v_foreign_group is null then null else pg_temp.run(tea, format(
      'insert into public.modules (teacher_id, group_id, subject_id, title) values (%L, %L, %L, ''rls-test чужая группа'')',
      v_tid, v_foreign_group, v_subject)) end;
    r_foreign_subject := case when v_foreign_subject is null then null else pg_temp.run(tea, format(
      'insert into public.modules (teacher_id, group_id, subject_id, title) values (%L, %L, %L, ''rls-test чужая дисциплина'')',
      v_tid, v_sgroup, v_foreign_subject)) end;
    r_other_teacher := pg_temp.run(tea, format(
      'insert into public.modules (teacher_id, group_id, subject_id, title) values (%L, %L, %L, ''rls-test за другого'')',
      v_other_teacher, v_sgroup, v_subject));
    r_stu_create := pg_temp.run(stu, format(
      'insert into public.modules (teacher_id, group_id, subject_id, title) values (%L, %L, %L, ''rls-test студент'')',
      v_tid, v_sgroup, v_subject));

    -- Модули: скрытый и открытый у группы студента, ещё один — у другой группы
    insert into public.modules (institution_id, teacher_id, group_id, subject_id, title, hidden)
    values (v_inst, v_tid, v_sgroup, v_subject, 'rls-test скрытый', true) returning id into mh;
    insert into public.modules (institution_id, teacher_id, group_id, subject_id, title)
    values (v_inst, v_tid, v_sgroup, v_subject, 'rls-test открытый') returning id into mv;
    insert into public.assignments (institution_id, module_id, teacher_id, group_id, subject_id, title, deadline)
    values (v_inst, mh, v_tid, v_sgroup, v_subject, 'rls-test задание скрытого', now() + interval '2 days')
    returning id into ah;
    insert into public.assignments (institution_id, module_id, teacher_id, group_id, subject_id, title, deadline)
    values (v_inst, mv, v_tid, v_sgroup, v_subject, 'rls-test задание открытого', now() + interval '2 days')
    returning id into av;
    insert into public.materials (institution_id, teacher_id, module_id, category, name, storage_path, size_bytes)
    values (v_inst, v_tid, mh, 'lecture', 'hidden.pdf', v_inst || '/' || v_tid || '/rls-hidden.pdf', 1),
           (v_inst, v_tid, mv, 'lecture', 'open.pdf', v_inst || '/' || v_tid || '/rls-open.pdf', 1);
    insert into public.module_videos (institution_id, module_id, teacher_id, title, youtube_id)
    values (v_inst, mh, v_tid, 'rls-test видео', 'dQw4w9WgXcQ'),
           (v_inst, mv, v_tid, 'rls-test видео', 'dQw4w9WgXcQ');
    if v_other is not null then
      insert into public.modules (institution_id, teacher_id, group_id, subject_id, title)
      values (v_inst, v_tid, v_other, v_subject, 'rls-test другая группа') returning id into mo;
      insert into public.assignments (institution_id, module_id, teacher_id, group_id, subject_id, title, deadline)
      values (v_inst, mo, v_tid, v_other, v_subject, 'rls-test задание другой группы', now() + interval '2 days')
      returning id into ao;
    end if;

    -- Студент: скрытого и чужого не видит
    s_hidden := pg_temp.val(stu, format('select count(*) from public.modules where id = %L', mh));
    s_hidden_items := pg_temp.val(stu, format(
      'select (select count(*) from public.assignments where module_id = %1$L) || ''/''
           || (select count(*) from public.materials where module_id = %1$L) || ''/''
           || (select count(*) from public.module_videos where module_id = %1$L)', mh));
    s_visible := pg_temp.val(stu, format(
      'select (select count(*) from public.modules where id = %1$L) || ''/''
           || (select count(*) from public.assignments where module_id = %1$L) || ''/''
           || (select count(*) from public.materials where module_id = %1$L) || ''/''
           || (select count(*) from public.module_videos where module_id = %1$L)', mv));
    s_other := case when mo is null then null else pg_temp.val(stu, format(
      'select (select count(*) from public.modules where id = %1$L) || ''/''
           || (select count(*) from public.assignments where module_id = %1$L)', mo)) end;
    s_fn := pg_temp.val(stu, format(
      'select public.module_visible(%L)::text || ''/'' || public.module_visible(%L)::text', mh, mv));
    t_hidden := pg_temp.val(tea, format('select count(*) from public.modules where id = %L', mh));

    -- Сдача: в скрытый — нет; текстом без файла — да; пустая — нет
    s_submit_hidden := pg_temp.run(stu, format(
      'insert into public.submissions (assignment_id, student_id, answer) values (%L, %L, ''ответ'')', ah, v_sid));
    s_submit_text := pg_temp.run(stu, format(
      'insert into public.submissions (assignment_id, student_id, answer) values (%L, %L, ''Ответ текстом'')', av, v_sid));
    s_submit_empty := pg_temp.run(stu, format(
      'insert into public.submissions (assignment_id, student_id, answer) values (%L, %L, ''   '')', av, v_sid));

    -- Проверка текстовой сдачи: оценка ставится, текст не меняется
    insert into public.submissions (institution_id, assignment_id, student_id, answer)
    values (v_inst, av, v_sid, 'Исходный ответ') returning id into v_sub;
    t_answer := pg_temp.val(tea, format(
      'update public.submissions set status = ''graded'', grade = 90, answer = ''подмена'',
              reviewed_by = auth.uid() where id = %L returning answer || ''/'' || grade', v_sub));

    -- Уведомления: скрытый — без «Новое задание»; открыли — пришло; скрыли — убрано
    select count(*) into n_hidden from public.inbox where profile_id = v_suid and key = 'assignment:' || ah;
    perform pg_temp.login(tea);
    update public.modules set hidden = false where id = mh;
    reset role;
    perform pg_temp.clear_claims();
    select count(*) into n_open from public.inbox where profile_id = v_suid and key = 'assignment:' || ah;
    perform pg_temp.login(tea);
    update public.modules set hidden = true where id = mh;
    reset role;
    perform pg_temp.clear_claims();
    select count(*) into n_rehidden from public.inbox where profile_id = v_suid and key = 'assignment:' || ah;

    -- Модуль не переносится в другую группу
    r_regroup := case when v_other is null then null else pg_temp.run(tea, format(
      'update public.modules set group_id = %L where id = %L', v_other, mv)) end;

    -- Копия: в чужую группу — нет; в свою — скрыта, файлы — те же объекты
    c_foreign := case when v_foreign_group is null then null else pg_temp.run(tea, format(
      'select public.copy_module(%L, %L)', mv, v_foreign_group)) end;
    if v_other is not null then
      perform pg_temp.login(tea);
      v_copy := public.copy_module(mv, v_other);
      reset role;
      perform pg_temp.clear_claims();
      select format('%s/%s/%s/%s/%s', m.hidden::text, m.group_id,
               (select count(*) from public.materials c where c.module_id = v_copy
                   and c.storage_path = v_inst || '/' || v_tid || '/rls-open.pdf'),
               (select count(*) from public.module_videos c where c.module_id = v_copy),
               (select count(*) from public.assignments c where c.module_id = v_copy and c.deadline > now()))
        into c_copy
        from public.modules m where m.id = v_copy;
    end if;

    -- Порядок: ↑ меняет местами с соседом, журнал не пополняется
    select array_agg(id order by position, created_at, id) into v_order_before from public.modules
     where institution_id = v_inst and teacher_id = v_tid and group_id = v_sgroup and subject_id = v_subject;
    select coalesce(max(id), 0) into v_audit from public.audit_log;
    perform pg_temp.login(tea);
    perform public.move_module(mv, -1);
    reset role;
    perform pg_temp.clear_claims();
    select array_agg(id order by position, created_at, id) into v_order_after from public.modules
     where institution_id = v_inst and teacher_id = v_tid and group_id = v_sgroup and subject_id = v_subject;
    m_moved := (array_position(v_order_before, mv) - array_position(v_order_after, mv))::text;
    select count(*) into m_audit from public.audit_log where id > v_audit and table_name = 'modules';

    -- Старый клиент: задание без модуля — в первый нескрытый модуль группы × дисциплины
    o_module := pg_temp.val(tea, format(
      'insert into public.assignments (subject_id, group_id, teacher_id, title, deadline)
       values (%L, %L, %L, ''rls-test старый клиент'', now() + interval ''1 day'')
       returning (select m.teacher_id || ''/'' || m.hidden from public.modules m where m.id = module_id)',
      v_subject, v_sgroup, v_tid));

    -- Видео: только ролик YouTube и только в свой модуль
    v_bad := pg_temp.run(tea, format(
      'insert into public.module_videos (module_id, teacher_id, title, youtube_id) values (%L, %L, ''x'', ''not-an-id'')', mv, v_tid));
    v_ok := pg_temp.run(tea, format(
      'insert into public.module_videos (module_id, teacher_id, title, youtube_id) values (%L, %L, ''x'', ''dQw4w9WgXcQ'')', mv, v_tid));
    v_foreign_video := pg_temp.run(tea, format(
      'insert into public.module_videos (module_id, teacher_id, title, youtube_id)
       select id, %L, ''x'', ''dQw4w9WgXcQ'' from public.modules where teacher_id <> %L limit 1', v_tid, v_tid));

    -- Квота: новый файл сверх квоты не принимается, ещё одна запись на тот же — да
    update public.institutions set storage_quota_mb = 1 where id = v_inst;
    q_full := pg_temp.run(tea, format(
      'insert into public.materials (teacher_id, module_id, category, name, storage_path, size_bytes)
       values (%L, %L, ''lecture'', ''big.pdf'', %L, 2097152)', v_tid, mv, v_inst || '/' || v_tid || '/rls-big.pdf'));
    q_shared := pg_temp.run(tea, format(
      'insert into public.materials (teacher_id, module_id, category, name, storage_path, size_bytes)
       values (%L, %L, ''lecture'', ''open.pdf'', %L, 1)', v_tid, mv, v_inst || '/' || v_tid || '/rls-open.pdf'));
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then
      perform pg_temp.check('modules', 'сценарии выполнились без ошибок', false, sqlerrm);
      return;
    end if;
  end;

  perform pg_temp.check('modules', 'преподаватель создаёт модуль своей дисциплины у своей группы', r_create = 'ok:1', r_create);
  perform pg_temp.check('modules', 'преподаватель не создаёт модуль в чужой группе', pg_temp.denied(r_foreign_group), r_foreign_group);
  perform pg_temp.check('modules', 'преподаватель не создаёт модуль по дисциплине, которую не ведёт у группы',
    pg_temp.denied(r_foreign_subject), r_foreign_subject);
  perform pg_temp.check('modules', 'преподаватель не создаёт модуль за другого', pg_temp.denied(r_other_teacher), r_other_teacher);
  perform pg_temp.check('modules', 'студент не создаёт модуль', pg_temp.denied(r_stu_create), r_stu_create);
  perform pg_temp.check('modules', 'студент не видит скрытый модуль', s_hidden = '0', s_hidden);
  perform pg_temp.check('modules', 'студент не видит задания, файлы и видео скрытого модуля', s_hidden_items = '0/0/0', s_hidden_items);
  perform pg_temp.check('modules', 'студент видит открытый модуль своей группы с заданием, файлом и видео',
    s_visible = '1/1/1/1', s_visible);
  perform pg_temp.check('modules', 'студент не видит модуль и задание чужой группы', s_other = '0/0', coalesce(s_other, 'нет другой группы'));
  perform pg_temp.check('modules', 'module_visible: скрытый — false, открытый — true', s_fn = 'false/true', s_fn);
  perform pg_temp.check('modules', 'автор видит свой скрытый модуль', t_hidden = '1', t_hidden);
  perform pg_temp.check('modules', 'студент не сдаёт задание скрытого модуля', pg_temp.denied(s_submit_hidden), s_submit_hidden);
  perform pg_temp.check('modules', 'сдача текстом без файла — можно, пустая — нет',
    s_submit_text = 'ok:1' and s_submit_empty like 'error:%', s_submit_text || ' · ' || s_submit_empty);
  perform pg_temp.check('modules', 'проверка текстовой сдачи: оценка ставится, текст не меняется',
    t_answer = 'Исходный ответ/90', t_answer);
  perform pg_temp.check('modules', 'скрытый модуль — без «Новое задание»; открыли — пришло; скрыли — убрано',
    n_hidden = 0 and n_open = 1 and n_rehidden = 0, format('%s/%s/%s', n_hidden, n_open, n_rehidden));
  perform pg_temp.check('modules', 'модуль не переносится в другую группу', r_regroup like 'error:%', coalesce(r_regroup, 'нет другой группы'));
  perform pg_temp.check('modules', 'copy_module: в чужую группу — отказ', pg_temp.denied(c_foreign), c_foreign);
  perform pg_temp.check('modules', 'copy_module: копия скрыта, в другой группе, файл — тот же объект, видео и задание',
    c_copy = format('true/%s/1/1/1', v_other), coalesce(c_copy, 'нет другой группы'));
  perform pg_temp.check('modules', 'move_module: ↑ на одну позицию, журнал не пополняется',
    m_moved = '1' and m_audit = 0, m_moved || ' · журнал ' || m_audit);
  perform pg_temp.check('modules', 'старый клиент: задание без модуля — в нескрытый модуль преподавателя',
    o_module = v_tid || '/false', o_module);
  perform pg_temp.check('modules', 'видео: только id ролика YouTube и только в свой модуль',
    v_bad like 'error:%' and v_ok = 'ok:1' and pg_temp.denied(v_foreign_video),
    v_bad || ' · ' || v_ok || ' · ' || v_foreign_video);
  perform pg_temp.check('modules', 'квота: новый файл сверх квоты не принимается, запись на уже загруженный — да',
    q_full like 'error:%Хранилище учреждения заполнено%' and q_shared = 'ok:1', q_full || ' · ' || q_shared);
end;
$$;

-- =============================================================================
-- Код группы — свободное название (миграция 20261026120000_free_group_codes):
-- админ создаёт «ИС 2-23» и переименовывает в «ИС 2-23 (каз)» — студент,
-- пара и староста переходят каскадом; дубль в другом регистре и лишние
-- пробелы — нет; оценка преподавателя и отметка по QR в такой группе.
-- Часы QR (attendance_now) подменяются внутри подтранзакции. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  free_code constant text := 'ИС 2-23';
  renamed constant text := 'ИС 2-23 (каз)';
  adm text;
  v_inst uuid;
  v_sid text;
  v_tid text;
  v_subject text;
  v_room text;
  v_day date;
  v_lesson uuid;
  v_year smallint;
  v_sem smallint;
  v_session jsonb;
  v_token text;
  v_rows bigint;

  e_err text;
  e_create text;
  e_rename text;
  e_cascade text;
  e_dup text;
  e_spaces text;
  e_long text;
  e_teacher text;
  e_grade text;
  e_seen text;
  e_qr text;
begin
  select s.id, s.institution_id into v_sid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id into v_tid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select l.subject_id, l.room_id into v_subject, v_room from public.lessons l
   where l.institution_id = v_inst and l.teacher_id = v_tid order by day, slot limit 1;
  if v_sid is null or v_tid is null or adm is null or v_subject is null then
    perform pg_temp.check('groups', 'свободный код группы', null, 'нет тестовых аккаунтов или пар преподавателя');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;

    -- Создание: админ (запрос откатывается — проверка прав и правил)
    e_create := pg_temp.run(adm, format(
      'insert into public.groups (id, course, program) values (%L, 2, ''rls-test'')', free_code));

    -- Дальше — по-настоящему (до конца подтранзакции): группа, студент в ней
    perform pg_temp.login(adm);
    insert into public.groups (id, course, program) values (free_code, 2, 'rls-test');
    update public.students set group_id = free_code where id = v_sid;
    reset role;
    perform pg_temp.clear_claims();

    -- Пара преподавателя у этой группы сегодня (в воскресенье — суббота)
    v_day := (now() at time zone 'Asia/Almaty')::date;
    if extract(isodow from v_day) = 7 then v_day := v_day - 1; end if;
    insert into public.lessons (institution_id, day, slot, group_id, subject_id, teacher_id, room_id, type, conflict_ack)
    values (v_inst, extract(isodow from v_day)::int - 1, 0, free_code, v_subject, v_tid, v_room, 'lecture', true)
    returning id into v_lesson;

    -- Переименование админом: староста — в том же запросе
    perform pg_temp.login(adm);
    update public.groups set id = renamed, headman_id = v_sid where id = free_code;
    get diagnostics v_rows = row_count;
    reset role;
    perform pg_temp.clear_claims();
    e_rename := 'ok:' || v_rows;
    select concat_ws(' / ',
             (select group_id from public.students where institution_id = v_inst and id = v_sid),
             (select group_id from public.lessons where id = v_lesson),
             (select headman_id from public.groups where institution_id = v_inst and id = renamed),
             (select count(*) from public.groups where institution_id = v_inst and id = free_code))
      into e_cascade;

    e_dup := pg_temp.run(adm, format(
      'insert into public.groups (id, course, program) values (%L, 2, ''rls-test'')', upper(renamed)));
    e_spaces := pg_temp.run(adm,
      'insert into public.groups (id, course, program) values ('' ИС  9-23'', 2, ''rls-test'')');
    e_long := pg_temp.run(adm, format(
      'insert into public.groups (id, course, program) values (%L, 2, ''rls-test'')', repeat('Я', 31)));
    e_teacher := pg_temp.val(tea, format('select public.teaches_group(%L)', renamed));

    -- Оценка: преподаватель ставит, студент видит итог
    -- В текущий семестр учреждения — другой преподавателю закрыт
    select t.academic_year, t.semester into v_year, v_sem from public.current_term(v_inst) t;
    perform pg_temp.login(tea);
    insert into public.grades (student_id, subject_id, academic_year, semester, rk1, rk2, exam, updated_by)
    values (v_sid, v_subject, v_year, v_sem, 88, 92, 95, auth.uid())
    on conflict (institution_id, student_id, subject_id, academic_year, semester)
    do update set rk1 = excluded.rk1, rk2 = excluded.rk2, exam = excluded.exam;
    get diagnostics v_rows = row_count;
    reset role;
    perform pg_temp.clear_claims();
    e_grade := 'ok:' || v_rows;
    e_seen := pg_temp.val(stu, format(
      'select rk1 || ''/'' || coalesce(final::text, ''null'') from public.grades
        where student_id = %L and subject_id = %L and academic_year = %s and semester = %s',
      v_sid, v_subject, v_year, v_sem));

    -- QR: часы — за 5 минут до начала пары
    execute format(
      'create or replace function public.attendance_now() returns timestamptz
         language sql stable set search_path = '''' as $f$ select %L::timestamptz $f$',
      public.lesson_starts_at(v_inst, v_day, 0::smallint) - interval '5 minutes');
    perform pg_temp.login(tea);
    v_session := public.open_attendance_session(v_lesson);
    v_token := public.attendance_token((v_session ->> 'id')::uuid) ->> 'token';
    reset role;
    perform pg_temp.clear_claims();
    e_qr := pg_temp.val(stu, format('select public.mark_attendance_qr(%L, null)::text', v_token));

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('groups', 'сценарии выполнились без ошибок', e_err is null, e_err);
  perform pg_temp.check('groups', 'админ создаёт группу «ИС 2-23» (кириллица, пробел)', e_create = 'ok:1', e_create);
  perform pg_temp.check('groups', 'переименование в «ИС 2-23 (каз)»: студент, пара, староста — каскадом',
    e_rename = 'ok:1' and e_cascade = format('%s / %s / %s / 0', renamed, renamed, v_sid),
    e_rename || ' · ' || e_cascade);
  perform pg_temp.check('groups', 'дубль кода в другом регистре — нет', e_dup like 'error:%groups_id_ci_key%', e_dup);
  perform pg_temp.check('groups', 'пробелы по краям и двойные — нет', e_spaces like 'error:%groups_id_format%', e_spaces);
  perform pg_temp.check('groups', 'длиннее 30 символов — нет', e_long like 'error:%groups_id_format%', e_long);
  perform pg_temp.check('groups', 'преподаватель ведёт переименованную группу (teaches_group)', e_teacher = 'true', e_teacher);
  perform pg_temp.check('groups', 'оценка преподавателя в группе «ИС 2-23 (каз)» видна студенту с итогом',
    e_grade = 'ok:1' and e_seen like '88/%' and e_seen <> '88/null', e_grade || ' · ' || e_seen);
  perform pg_temp.check('groups', 'QR в группе «ИС 2-23 (каз)»: студент отмечается',
    case when e_qr like '{%'
         then e_qr::jsonb ->> 'status' = 'present' and e_qr::jsonb ->> 'group' = renamed
         else false end,
    e_qr);
end;
$$;

-- =============================================================================
-- Массовое создание групп (миграция 20261028120000_bulk_group_import):
-- import_students / import_groups пишут только в учреждение вошедшего админа.
-- Второе учреждение со своим админом: группа с тем же кодом, что у
-- тестового студента, создаётся у него; в группу и с куратором первого
-- учреждения записать нельзя; первое его групп не видит; не админу — нельзя.
-- Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm2 constant text := 'rls-import-admin@blk.test';
  new_code constant text := 'rls-import Новая';
  adm text;
  v_inst uuid;
  v_sgroup text;
  v_other_group text;
  v_tid text;
  v_before int;
  i2 uuid := gen_random_uuid();
  u_adm2 uuid := gen_random_uuid();
  v_result jsonb;

  e_err text;
  e_import text;
  e_where text;
  e_first text;
  e_cross text;
  e_curator text;
  e_seen text;
  e_teacher text;
  e_student text;
  e_audit text;
begin
  select s.group_id, s.institution_id into v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id into v_tid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select id into v_other_group from public.groups
   where institution_id = v_inst and id <> v_sgroup order by id limit 1;
  if v_sgroup is null or v_tid is null or adm is null or v_other_group is null then
    perform pg_temp.check('import', 'массовое создание групп', null, 'нет тестовых аккаунтов или второй группы');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    select count(*) into v_before from public.students
     where institution_id = v_inst and group_id = v_sgroup;

    insert into public.institutions (id, name, city) values (i2, 'rls-test: импорт', 'Шымкент');
    insert into public.institution_settings (institution_id, name) values (i2, 'rls-test импорт');
    insert into auth.users (id, email) values (u_adm2, adm2);
    update public.profiles set institution_id = i2, role = 'admin' where id = u_adm2;

    -- Админ второго: группа с кодом группы тестового студента и новая — с 3 студентами
    perform pg_temp.login(adm2);
    v_result := public.import_students(
      jsonb_build_array(
        jsonb_build_object('id', v_sgroup, 'course', 1),
        jsonb_build_object('id', new_code, 'course', 2)),
      jsonb_build_array(
        jsonb_build_object('row', 2, 'id', 'RLS-IMP-1', 'full_name', 'Импорт Один',
                           'email', 'rls-imp1@blk.test', 'group_id', v_sgroup, 'status', 'active'),
        jsonb_build_object('row', 3, 'id', 'RLS-IMP-2', 'full_name', 'Импорт Два',
                           'email', 'rls-imp2@blk.test', 'group_id', new_code, 'status', 'active'),
        -- Группа есть только у первого учреждения — ссылка на неё невозможна
        jsonb_build_object('row', 4, 'id', 'RLS-IMP-3', 'full_name', 'Импорт Три',
                           'email', 'rls-imp3@blk.test', 'group_id', v_other_group, 'status', 'active')));
    reset role;
    perform pg_temp.clear_claims();
    e_import := v_result::text;
    select string_agg(g.id || ':' || (g.institution_id = i2), ', ' order by g.id) into e_where
      from public.groups g where g.institution_id = i2;
    select count(*) || '/' || (select count(*) from public.groups where institution_id = v_inst and id = new_code)
      into e_first from public.students
     where institution_id = v_inst and group_id = v_sgroup;
    e_cross := coalesce((select f ->> 'code' from jsonb_array_elements(v_result -> 'failed') f
                          where (f ->> 'row')::int = 4), 'принята');
    select count(*) || '/' || count(*) filter (where institution_id = i2) into e_audit
      from public.audit_log where table_name = 'groups' and action = 'INSERT'
       and record_id in (v_sgroup, new_code) and actor_id = u_adm2;

    -- Куратор из первого учреждения (T-001 есть только там)
    e_curator := pg_temp.run(adm2, format(
      'select public.import_groups(%L::jsonb)',
      jsonb_build_array(jsonb_build_object('id', 'rls-import К', 'course', 1, 'curator_id', v_tid))));

    -- Первое учреждение новых групп второго не видит
    e_seen := pg_temp.val(adm, format('select count(*) from public.groups where id = %L', new_code));
    e_teacher := pg_temp.run(tea, format(
      'select public.import_groups(%L::jsonb)',
      jsonb_build_array(jsonb_build_object('id', 'rls-import Т', 'course', 1))));
    e_student := pg_temp.run(stu, 'select public.import_students(''[]''::jsonb, ''[]''::jsonb)');

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('import', 'сценарии выполнились без ошибок', e_err is null, e_err);
  perform pg_temp.check('import', 'админ второго учреждения создаёт группы у себя (тот же код, что в первом — можно)',
    e_import::jsonb -> 'added' = '[2, 3]'::jsonb
      and e_where = format('%s:true, %s:true', least(new_code, v_sgroup), greatest(new_code, v_sgroup)),
    e_import || ' · ' || coalesce(e_where, 'нет групп'));
  perform pg_temp.check('import', 'группа первого учреждения не тронута', e_first = v_before || '/0', e_first);
  perform pg_temp.check('import', 'в группу первого учреждения студента не записать', e_cross = '23503', e_cross);
  perform pg_temp.check('import', 'создание групп — в audit_log учреждения', e_audit = '2/2', e_audit);
  perform pg_temp.check('import', 'куратор из чужого учреждения — нет', e_curator like 'error:%foreign key%', e_curator);
  perform pg_temp.check('import', 'админ первого не видит групп второго', e_seen = '0', e_seen);
  perform pg_temp.check('import', 'преподаватель не импортирует группы', e_teacher like 'error:%только администратор%', e_teacher);
  perform pg_temp.check('import', 'студент не импортирует', e_student like 'error:%только администратор%', e_student);
end;
$$;

-- =============================================================================
-- Импорт расписания (миграция 20261029120000_schedule_import): import_schedule
-- пишет только в учреждение вошедшего админа. Второе учреждение с теми же
-- кодами (группа студента, T-001, аудитория пары): его пара в то же время —
-- не конфликт с первым; чужие пары не удалить и не изменить; новые
-- дисциплина и аудитория — у него; первое ничего не видит; не админу — нельзя.
-- Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm2 constant text := 'rls-schedule-admin@blk.test';
  adm text;
  v_inst uuid;
  v_sgroup text;
  v_tid text;
  v_lesson public.lessons;
  v_before int;
  i2 uuid := gen_random_uuid();
  u_adm2 uuid := gen_random_uuid();
  v_result jsonb;

  e_err text;
  e_import text;
  e_where text;
  e_first text;
  e_delete text;
  e_update text;
  e_seen text;
  e_teacher text;
  e_audit text;
begin
  select s.group_id, s.institution_id into v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id into v_tid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select * into v_lesson from public.lessons
   where institution_id = v_inst and teacher_id = v_tid order by day, slot limit 1;
  if v_sgroup is null or v_tid is null or adm is null or v_lesson.id is null then
    perform pg_temp.check('schedule', 'импорт расписания', null, 'нет тестовых аккаунтов или пар преподавателя');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    select count(*) into v_before from public.lessons where institution_id = v_inst;

    insert into public.institutions (id, name, city) values (i2, 'rls-test: расписание', 'Караганда');
    insert into public.institution_settings (institution_id, name) values (i2, 'rls-test расписание');
    insert into public.groups (institution_id, id, course, program) values (i2, v_lesson.group_id, 1, 'rls-test');
    insert into public.teachers (institution_id, id, full_name, email, department, position)
    values (i2, v_tid, 'Преподаватель Расписания', 'rls-schedule-teacher@blk.test', null, 'rls-test');
    insert into auth.users (id, email) values (u_adm2, adm2);
    update public.profiles set institution_id = i2, role = 'admin' where id = u_adm2;

    -- Админ второго: та же группа, преподаватель, день и пара; новые дисциплина и аудитория
    perform pg_temp.login(adm2);
    v_result := public.import_schedule(jsonb_build_object(
      'source', 'import',
      'groups', jsonb_build_array(v_lesson.group_id),
      'subjects', jsonb_build_array(jsonb_build_object('id', v_lesson.subject_id, 'name', 'rls-test дисциплина', 'credits', 5)),
      'rooms', jsonb_build_array(jsonb_build_object('id', v_lesson.room_id, 'name', v_lesson.room_id, 'capacity', 30)),
      'insert', jsonb_build_array(jsonb_build_object(
        'day', v_lesson.day, 'slot', v_lesson.slot, 'group_id', v_lesson.group_id,
        'subject_id', v_lesson.subject_id, 'teacher_id', v_tid, 'room_id', v_lesson.room_id,
        'type', 'lecture', 'ack', false))));
    reset role;
    perform pg_temp.clear_claims();
    e_import := v_result::text;
    select format('%s/%s/%s/%s',
             (select count(*) from public.lessons where institution_id = i2),
             (select count(*) from public.subjects where institution_id = i2),
             (select count(*) from public.rooms where institution_id = i2),
             (select count(*) from public.teacher_subjects where institution_id = i2))
      into e_where;
    select count(*)::text into e_first from public.lessons where institution_id = v_inst;
    select count(*) || '/' || count(*) filter (where institution_id = i2) into e_audit
      from public.audit_log where action = 'IMPORT' and table_name = 'lessons' and actor_id = u_adm2;

    -- Чужие пары не удалить и не изменить (тот же uuid — «расписание изменилось»)
    e_delete := pg_temp.run(adm2, format(
      'select public.import_schedule(%L::jsonb)',
      jsonb_build_object('delete', jsonb_build_array(v_lesson.id))));
    e_update := pg_temp.run(adm2, format(
      'select public.import_schedule(%L::jsonb)',
      jsonb_build_object('update', jsonb_build_array(jsonb_build_object(
        'id', v_lesson.id, 'subject_id', v_lesson.subject_id, 'teacher_id', v_tid,
        'room_id', v_lesson.room_id, 'type', 'practice', 'ack', true)))));

    e_seen := pg_temp.val(adm, format(
      'select count(*) from public.subjects where name = %L', 'rls-test дисциплина'));
    e_teacher := pg_temp.run(tea, format(
      'select public.import_schedule(%L::jsonb)',
      jsonb_build_object('delete', jsonb_build_array(v_lesson.id))));

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('schedule', 'сценарии выполнились без ошибок', e_err is null, e_err);
  perform pg_temp.check('schedule', 'админ второго учреждения пишет расписание у себя (те же коды и время — не конфликт)',
    e_import::jsonb ->> 'inserted' = '1' and e_where = '1/1/1/1',
    coalesce(e_import, '-') || ' · ' || coalesce(e_where, '-'));
  perform pg_temp.check('schedule', 'расписание первого учреждения не тронуто', e_first = v_before::text, e_first);
  perform pg_temp.check('schedule', 'импорт — в audit_log своего учреждения', e_audit = '1/1', e_audit);
  perform pg_temp.check('schedule', 'чужую пару не удалить', e_delete like 'error:%Расписание изменилось%', e_delete);
  perform pg_temp.check('schedule', 'чужую пару не изменить', e_update like 'error:%Расписание изменилось%', e_update);
  perform pg_temp.check('schedule', 'первое учреждение не видит новых дисциплин второго', e_seen = '0', e_seen);
  perform pg_temp.check('schedule', 'преподаватель не меняет расписание', e_teacher like 'error:%только администратор%', e_teacher);
end;
$$;

-- =============================================================================
-- Безопасность (docs/security-report.md): Storage, чужой inbox, SECURITY
-- DEFINER функции с чужими id, временный пароль, журнал входов, 2FA (aal1 /
-- aal2), лимит попыток входа, лимиты ИИ, QR по времени и пропуску,
-- перемешивание теста. Третье учреждение со своими админом, преподавателем
-- и студентами двух групп; часы QR (attendance_now) подменяются. Всё
-- откатывается.
-- =============================================================================

-- Принял бы бакет файл (как Storage API: file_size_limit и allowed_mime_types;
-- пустое ограничение — тоже «нет»: бакет обязан их задавать)
create or replace function pg_temp.storage_accepts(p_bucket text, p_mime text, p_size bigint)
returns boolean
language sql
as $$
  select coalesce(p_size <= b.file_size_limit, false)
     and coalesce(p_mime = any (b.allowed_mime_types), false)
    from storage.buckets b where b.id = p_bucket
$$;

-- pg_temp.val с уровнем сессии p_aal ('aal1' — только пароль) и, если задан,
-- адресом PostgREST (request.path) — для check_request()
create or replace function pg_temp.val_aal(p_aal text, p_email text, p_sql text, p_path text default null)
returns text
language plpgsql
as $$
declare
  v text;
begin
  perform set_config('blk.test_aal', p_aal, false);
  perform set_config('request.path', coalesce(p_path, ''), false);
  v := pg_temp.val(p_email, p_sql);
  perform set_config('blk.test_aal', '', false);
  perform set_config('request.path', '', false);
  return v;
end;
$$;

-- Строка результата раздела: пишется после отката (pg_temp.check внутри
-- подтранзакции откатился бы вместе с данными)
create or replace function pg_temp.res(p_name text, p_ok boolean, p_detail text default null)
returns jsonb
language sql
as $$ select jsonb_build_array(jsonb_build_array(p_name, p_ok, p_detail)) $$;

-- Часы правил QR (attendance_now) — до конца подтранзакции
create or replace function pg_temp.set_clock(p_at timestamptz)
returns void
language plpgsql
as $$
begin
  execute format(
    'create or replace function public.attendance_now() returns timestamptz
       language sql stable set search_path = '''' as $f$ select %L::timestamptz $f$', p_at);
end;
$$;

-- Подписанный токен сессии на окно p_window (как attendance_token)
create or replace function pg_temp.qr_token(p_session uuid, p_window bigint)
returns text
language sql
as $$
  select id || '.' || p_window || '.' || public.attendance_sign(secret, id, p_window)
    from public.attendance_sessions where id = p_session
$$;

do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  dev text;
  v_inst uuid;
  v_sid text;
  v_suid uuid;
  v_sgroup text;
  v_tid text;
  v_tuid uuid;
  v_lesson1 public.lessons;
  v_assignment1 uuid;

  i3 constant uuid := 'c0000000-0000-4000-8000-0000000000e3';
  adm3 constant text := 'sec.adm3@rls.test';
  tea3 constant text := 'sec.tea3@rls.test';
  a1 constant text := 'sec.a1@rls.test';
  a2 constant text := 'sec.a2@rls.test';
  a3 constant text := 'sec.a3@rls.test';
  a4 constant text := 'sec.a4@rls.test';
  b1 constant text := 'sec.b1@rls.test';
  u_adm3 constant uuid := 'c0000000-0000-4000-8000-0000000000a3';
  u_tea3 constant uuid := 'c0000000-0000-4000-8000-0000000000b3';
  u_a1 constant uuid := 'c0000000-0000-4000-8000-0000000000c1';
  u_a2 constant uuid := 'c0000000-0000-4000-8000-0000000000c2';
  u_a3 constant uuid := 'c0000000-0000-4000-8000-0000000000c3';
  u_a4 constant uuid := 'c0000000-0000-4000-8000-0000000000c4';
  u_b1 constant uuid := 'c0000000-0000-4000-8000-0000000000d1';

  expected constant text[] := array[
    -- без параметров: пользователь и учреждение — из сессии
    'app_role', 'app_status', 'current_institution', 'current_student_group',
    'current_student_id', 'current_teacher_id', 'institution_suspended',
    'is_admin', 'is_developer', 'mfa_ok', 'announcement_stats',
    'close_expired_attendance_sessions', 'notify_deadlines',
    'create_support_ticket', 'update_my_profile', 'set_my_locale', 'set_my_accent', 'accept_terms', 'take_ai_quota',
    'save_push_subscription', 'certificates_configured', 'payment_receipt_upload_ok',
    -- вложения Blink: можно ли загрузить ещё (миграция 20261120120000_blink_attachments)
    'blink_attachment_upload_ok',
    -- свой флаг памяти Blink (миграция 20261126120000_blink_memory)
    'set_my_blink_memory',
    -- свой фон кабинета (миграция 20261203120000_ui_prefs) и своё фото
    -- (миграция 20261208120000_student_background_photo; чужой путь — отказ,
    -- раздел student_backgrounds)
    'set_my_background', 'set_my_background_photo', 'student_background_path_ok',
    -- экзамены: пул подготовки и сдача тренировки (миграция 20261128120000_exams;
    -- чужой и не своей группы экзамен — «не найден», проверки — раздел exams)
    'exam_practice_pool', 'submit_exam_practice',
    -- банк вопросов (миграция 20261130120000_exam_bank): права на материалы,
    -- проверка ответа студента; чужой экзамен — false / «не найден» (раздел exam_bank)
    'exam_bank_editor', 'check_exam_answer',
    -- остаток дневного лимита ИИ банка учреждения (миграция 20261130130000_exam_bank_limits)
    'exam_bank_ai_left',
    -- «Перемешивать варианты» — только редактор экзамена (миграция 20261130140000_exam_shuffle)
    'set_exam_shuffle',
    -- куратор группы (миграция 20261201120000_curator_group): множества и
    -- проверки вошедшего; чужая справка / группа — отказ (раздел curator)
    'my_curated_groups', 'my_curated_students', 'is_group_curator', 'curates_student',
    'curator_review_certificate', 'log_curator_export',
    -- множества вошедшего преподавателя для политик RLS (миграция 20261105120000)
    'my_lesson_ids', 'my_teaching_grade_keys', 'my_teaching_groups',
    -- модули, видимые вошедшему студенту (миграция 20261108120000_modules)
    'my_visible_modules', 'module_visible',
    -- с id: чужое — отказ или пусто (проверки ниже)
    'attendance_token', 'claim_attendance_token', 'close_attendance_session',
    'open_attendance_session', 'mark_attendance_qr', 'mark_attendance_code',
    'mark_inbox_read', 'file_institution', 'import_schedule', 'log_export',
    'set_my_avatar', 'set_my_teacher_avatar', 'start_test', 'submit_test', 'test_attempt', 'test_review',
    'student_group', 'teaches_group', 'teaches_subject',
    -- только разработчику (require_developer)
    'dev_ai_usage', 'dev_health', 'dev_institutions', 'dev_reply_ticket',
    'dev_save_institution', 'dev_set_maintenance', 'dev_set_ticket_status',
    'dev_tickets', 'dev_usage'];
  dev_calls constant text[] := array[
    'select public.dev_ai_usage(%L::uuid)::text',
    'select public.dev_health(%L::uuid)::text',
    'select public.dev_institutions()::text',
    'select public.dev_reply_ticket(gen_random_uuid(), ''x'')::text',
    'select public.dev_save_institution(%L::uuid, ''x'', null, null, null, ''active'')::text',
    'select public.dev_set_maintenance(true, ''x'', null, '''')::text',
    'select public.dev_set_ticket_status(gen_random_uuid(), ''done'')::text',
    'select public.dev_tickets(null, 10, %L::uuid)::text',
    'select public.dev_usage(%L::uuid)::text'];

  res jsonb := '[]';
  x jsonb;
  b record;
  q text;
  r text;
  r2 text;
  v text;
  v2 text;
  n int;
  n2 int;
  e_err text;
  e_bad text;

  v_day date;
  v_start timestamptz;
  v_end timestamptz;
  v_lesson uuid;
  v_sess uuid;
  v_token text;
  v_win bigint;
  v_claim uuid;
  v_claim2 uuid;
  v_claim3 uuid;
  v_marked timestamptz;
  v_test uuid;
  t1 uuid;
  s1 uuid;
  n1 uuid;
  o1 jsonb;
  o1b jsonb;
  o1c jsonb;
  o2 jsonb;
begin
  select s.id, s.profile_id, s.group_id, s.institution_id into v_sid, v_suid, v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id, t.profile_id into v_tid, v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select lower(u.email) into dev
    from public.profiles p join auth.users u on u.id = p.id
   where p.is_developer order by p.created_at, p.id limit 1;
  select * into v_lesson1 from public.lessons
   where institution_id = v_inst and group_id = v_sgroup order by day, slot limit 1;
  select id into v_assignment1 from public.assignments where institution_id = v_inst limit 1;
  if v_sid is null or v_tid is null or adm is null or v_lesson1.id is null then
    perform pg_temp.check('security', 'раздел security', null, 'нет тестовых аккаунтов или пар — см. setup');
    return;
  end if;

  -- ---------------------------------------------------------------------------
  -- Storage: опасные типы и размер больше лимита бакет не примет
  -- ---------------------------------------------------------------------------
  for b in
    select * from (values ('materials', 15728640::bigint), ('submissions', 5242880::bigint),
                          ('avatars', 1048576::bigint), ('branding', 1048576::bigint)) t(id, max_bytes)
  loop
    select string_agg(m, ', ') into v
      from unnest(array['text/html', 'application/xhtml+xml', 'image/svg+xml',
                        'application/x-msdownload', 'application/vnd.microsoft.portable-executable',
                        'application/x-msdos-program', 'application/octet-stream',
                        'application/javascript', 'text/javascript']) m
     where pg_temp.storage_accepts(b.id, m, 1);
    res := res || pg_temp.res(format('Storage %s: .html, .svg, .exe, .js не принимаются', b.id),
      v is null and exists (select 1 from storage.buckets where id = b.id),
      coalesce('принимает: ' || v, (select 'есть бакет: ' || count(*) from storage.buckets where id = b.id)));
    select allowed_mime_types[1], file_size_limit into v, n from storage.buckets where id = b.id;
    res := res || pg_temp.res(format('Storage %s: лимит %s МБ — больше не принимается', b.id, b.max_bytes / 1048576),
      n = b.max_bytes and pg_temp.storage_accepts(b.id, v, b.max_bytes)
        and not pg_temp.storage_accepts(b.id, v, b.max_bytes + 1),
      format('file_size_limit = %s, тип %s', n, v));
  end loop;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;

    -- -------------------------------------------------------------------------
    -- Третье учреждение: две группы, преподаватель, админ, пять студентов
    -- -------------------------------------------------------------------------
    insert into public.institutions (id, name, city) values (i3, 'rls-test: security', 'Шымкент');
    insert into public.institution_settings (institution_id, name) values (i3, 'rls-test security');
    insert into public.groups (institution_id, id, course, program)
    values (i3, 'SEC-A', 1, 'rls-test'), (i3, 'SEC-B', 1, 'rls-test');
    insert into public.rooms (institution_id, id, name, capacity) values (i3, 'SEC-101', 'SEC-101', 30);
    insert into public.subjects (institution_id, id, name, credits) values (i3, 'sec-subj', 'rls-test безопасность', 5);
    insert into public.teachers (institution_id, id, full_name, email, department, position)
    values (i3, 'SEC-T1', 'Преподаватель Безопасность', tea3, null, 'rls-test');
    insert into public.students (institution_id, id, full_name, email, group_id)
    values (i3, 'SEC-S1', 'Студент А1', a1, 'SEC-A'), (i3, 'SEC-S2', 'Студент А2', a2, 'SEC-A'),
           (i3, 'SEC-S3', 'Студент А3', a3, 'SEC-A'), (i3, 'SEC-S4', 'Студент А4', a4, 'SEC-A'),
           (i3, 'SEC-S5', 'Студент Б1', b1, 'SEC-B');
    insert into auth.users (id, email) values
      (u_adm3, adm3), (u_tea3, tea3), (u_a1, a1), (u_a2, a2), (u_a3, a3), (u_a4, a4), (u_b1, b1);
    update public.profiles set institution_id = i3, role = 'admin' where id = u_adm3;
    update public.profiles set institution_id = i3, role = 'teacher' where id = u_tea3;
    update public.profiles set institution_id = i3, role = 'student'
     where id in (u_a1, u_a2, u_a3, u_a4, u_b1);
    update public.teachers set profile_id = u_tea3 where institution_id = i3 and id = 'SEC-T1';
    update public.students s set profile_id = u.id
      from auth.users u where s.institution_id = i3 and lower(u.email) = lower(s.email);
    insert into public.teacher_subjects (institution_id, teacher_id, subject_id) values (i3, 'SEC-T1', 'sec-subj');

    -- Объекты учреждения тестовых аккаунтов: тест, QR-сессия, уведомление студенту
    insert into public.tests (institution_id, title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
    values (v_inst, 'rls-test security 1', v_lesson1.subject_id, v_sgroup, v_lesson1.teacher_id, 10, 'active', now())
    returning id into t1;
    insert into public.test_questions (institution_id, test_id, position, text, options)
    values (v_inst, t1, 1, '2 + 2?', '["3", "4"]');
    insert into public.attendance_sessions (institution_id, lesson_id, teacher_id, date, started_at, secret)
    values (v_inst, v_lesson1.id, v_lesson1.teacher_id, pg_temp.last_date(v_lesson1.day), now(), 'rls-test')
    returning id into s1;
    -- Push-подписки, как у живых аккаунтов: триггер inbox_push_state и
    -- push_wanted() идут тем же путём, что в настоящей базе (в PGlite
    -- подписок нет — без этого расхождения не видно)
    insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth, user_agent)
    values (v_suid, 'https://fcm.googleapis.com/fcm/send/rls-test-security-' || v_suid, 'rls-test', 'rls-test', 'rls-test'),
           (u_a1, 'https://fcm.googleapis.com/fcm/send/rls-test-security-' || u_a1, 'rls-test', 'rls-test', 'rls-test')
    on conflict (endpoint) do nothing;
    -- Объявление — как его пишет notifications_fanout: ref.level всегда задан
    insert into public.inbox (profile_id, kind, title, body, target, ref)
    values (v_suid, 'announcement', 'rls-test security', 'текст', 'announcement',
            jsonb_build_object('level', 'important'))
    returning id into n1;

    -- -------------------------------------------------------------------------
    -- Чужой inbox (select = то, что Realtime отдаёт подписчику по RLS)
    -- -------------------------------------------------------------------------
    r := pg_temp.val(a1, format('select count(*) from public.inbox where id = %L', n1));
    r2 := pg_temp.val(adm3, format('select count(*) from public.inbox where id = %L', n1));
    v := pg_temp.val(adm, format('select count(*) from public.inbox where id = %L', n1));
    res := res || pg_temp.res('inbox: студент и админ чужого учреждения не видят чужое уведомление',
      r = '0' and r2 = '0', r || ' / ' || r2);
    res := res || pg_temp.res('inbox: админ своего учреждения тоже не видит чужую ленту', v = '0', v);
    select count(*) into n from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'inbox';
    select count(*) into n2 from pg_class
     where oid = 'public.inbox'::regclass and relrowsecurity;
    res := res || pg_temp.res('Realtime: inbox в публикации и под RLS (события — только своему)',
      n = 1 and n2 = 1, format('публикация %s, RLS %s', n, n2));
    perform pg_temp.login(a1);
    perform public.mark_inbox_read(array[n1]);
    reset role;
    perform pg_temp.clear_claims();
    select coalesce(read_at::text, 'null') into v from public.inbox where id = n1;
    res := res || pg_temp.res('mark_inbox_read: чужое уведомление не отмечается прочитанным', v = 'null', v);

    -- -------------------------------------------------------------------------
    -- my_teaching_*: только своё — студенту пусто, преподавателю чужого
    -- учреждения — ни групп, ни пар, ни студентов этого
    -- -------------------------------------------------------------------------
    r := pg_temp.val(a1, 'select count(*) from public.my_teaching_groups()')
      || '/' || pg_temp.val(a1, 'select count(*) from public.my_lesson_ids()')
      || '/' || pg_temp.val(a1, 'select count(*) from public.my_teaching_grade_keys()');
    res := res || pg_temp.res('my_teaching_*: студенту — пусто', r = '0/0/0', r);
    -- Преподаватель третьего учреждения (без пар и плана) — пусто
    r := pg_temp.val(tea3, 'select count(*) from public.my_teaching_groups()')
      || '/' || pg_temp.val(tea3, 'select count(*) from public.my_lesson_ids()')
      || '/' || pg_temp.val(tea3, 'select count(*) from public.my_teaching_grade_keys()');
    res := res || pg_temp.res('my_teaching_*: преподавателю без своих пар (другое учреждение) — пусто', r = '0/0/0', r);
    -- Преподаватель этого учреждения: то же, что прежние teaches_group /
    -- teaches_subject (не пусто, ничего лишнего и ничего не потеряно)
    r := pg_temp.val(tea, 'select count(*) from public.my_teaching_groups()')
      || '/' || pg_temp.val(tea, 'select count(*) from public.my_teaching_groups() g where not public.teaches_group(g)')
      || '/' || pg_temp.val(tea, 'select count(*) from public.groups g where public.teaches_group(g.id) and g.id not in (select public.my_teaching_groups())')
      || '/' || pg_temp.val(tea, 'select count(*) from public.my_teaching_grade_keys() k where not public.teaches_subject(public.student_group(k.student_id), k.subject_id)')
      || '/' || pg_temp.val(tea, 'select count(*) from public.my_lesson_ids() l where l not in (select id from public.lessons where teacher_id = public.current_teacher_id())');
    res := res || pg_temp.res('my_teaching_*: у преподавателя = teaches_group / teaches_subject / свои пары',
      r ~ '^[1-9][0-9]*/0/0/0/0$', r);

    -- -------------------------------------------------------------------------
    -- cabinet_snapshot: ровно то, что пользователь получил бы запросами к
    -- таблицам (RLS вошедшего; без лишнего и без потерь)
    -- -------------------------------------------------------------------------
    v := $q$
      select coalesce(string_agg(x.k || ' ' || x.a || '≠' || x.b, ', '), 'ok') from (
        select k, jsonb_array_length(s -> k) as a,
          case k
            -- куратору таблица открывает и свою группу, снимок — только свои дисциплины и пары
            when 'grades' then (select count(*) from public.grades
                     where (select public.current_teacher_id()) is null or (select public.is_admin())
                        or not public.curates_student(student_id)
                        or (student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k))
            when 'attendance' then (select count(*) from public.attendance
                     where (select public.current_teacher_id()) is null or (select public.is_admin())
                        or not public.curates_student(student_id)
                        or lesson_id in (select public.my_lesson_ids()))
            when 'students' then (select count(*) from public.students)
            when 'teachers' then (select count(*) from public.teachers)
            when 'groups' then (select count(*) from public.groups)
            -- студенту — своя группа и пары, где у него есть отметки (studentScope)
            when 'lessons' then case when (select public.current_student_id()) is null
              then (select count(*) from public.lessons
                     where (select public.current_teacher_id()) is null or (select public.is_admin())
                        or group_id in (select public.my_teaching_groups()))
              else (select count(*) from public.lessons
                     where group_id = (select public.current_student_group())
                        or id in (select a.lesson_id from public.attendance a
                                   where a.student_id = (select public.current_student_id()))) end
            when 'curriculum' then case when (select public.current_student_id()) is null
              then (select count(*) from public.curriculum
                     where (select public.current_teacher_id()) is null or (select public.is_admin())
                        or group_id in (select public.my_teaching_groups()))
              else (select count(*) from public.curriculum
                     where group_id = (select public.current_student_group())) end
            when 'submissions' then (select count(*) from public.submissions)
            when 'testResults' then (select count(*) from public.test_results)
            when 'tests' then (select count(*) from public.tests)
            when 'testQuestions' then (select count(*) from public.test_questions)
            when 'testKeys' then (select count(*) from public.test_question_keys)
            when 'materials' then (select count(*) from public.materials)
            when 'assignments' then (select count(*) from public.assignments)
            when 'studentPrivate' then (select count(*) from public.student_private)
            when 'inbox' then least(200, (select count(*) from public.inbox))
          end as b
        from (select public.cabinet_snapshot() as s) t,
             unnest(array['grades', 'attendance', 'students', 'teachers', 'groups', 'lessons', 'curriculum',
                          'submissions', 'testResults', 'tests', 'testQuestions', 'testKeys',
                          'materials', 'assignments', 'studentPrivate', 'inbox']) k
      ) x where x.a <> x.b
    $q$;
    r := pg_temp.val(stu, v);
    r2 := pg_temp.val(tea, v);
    v2 := pg_temp.val(adm, v);
    res := res || pg_temp.res('cabinet_snapshot = запросы к таблицам (студент — своя группа; преподаватель — свои группы; админ — всё)',
      r = 'ok' and r2 = 'ok' and v2 = 'ok', concat_ws(' · ', 'студент: ' || r, 'преподаватель: ' || r2, 'админ: ' || v2));
    r := pg_temp.val(stu, $q$select jsonb_array_length(public.cabinet_snapshot(array['grades']) -> 'grades')
      || '/' || (select count(*) from jsonb_object_keys(public.cabinet_snapshot(array['grades'])))$q$);
    res := res || pg_temp.res('cabinet_snapshot(p_keys): только запрошенные таблицы', r ~ '^[0-9]+/1$', r);

    -- -------------------------------------------------------------------------
    -- SECURITY DEFINER: всё, что открыто клиенту, — в списке и проверено
    -- -------------------------------------------------------------------------
    select string_agg(distinct p.proname, ', ') into v
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and p.prorettype <> 'trigger'::regtype
       and has_function_privilege('authenticated', p.oid, 'execute')
       and p.proname <> all (expected);
    select string_agg(e, ', ') into v2
      from unnest(expected) e
     where not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                          and p.proname = e and p.prosecdef
                          and has_function_privilege('authenticated', p.oid, 'execute'));
    res := res || pg_temp.res('SECURITY DEFINER: клиенту открыты только функции из списка раздела',
      v is null and v2 is null,
      concat_ws(' · ', 'новые без проверки: ' || v, 'нет в базе: ' || v2));

    r := pg_temp.run(tea3, format('select public.attendance_token(%L)', s1));
    res := res || pg_temp.res('attendance_token: чужая сессия — отказ', r like 'error:%', r);
    r := pg_temp.run(tea3, format('select public.close_attendance_session(%L)', s1));
    res := res || pg_temp.res('close_attendance_session: чужая сессия — отказ', r like 'error:%', r);
    r := pg_temp.run(tea3, format('select public.open_attendance_session(%L)', v_lesson1.id));
    res := res || pg_temp.res('open_attendance_session: чужая пара — «Пара не найдена»', r like 'error:%Пара не найдена%', r);
    q := s1 || '.1.' || repeat('0', 24);
    r := pg_temp.run(null, format('select public.claim_attendance_token(%L)', q));
    r2 := pg_temp.run(a1, format('select public.mark_attendance_qr(%L, null)', q));
    res := res || pg_temp.res('claim_attendance_token / mark_attendance_qr: поддельный токен чужой сессии — отказ',
      r like 'error:%' and r2 like 'error:%', r || ' · ' || r2);
    v := pg_temp.val(a1, 'select public.mark_attendance_code(''000000'')::text');
    select count(*) into n from public.attendance where institution_id = i3;
    res := res || pg_temp.res('mark_attendance_code: без открытой сессии своей группы — ошибка, отметки нет',
      (v like 'error:%' or v like '%"error"%') and n = 0, v);
    r := pg_temp.run(a1, format('select public.start_test(%L)', t1));
    r2 := pg_temp.run(a1, format('select public.submit_test(%L, ''{}''::jsonb)', t1));
    res := res || pg_temp.res('start_test / submit_test: чужой тест — «не найден»',
      r like 'error:%не найден%' and r2 like 'error:%', r || ' · ' || r2);
    v := pg_temp.val(a1, format('select public.test_attempt(%L)', t1));
    v2 := pg_temp.val(adm3, format('select count(*) from public.test_review(%L)', t1));
    res := res || pg_temp.res('test_attempt / test_review: чужой тест — пусто',
      v = 'null' and v2 = '0', v || ' · ' || v2);
    v := pg_temp.val(a1, format('select public.student_group(%L)', v_sid));
    v2 := pg_temp.val(tea3, format('select public.student_group(%L)', v_sid));
    res := res || pg_temp.res('student_group: чужой студент — null', v = 'null' and v2 = 'null', v || ' · ' || v2);
    v := pg_temp.val(tea3, format('select public.teaches_group(%L)', v_sgroup));
    v2 := pg_temp.val(tea3, format('select public.teaches_subject(%L, %L)', v_sgroup, v_lesson1.subject_id));
    res := res || pg_temp.res('teaches_group / teaches_subject: чужая группа — false',
      v = 'false' and v2 = 'false', v || ' · ' || v2);
    q := (select module_id::text from public.assignments where id = v_assignment1);
    v := concat_ws('/',
      pg_temp.val(a1, format('select public.module_visible(%L)', q)),
      pg_temp.val(tea3, format('select public.module_visible(%L)', q)),
      pg_temp.val(adm3, format('select public.module_visible(%L)', q)));
    v2 := pg_temp.val(a1, format('select count(*) from public.my_visible_modules() m where m = %L', q));
    res := res || pg_temp.res('module_visible / my_visible_modules: модуль другого учреждения — нет',
      q is not null and v = 'false/false/false' and v2 = '0', coalesce(v, 'нет модуля') || ' · ' || coalesce(v2, '-'));
    v := pg_temp.val(tea3, format('select public.file_institution(''materials'', %L)', v_inst || '/' || v_tid || '/x.pdf'));
    v2 := pg_temp.val(tea3, format('select public.file_institution(''submissions'', %L)',
      coalesce(v_assignment1::text, gen_random_uuid()::text) || '/' || v_sid || '/x.pdf'));
    r := pg_temp.val(tea, format('select public.file_institution(''materials'', %L)', v_inst || '/' || v_tid || '/x.pdf'));
    res := res || pg_temp.res('file_institution: про чужое учреждение — null (своё — да)',
      v = 'null' and v2 = 'null' and r = v_inst::text, concat_ws(' · ', v, v2, r));
    r := pg_temp.run(a1, format('select public.set_my_avatar(%L)', v_suid || '/' || gen_random_uuid() || '.jpg'));
    res := res || pg_temp.res('set_my_avatar: путь в папке чужого аккаунта — отказ', r like 'error:%Недопустимый путь%', r);
    -- Фото преподавателя (миграция 20261109120000_teacher_avatar)
    r := pg_temp.run(tea3, format('select public.set_my_teacher_avatar(%L)', v_suid || '/' || gen_random_uuid() || '.jpg'));
    r2 := pg_temp.run(tea3, format('select public.set_my_teacher_avatar(%L)', v_tuid || '/' || gen_random_uuid() || '.jpg'));
    res := res || pg_temp.res('set_my_teacher_avatar: путь в папке студента или другого преподавателя — отказ',
      r like 'error:%Недопустимый путь%' and r2 like 'error:%Недопустимый путь%', r || ' · ' || r2);
    r := pg_temp.run(a1, format('select public.set_my_teacher_avatar(%L)', u_a1 || '/' || gen_random_uuid() || '.jpg'));
    r2 := pg_temp.run(tea3, format('select public.set_my_avatar(%L)', u_tea3 || '/' || gen_random_uuid() || '.jpg'));
    res := res || pg_temp.res('фото профиля: студент не ставит фото преподавателя, преподаватель — фото студента',
      r like 'error:%только преподаватель%' and r2 like 'error:%только студент%', r || ' · ' || r2);
    r := pg_temp.run(tea3, format('insert into storage.objects (bucket_id, name) values (''avatars'', %L)',
      v_suid || '/' || gen_random_uuid() || '.jpg'));
    r2 := pg_temp.run(tea3, format('insert into storage.objects (bucket_id, name) values (''avatars'', %L)',
      v_tuid || '/' || gen_random_uuid() || '.jpg'));
    q := pg_temp.run(tea3, format('insert into storage.objects (bucket_id, name) values (''avatars'', %L)',
      u_tea3 || '/' || gen_random_uuid() || '.jpg'));
    res := res || pg_temp.res('Storage avatars: преподаватель не загружает в папку студента или другого преподавателя, в свою — может',
      r like 'error:%' and r2 like 'error:%' and q = 'ok:1', concat_ws(' · ', r, r2, q));
    perform pg_temp.login(tea3);
    v := public.set_my_teacher_avatar(u_tea3 || '/' || gen_random_uuid() || '.jpg');
    reset role;
    perform pg_temp.clear_claims();
    select count(*) filter (where id = 'SEC-T1' and avatar_path like u_tea3 || '/%'),
           count(*) filter (where id <> 'SEC-T1' and avatar_path is not null)
      into n, n2 from public.teachers;
    res := res || pg_temp.res('set_my_teacher_avatar: свой путь ставится, у остальных преподавателей фото не меняется',
      v = '' or v is null, 'old=' || coalesce(v, 'null'));
    res := res || pg_temp.res('set_my_teacher_avatar: изменена только своя запись', n = 1 and n2 = 0, n || ' · ' || n2);
    r := pg_temp.run(adm3, format('select public.import_schedule(%L::jsonb)',
      jsonb_build_object('delete', jsonb_build_array(v_lesson1.id))));
    select count(*) into n from public.lessons where id = v_lesson1.id;
    res := res || pg_temp.res('import_schedule: чужую пару не удалить', r like 'error:%' and n = 1, r);
    perform pg_temp.login(adm3);
    perform public.log_export('students', array[v_sid], 'xlsx');
    reset role;
    perform pg_temp.clear_claims();
    select string_agg(distinct institution_id::text, ',') into v
      from public.audit_log where actor_id = u_adm3 and action = 'EXPORT';
    res := res || pg_temp.res('log_export: запись — только в журнал своего учреждения', v = i3::text, v);
    v := pg_temp.val(adm3, 'select count(*) from public.announcement_stats()');
    res := res || pg_temp.res('announcement_stats: чужие объявления не считаются', v = '0', v);
    select count(*) into n from public.inbox where profile_id <> u_a1;
    perform pg_temp.login(a1);
    perform public.notify_deadlines();
    reset role;
    perform pg_temp.clear_claims();
    select count(*) into n2 from public.inbox where profile_id <> u_a1;
    res := res || pg_temp.res('notify_deadlines из клиента: только свои напоминания', n = n2, n || ' → ' || n2);
    r := pg_temp.run(a1, 'select public.save_push_subscription(''https://evil.example/push'', ''k'', ''a'', ''ua'')');
    res := res || pg_temp.res('save_push_subscription: адрес не push-сервиса — отказ', r like 'error:%', r);
    e_bad := null;
    foreach q in array dev_calls loop
      r := pg_temp.run(adm, format(q, v_inst, v_inst));
      r2 := pg_temp.run(tea3, format(q, v_inst, v_inst));
      if r not like 'error:%Нет доступа%' or r2 not like 'error:%Нет доступа%' then
        e_bad := concat_ws(' · ', e_bad, split_part(q, '(', 1) || ': ' || r || ' / ' || r2);
      end if;
    end loop;
    res := res || pg_temp.res('dev_*: админ и преподаватель — «Нет доступа» (42501)', e_bad is null, e_bad);

    -- -------------------------------------------------------------------------
    -- Временный пароль: пользователь отметку не снимет, сервер — да
    -- -------------------------------------------------------------------------
    update public.profiles set must_change_password = true where id = u_a1;
    r := pg_temp.run(a1, 'update public.profiles set must_change_password = false where id = auth.uid()');
    res := res || pg_temp.res('must_change_password: update профиля пользователем — отказ',
      r like 'error:%' or r = 'ok:0', r);
    begin
      perform pg_temp.login(a1);
      perform public.update_my_profile(null, '{"must_change_password": false}'::jsonb);
    exception when others then
      null;
    end;
    reset role;
    perform pg_temp.clear_claims();
    select must_change_password::text into v from public.profiles where id = u_a1;
    v2 := pg_temp.val(a1, 'select public.app_status() ->> ''must_change_password''');
    select count(*) into n from pg_proc where pronamespace = 'public'::regnamespace and proname = 'password_changed';
    res := res || pg_temp.res('must_change_password: update_my_profile не снимает, RPC password_changed нет, app_status видит',
      v = 'true' and v2 = 'true' and n = 0, format('флаг %s, app_status %s, password_changed %s', v, v2, n));
    update public.profiles set must_change_password = false where id = u_a1;
    select must_change_password::text into v from public.profiles where id = u_a1;
    res := res || pg_temp.res('must_change_password: снимает только сервер (секретный ключ, после смены пароля)', v = 'false', v);

    -- Язык интерфейса: свой — только set_my_locale, неизвестный — отказ
    r := pg_temp.run(a1, 'update public.profiles set locale = ''kk'' where id = auth.uid()');
    res := res || pg_temp.res('locale: напрямую не меняется', r like 'error:%' or r = 'ok:0', r);
    r := pg_temp.run(a1, 'select public.set_my_locale(''xx'')');
    res := res || pg_temp.res('locale: неизвестный язык — отказ', r like 'error:%', r);
    perform pg_temp.login(a1);
    perform public.set_my_locale('kk');
    reset role;
    perform pg_temp.clear_claims();
    select locale into v from public.profiles where id = u_a1;
    res := res || pg_temp.res('locale: set_my_locale меняет свой', v = 'kk', v);
    update public.profiles set locale = 'ru' where id = u_a1;

    -- Личный акцент: свой — только set_my_accent, неизвестный — отказ
    r := pg_temp.run(a1, 'update public.profiles set accent = ''mint'' where id = auth.uid()');
    res := res || pg_temp.res('accent: напрямую не меняется', r like 'error:%' or r = 'ok:0', r);
    r := pg_temp.run(a1, 'select public.set_my_accent(''#ff0000'')');
    res := res || pg_temp.res('accent: неизвестный пресет — отказ', r like 'error:%', r);
    perform pg_temp.login(a1);
    perform public.set_my_accent('mint');
    reset role;
    perform pg_temp.clear_claims();
    select accent into v from public.profiles where id = u_a1;
    res := res || pg_temp.res('accent: set_my_accent меняет свой', v = 'mint', v);
    perform pg_temp.login(a1);
    perform public.set_my_accent(null);
    reset role;
    perform pg_temp.clear_claims();
    select coalesce(accent, 'null') into v from public.profiles where id = u_a1;
    res := res || pg_temp.res('accent: null — снова акцент учреждения', v = 'null', v);
    -- Нейтральные оттенки (миграция 20261208120100): личный и учреждения
    perform pg_temp.login(a1);
    perform public.set_my_accent('black');
    reset role;
    perform pg_temp.clear_claims();
    select accent into v from public.profiles where id = u_a1;
    res := res || pg_temp.res('accent: Чёрный — личный акцент', v = 'black', v);
    update public.profiles set accent = null where id = u_a1;
    select accent into v from public.institution_settings
      where institution_id = (select institution_id from public.profiles where id = u_a1);
    begin
      update public.institution_settings set accent = 'black'
        where institution_id = (select institution_id from public.profiles where id = u_a1);
      res := res || pg_temp.res('accent: Чёрный — акцент учреждения', true, 'ok');
    exception when others then
      res := res || pg_temp.res('accent: Чёрный — акцент учреждения', false, sqlerrm);
    end;
    -- Серый и Белый убраны (миграция 20261209120000): ни личный, ни учреждения
    r := pg_temp.run(a1, 'select public.set_my_accent(''gray'')');
    res := res || pg_temp.res('accent: Серый — личный — отказ', r like 'error:%', r);
    r := pg_temp.run(a1, 'select public.set_my_accent(''white'')');
    res := res || pg_temp.res('accent: Белый — личный — отказ', r like 'error:%', r);
    begin
      update public.institution_settings set accent = 'white'
        where institution_id = (select institution_id from public.profiles where id = u_a1);
      res := res || pg_temp.res('accent: Белый у учреждения — отказ', false, 'ok');
    exception when others then
      res := res || pg_temp.res('accent: Белый у учреждения — отказ', true, sqlerrm);
    end;
    begin
      update public.institution_settings set accent = 'silver'
        where institution_id = (select institution_id from public.profiles where id = u_a1);
      res := res || pg_temp.res('accent: неизвестный у учреждения — отказ', false, 'ok');
    exception when others then
      res := res || pg_temp.res('accent: неизвестный у учреждения — отказ', true, sqlerrm);
    end;
    update public.institution_settings set accent = v
      where institution_id = (select institution_id from public.profiles where id = u_a1);

    -- Пользовательское соглашение: только accept_terms, только свой профиль,
    -- время — сервера; app_status отдаёт версию (миграция 20261119120000)
    r := pg_temp.run(a1, 'update public.profiles set terms_version = ''2026-11'' where id = auth.uid()');
    res := res || pg_temp.res('terms: напрямую не меняется', r like 'error:%' or r = 'ok:0', r);
    r := pg_temp.run(a1, 'select public.accept_terms('' '')');
    res := res || pg_temp.res('terms: пустая версия — отказ', r like 'error:%', r);
    r := pg_temp.run(null, 'select public.accept_terms(''2026-11'')');
    res := res || pg_temp.res('terms: без входа — отказ', r like 'error:%', r);
    update public.profiles set terms_version = null, terms_accepted_at = null where id in (u_a1, u_a2);
    perform pg_temp.login(a1);
    perform public.accept_terms('2026-11');
    reset role;
    perform pg_temp.clear_claims();
    select terms_version || '/' || (terms_accepted_at is not null)::text into v
      from public.profiles where id = u_a1;
    select coalesce(terms_version, 'null') into v2 from public.profiles where id = u_a2;
    r := pg_temp.val(a1, 'select public.app_status()->>''terms_version''');
    res := res || pg_temp.res('terms: accept_terms пишет свой профиль, чужой не трогает, app_status видит',
      v = '2026-11/true' and v2 = 'null' and r = '2026-11', v || ' · ' || v2 || ' · ' || r);
    update public.profiles set terms_version = null, terms_accepted_at = null where id = u_a1;

    -- -------------------------------------------------------------------------
    -- Журнал входов: только админ своего учреждения
    -- -------------------------------------------------------------------------
    insert into public.login_events (institution_id, profile_id, device)
    values (v_inst, (select id from auth.users where lower(email) = adm limit 1), 'sec-test 1'),
           (i3, u_adm3, 'sec-test 3');
    v := pg_temp.val(adm, 'select count(*) || ''/'' || string_agg(distinct institution_id::text, '','')
                             from public.login_events where device like ''sec-test%''');
    v2 := pg_temp.val(adm3, 'select count(*) || ''/'' || string_agg(distinct institution_id::text, '','')
                               from public.login_events where device like ''sec-test%''');
    res := res || pg_temp.res('login_events: админ видит только своё учреждение',
      v = '1/' || v_inst and v2 = '1/' || i3, v || ' · ' || v2);
    r := pg_temp.val(tea, 'select count(*) from public.login_events');
    r2 := pg_temp.val(stu, 'select count(*) from public.login_events');
    v := pg_temp.val(a1, 'select count(*) from public.login_events');
    v2 := case when dev is null then '0' else pg_temp.val(dev, 'select count(*) from public.login_events') end;
    res := res || pg_temp.res('login_events: преподаватель, студент и разработчик не видят',
      r = '0' and r2 = '0' and v = '0' and v2 = '0', concat_ws(' / ', r, r2, v, v2));
    r := pg_temp.run(adm, format('insert into public.login_events (profile_id, device) values (%L, ''x'')', v_suid));
    res := res || pg_temp.res('login_events: клиент не пишет (только сервер)', r like 'error:%', r);
    v := pg_temp.val_aal('aal1', adm, 'select count(*) from public.login_events');
    res := res || pg_temp.res('login_events: админ без 2FA (aal1) не видит', v = '0', v);

    -- -------------------------------------------------------------------------
    -- 2FA: aal1 у админа и разработчика — отказ, aal2 — проходит
    -- -------------------------------------------------------------------------
    v := pg_temp.val_aal('aal1', adm, 'select public.is_admin()');
    v2 := pg_temp.val_aal('aal2', adm, 'select public.is_admin()');
    res := res || pg_temp.res('2FA: is_admin() — false при aal1, true при aal2', v = 'false' and v2 = 'true', v || ' / ' || v2);
    r := pg_temp.val_aal('aal1', adm, 'select public.check_request()::text', '/rest/v1/students');
    r2 := pg_temp.val_aal('aal1', adm, 'select public.check_request()::text', '/rpc/app_status');
    v := pg_temp.val_aal('aal2', adm, 'select public.check_request()::text', '/rest/v1/students');
    res := res || pg_temp.res('2FA: check_request() админа при aal1 — PT401 (кроме /rpc/app_status), при aal2 — проходит',
      r like 'error:%двухфакторной%' and r2 not like 'error:%' and v not like 'error:%',
      concat_ws(' · ', r, r2, v));
    v := pg_temp.val_aal('aal1', adm, 'select (public.app_status() ->> ''mfa_required'') || ''/'' || (public.app_status() ->> ''mfa_ok'')');
    res := res || pg_temp.res('2FA: app_status() при aal1 — mfa_required true, mfa_ok false', v = 'true/false', v);
    v := pg_temp.val_aal('aal1', adm, 'select count(*) from public.students');
    v2 := pg_temp.val_aal('aal2', adm, 'select count(*) from public.students');
    res := res || pg_temp.res('2FA: данные админа (RLS) при aal1 закрыты, при aal2 — открыты',
      v = '0' and v2 <> '0' and v2 not like 'error:%', v || ' / ' || v2);
    r := pg_temp.val_aal('aal1', adm, format('select public.log_export(''students'', array[%L], ''xlsx'')::text', v_sid));
    r2 := pg_temp.val_aal('aal1', adm, 'select public.import_schedule(''{}''::jsonb)::text');
    v := pg_temp.val_aal('aal2', adm, format('select public.log_export(''students'', array[%L], ''xlsx'')::text', v_sid));
    res := res || pg_temp.res('2FA: админские RPC (log_export, import_schedule) при aal1 — отказ, при aal2 — проходят',
      r like 'error:%' and r2 like 'error:%' and v not like 'error:%', concat_ws(' · ', r, r2, v));
    if dev is null then
      res := res || pg_temp.res('2FA: разработчик при aal1 — 42501, при aal2 — проходит', null, 'нет профиля разработчика');
    else
      r := pg_temp.val_aal('aal1', dev, 'select count(*) from public.dev_institutions()');
      r2 := pg_temp.val_aal('aal1', dev, 'select public.check_request()::text', '/rpc/dev_institutions');
      v := pg_temp.val_aal('aal2', dev, 'select count(*) from public.dev_institutions()');
      res := res || pg_temp.res('2FA: разработчик при aal1 — 42501 и PT401, при aal2 — проходит',
        r like 'error:%Нет доступа%' and r2 like 'error:%двухфакторной%' and v ~ '^[0-9]+$',
        concat_ws(' · ', r, r2, v));
    end if;
    r := pg_temp.val_aal('aal1', tea, 'select public.check_request()::text', '/rest/v1/grades');
    begin
      insert into auth.mfa_factors (id, user_id, factor_type, status, created_at, updated_at)
      values (gen_random_uuid(), v_tuid, 'totp', 'verified', now(), now());
      r2 := pg_temp.val_aal('aal1', tea, 'select public.check_request()::text', '/rest/v1/grades');
      v := pg_temp.val_aal('aal2', tea, 'select public.check_request()::text', '/rest/v1/grades');
      res := res || pg_temp.res('2FA: преподаватель без фактора при aal1 — проходит; с подключённым — PT401, при aal2 — проходит',
        r not like 'error:%' and r2 like 'error:%двухфакторной%' and v not like 'error:%',
        concat_ws(' · ', r, r2, v));
    exception when others then
      res := res || pg_temp.res('2FA: преподаватель с подключённым фактором', null,
        'нельзя добавить фактор в auth.mfa_factors: ' || sqlerrm);
    end;

    -- -------------------------------------------------------------------------
    -- Лимит попыток входа (login_throttle_*, вызывает только сервер)
    -- -------------------------------------------------------------------------
    r := pg_temp.run(stu, 'select public.login_throttle_check(''a'', ''b'')');
    r2 := pg_temp.run(null, 'select public.login_throttle_record(''a'', ''b'', false)');
    v := pg_temp.run(stu, 'select count(*) from public.auth_login_attempts');
    res := res || pg_temp.res('login_throttle: клиенту (anon, authenticated) недоступны ни функции, ни таблица',
      r like 'error:%permission denied%' and r2 like 'error:%permission denied%' and v like 'error:%permission denied%',
      concat_ws(' · ', r, r2, v));
    for n in 1..4 loop
      perform public.login_throttle_record('sec-ip1', 'sec-pair1', false);
    end loop;
    v := public.login_throttle_check('sec-ip1', 'sec-pair1')::text;
    perform public.login_throttle_record('sec-ip1', 'sec-pair1', false);
    v2 := public.login_throttle_check('sec-ip1', 'sec-pair1')::text;
    res := res || pg_temp.res('login_throttle: 4 неудачи «IP + email» — вход открыт, 5-я — блок до 15 мин',
      v = '0' and v2::int between 1 and 900, v || ' → ' || v2);
    v := public.login_throttle_check('sec-ip1', 'sec-pair2')::text;
    v2 := public.login_throttle_check('sec-ip2', 'sec-pair1-ip2')::text;
    res := res || pg_temp.res('login_throttle: другой email с того же IP и тот же email с другого IP — не блокируются',
      v = '0' and v2 = '0', v || ' / ' || v2);
    for n in 1..30 loop
      perform public.login_throttle_record('sec-ip3', 'sec-pair3-' || n, false);
    end loop;
    v := public.login_throttle_check('sec-ip3', 'sec-pair3-new')::text;
    res := res || pg_temp.res('login_throttle: 30 неудач с IP — блок любого email с него', v::int between 1 and 900, v);
    perform public.login_throttle_record('sec-ip1', 'sec-pair1', true);
    v := public.login_throttle_check('sec-ip1', 'sec-pair1')::text;
    res := res || pg_temp.res('login_throttle: удачный вход сбрасывает счётчик пары', v = '0', v);

    -- -------------------------------------------------------------------------
    -- Лимиты ИИ (take_ai_quota): роль — из profiles, окна скользящие
    -- -------------------------------------------------------------------------
    insert into public.ai_rate_events (profile_id, feature, created_at)
    select u_a1, 'blink', now() - g.i * interval '1 minute' from generate_series(1, 29) g(i);
    v := pg_temp.val(a1, 'select public.take_ai_quota(''blink'') ->> ''ok''');
    insert into public.ai_rate_events (profile_id, feature, created_at) values (u_a1, 'blink', now() - interval '30 minutes 30 seconds');
    v2 := pg_temp.val(a1, 'select public.take_ai_quota(''blink'') ->> ''reason''');
    res := res || pg_temp.res('ИИ: студент — 30-й вопрос за час проходит, 31-й — отказ (hour)',
      v = 'true' and v2 = 'hour', v || ' / ' || v2);
    delete from public.ai_rate_events where profile_id = u_a1;
    insert into public.ai_rate_events (profile_id, feature, created_at)
    select u_a1, 'blink', now() - interval '2 hours' - g.i * interval '10 minutes' from generate_series(1, 99) g(i);
    v := pg_temp.val(a1, 'select public.take_ai_quota(''blink'') ->> ''ok''');
    insert into public.ai_rate_events (profile_id, feature, created_at) values (u_a1, 'blink', now() - interval '20 hours');
    v2 := pg_temp.val(a1, 'select public.take_ai_quota(''blink'') ->> ''reason''');
    res := res || pg_temp.res('ИИ: студент — 100-й вопрос за сутки проходит, 101-й — отказ (day)',
      v = 'true' and v2 = 'day', v || ' / ' || v2);
    delete from public.ai_rate_events where profile_id = u_a1;
    insert into public.ai_rate_events (profile_id, feature, created_at)
    select u_tea3, 'blink', now() - g.i * interval '50 seconds' from generate_series(1, 59) g(i);
    v := pg_temp.val(tea3, 'select public.take_ai_quota(''blink'') ->> ''ok''');
    insert into public.ai_rate_events (profile_id, feature, created_at) values (u_tea3, 'blink', now() - interval '59 minutes');
    v2 := pg_temp.val(tea3, 'select public.take_ai_quota(''blink'') ->> ''reason''');
    delete from public.ai_rate_events where profile_id = u_tea3;
    insert into public.ai_rate_events (profile_id, feature, created_at)
    select u_tea3, 'blink', now() - interval '2 hours' - g.i * interval '6 minutes' from generate_series(1, 200) g(i);
    r := pg_temp.val(tea3, 'select public.take_ai_quota(''blink'') ->> ''reason''');
    delete from public.ai_rate_events where profile_id = u_tea3;
    res := res || pg_temp.res('ИИ: преподаватель — 60 в час и 200 за сутки, дальше отказ',
      v = 'true' and v2 = 'hour' and r = 'day', concat_ws(' / ', v, v2, r));
    insert into public.ai_rate_events (profile_id, feature, created_at) values (u_a1, 'blink', now() - interval '1 second');
    v := pg_temp.val(a1, 'select public.take_ai_quota(''blink'') ->> ''reason''');
    delete from public.ai_rate_events where profile_id = u_a1;
    res := res || pg_temp.res('ИИ: чаще раза в 3 с — отказ (cooldown)', v = 'cooldown', v);
    r := pg_temp.run(a1, 'select public.take_ai_quota(''generate'')');
    r2 := case when dev is null then 'error: Нет доступа (нет разработчика)'
               else pg_temp.run(dev, 'select public.take_ai_quota(''blink'')') end;
    res := res || pg_temp.res('ИИ: генерация теста студенту и Blink разработчику — «Нет доступа»',
      r like 'error:%Нет доступа%' and r2 like 'error:%Нет доступа%', r || ' · ' || r2);
    r := pg_temp.run(a1, 'select count(*) from public.ai_rate_events');
    r2 := pg_temp.run(a1, format('insert into public.ai_rate_events (profile_id, feature) values (%L, ''blink'')', u_a1));
    v := pg_temp.run(a1, format('delete from public.ai_rate_events where profile_id = %L', u_a1));
    res := res || pg_temp.res('ИИ: счётчик лимита клиенту не читается и не меняется',
      r like 'error:%permission denied%' and r2 like 'error:%permission denied%' and v like 'error:%permission denied%',
      concat_ws(' · ', r, r2, v));

    -- -------------------------------------------------------------------------
    -- QR: окна по серверному времени, срок токена, пропуск, чужая группа
    -- -------------------------------------------------------------------------
    v_day := (now() at time zone 'Asia/Almaty')::date;
    if extract(isodow from v_day) = 7 then v_day := v_day - 1; end if;
    insert into public.lessons (institution_id, day, slot, group_id, subject_id, teacher_id, room_id, type, conflict_ack)
    values (i3, extract(isodow from v_day)::int - 1, 0, 'SEC-A', 'sec-subj', 'SEC-T1', 'SEC-101', 'lecture', true)
    returning id into v_lesson;
    v_start := public.lesson_starts_at(i3, v_day, 0::smallint);
    v_end := public.lesson_ends_at(i3, v_day, 0::smallint);

    perform pg_temp.set_clock(v_start - interval '11 minutes');
    r := pg_temp.run(tea3, format('select public.open_attendance_session(%L)', v_lesson));
    perform pg_temp.set_clock(v_end + interval '1 minute');
    r2 := pg_temp.run(tea3, format('select public.open_attendance_session(%L)', v_lesson));
    perform pg_temp.set_clock(v_start - interval '9 minutes');
    v := pg_temp.run(tea3, format('select public.open_attendance_session(%L)', v_lesson));
    res := res || pg_temp.res('QR: сессия открывается с −10 мин до конца пары (серверные часы): −11 мин и после конца — отказ, −9 мин — да',
      r like 'error:%ещё не началась%' and r2 like 'error:%закончилась%' and v = 'ok:1',
      concat_ws(' · ', r, r2, v));

    perform pg_temp.set_clock(v_start - interval '5 minutes');
    perform pg_temp.login(tea3);
    v_sess := (public.open_attendance_session(v_lesson) ->> 'id')::uuid;
    v_token := public.attendance_token(v_sess) ->> 'token';
    reset role;
    perform pg_temp.clear_claims();
    v_win := split_part(v_token, '.', 2)::bigint;

    r := pg_temp.run(b1, format('select public.mark_attendance_qr(%L, null)', v_token));
    res := res || pg_temp.res('QR: студент другой группы не отмечается', r like 'error:%не ваша группа%', r);
    r := pg_temp.run(a1, format('select public.mark_attendance_qr(%L, null)', pg_temp.qr_token(v_sess, v_win - 2)));
    r2 := pg_temp.run(a1, format('select public.mark_attendance_qr(%L, null)', pg_temp.qr_token(v_sess, v_win + 2)));
    res := res || pg_temp.res('QR: токен старше 10 с (окно −2) и из будущего — «QR устарел»',
      r like 'error:%QR устарел%' and r2 like 'error:%QR устарел%', r || ' · ' || r2);
    r := pg_temp.run(a1, format('select public.mark_attendance_qr(%L, null)',
      split_part(v_token, '.', 1) || '.' || v_win || '.' || repeat('0', 24)));
    res := res || pg_temp.res('QR: подпись подделана — «Неверный QR-код»', r like 'error:%Неверный QR-код%', r);

    q := pg_temp.qr_token(v_sess, v_win - 1);
    perform pg_temp.login(a1);
    v := public.mark_attendance_qr(q, null) ->> 'status';
    reset role;
    perform pg_temp.clear_claims();
    select marked_at into v_marked from public.attendance where institution_id = i3 and student_id = 'SEC-S1';
    perform pg_temp.set_clock(v_start - interval '4 minutes 50 seconds');
    q := pg_temp.qr_token(v_sess, v_win + 1);
    perform pg_temp.login(a1);
    v2 := public.mark_attendance_qr(q, null) ->> 'already';
    reset role;
    perform pg_temp.clear_claims();
    select count(*) || '/' || (max(marked_at) = v_marked) into r
      from public.attendance where institution_id = i3 and student_id = 'SEC-S1';
    res := res || pg_temp.res('QR: токен 5–10 с назад принимается; повторный скан — та же отметка (already), вторую строку не создать',
      v = 'present' and v2 = 'true' and r = '1/true', concat_ws(' · ', v, v2, r));

    perform pg_temp.set_clock(v_start - interval '5 minutes');
    perform pg_temp.login(null);
    v_claim := public.claim_attendance_token(v_token);
    v_claim2 := public.claim_attendance_token(v_token);
    v_claim3 := public.claim_attendance_token(v_token);
    reset role;
    perform pg_temp.clear_claims();
    -- Пропуск отмечает и с истёкшим токеном (студент входил), но только один раз
    perform pg_temp.set_clock(v_start - interval '3 minutes');
    perform pg_temp.login(a2);
    v := public.mark_attendance_qr('x', v_claim) ->> 'status';
    reset role;
    perform pg_temp.clear_claims();
    r := pg_temp.run(a3, format('select public.mark_attendance_qr(''x'', %L)', v_claim));
    res := res || pg_temp.res('QR: пропуск отмечает после входа, но один раз — второму студенту «QR устарел»',
      v = 'present' and r like 'error:%QR устарел%', v || ' · ' || r);
    update public.attendance_claims set created_at = public.attendance_now() - interval '3 minutes 1 second'
     where id = v_claim2;
    update public.attendance_claims set created_at = public.attendance_now() - interval '2 minutes 50 seconds'
     where id = v_claim3;
    r := pg_temp.run(a4, format('select public.mark_attendance_qr(''x'', %L)', v_claim2));
    v := pg_temp.val(a4, format('select public.mark_attendance_qr(''x'', %L) ->> ''status''', v_claim3));
    res := res || pg_temp.res('QR: пропуск живёт 3 мин — через 2:50 отмечает, через 3:01 «QR устарел»',
      r like 'error:%QR устарел%' and v in ('present', 'late'), r || ' · ' || v);

    perform pg_temp.set_clock(v_end + interval '10 seconds');
    r := pg_temp.run(a4, format('select public.mark_attendance_qr(%L, null)',
      pg_temp.qr_token(v_sess, floor(extract(epoch from v_end + interval '10 seconds') / 5)::bigint)));
    res := res || pg_temp.res('QR: после конца пары — отказ даже по свежему токену',
      r like 'error:%закончилась%' or r like 'error:%закрыта%' or r like 'error:%завершен%', r);

    -- -------------------------------------------------------------------------
    -- Перемешивание теста: у каждого свой порядок, у одного — стабильный
    -- -------------------------------------------------------------------------
    insert into public.tests (institution_id, title, subject_id, group_id, teacher_id, time_limit_min, status, started_at)
    values (i3, 'rls-test security shuffle', 'sec-subj', 'SEC-A', 'SEC-T1', 30, 'active', now())
    returning id into v_test;
    insert into public.test_questions (institution_id, test_id, position, text, options)
    select i3, v_test, g.i, 'Вопрос ' || g.i, '["A", "B", "C", "D"]'::jsonb from generate_series(1, 6) g(i);
    perform pg_temp.login(a1);
    o1 := public.start_test(v_test) -> 'order';
    o1b := public.start_test(v_test) -> 'order';
    o1c := public.test_attempt(v_test) -> 'order';
    reset role;
    perform pg_temp.clear_claims();
    perform pg_temp.login(a2);
    o2 := public.start_test(v_test) -> 'order';
    reset role;
    perform pg_temp.clear_claims();
    select count(*) into n from jsonb_array_elements(o1) e where jsonb_array_length(e -> 'o') = 4;
    res := res || pg_temp.res('Тест: порядок студента стабилен (повторный start_test и test_attempt — тот же)',
      o1 = o1b and o1 = o1c and n = 6, format('вопросов %s', n));
    res := res || pg_temp.res('Тест: у двух студентов разный порядок (6 вопросов × 4 варианта)',
      o1 is distinct from o2 and o2 is not null, null);

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();
  perform set_config('blk.test_aal', '', false);
  perform set_config('request.path', '', false);

  perform pg_temp.check('security', 'сценарии выполнились без ошибок', e_err is null, e_err);
  for x in select * from jsonb_array_elements(res) loop
    perform pg_temp.check('security', x ->> 0, (x ->> 1)::boolean, x ->> 2);
  end loop;
end;
$$;

-- =============================================================================
-- Основа обучения (миграция 20261110120000_student_funding): студент видит
-- только свою и не меняет её; преподаватель не видит ничью (и студентов своих
-- групп); админ видит и меняет; импорт студентов пишет основу; журнал — строка
-- с record_id = student_id. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  v_inst uuid;
  v_sid text;
  v_sgroup text;
  v_tid text;
  v_other text;  -- студент группы преподавателя (не тестовый)
  f_stu_own text;
  f_stu_other text;
  f_stu_update text;
  f_stu_insert text;
  f_stu_delete text;
  f_tea_all text;
  f_tea_other text;
  f_tea_write text;
  f_adm_all text;
  f_adm_write text;
  f_adm_bad text;
  f_anon text;
  f_audit int;
  f_import jsonb;
  f_imported text;
  e_err text;
begin
  select s.id, s.group_id, s.institution_id into v_sid, v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id into v_tid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_sid is null or v_tid is null or adm is null then
    perform pg_temp.check('funding', 'основа обучения', null, 'нет тестовых аккаунтов — см. setup');
    return;
  end if;
  select s.id into v_other from public.students s
   where s.institution_id = v_inst and s.id <> v_sid and s.archived_at is null
     and s.group_id in (select l.group_id from public.lessons l
                         where l.institution_id = v_inst and l.teacher_id = v_tid)
   order by (s.group_id = v_sgroup) desc, s.id limit 1;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    -- Тестовый преподаватель — не куратор (права куратора — раздел curator)
    update public.groups g set curator_id = null
      from public.teachers t join auth.users u on u.id = t.profile_id
     where lower(u.email) = tea and t.institution_id = g.institution_id
       and g.institution_id = v_inst and g.curator_id = t.id;
    perform set_config('blk.institution', v_inst::text, true);
    delete from public.student_funding where institution_id = v_inst and student_id in (v_sid, v_other);
    insert into public.student_funding (institution_id, student_id, funding)
    values (v_inst, v_sid, 'grant'), (v_inst, v_other, 'paid');

    f_stu_own := pg_temp.val(stu, 'select string_agg(student_id || '':'' || funding, '','') from public.student_funding');
    f_stu_other := pg_temp.val(stu, format(
      'select count(*) from public.student_funding where student_id = %L', v_other));
    f_stu_update := pg_temp.run(stu, format(
      'update public.student_funding set funding = ''paid'' where student_id = %L', v_sid));
    f_stu_insert := pg_temp.run(stu, format(
      'insert into public.student_funding (student_id, funding) values (%L, ''grant'')
       on conflict (institution_id, student_id) do update set funding = excluded.funding', v_other));
    f_stu_delete := pg_temp.run(stu, format(
      'delete from public.student_funding where student_id = %L', v_sid));
    f_tea_all := pg_temp.val(tea, 'select count(*) from public.student_funding');
    f_tea_other := pg_temp.val(tea, format(
      'select count(*) from public.student_funding where student_id = %L', v_other));
    f_tea_write := pg_temp.run(tea, format(
      'update public.student_funding set funding = ''grant'' where student_id = %L', v_other));
    f_adm_all := pg_temp.val(adm, format(
      'select count(*) from public.student_funding where student_id in (%L, %L)', v_sid, v_other));
    f_adm_write := pg_temp.run(adm, format(
      'update public.student_funding set funding = ''paid'' where student_id = %L', v_sid));
    f_adm_bad := pg_temp.run(adm, format(
      'update public.student_funding set funding = ''free'' where student_id = %L', v_sid));
    f_anon := pg_temp.run(null, 'select * from public.student_funding');

    -- Изменение админа — в журнал (record_id = student_id); импорт с основой
    perform pg_temp.login(adm);
    update public.student_funding set funding = 'paid' where student_id = v_sid;
    f_import := public.import_students('[]'::jsonb, jsonb_build_array(jsonb_build_object(
      'row', 2, 'id', 'RLS-FUND-1', 'full_name', 'Тест Основа', 'email', 'rls-fund-1@example.com',
      'group_id', v_sgroup, 'status', 'active', 'funding', 'paid')));
    reset role;
    perform pg_temp.clear_claims();
    select count(*) into f_audit from public.audit_log
     where table_name = 'student_funding' and record_id = v_sid and action = 'UPDATE'
       and new_data ->> 'funding' = 'paid';
    select funding into f_imported from public.student_funding
     where institution_id = v_inst and student_id = 'RLS-FUND-1';
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('funding', 'сценарии выполнились без ошибок', e_err is null, e_err);
  perform pg_temp.check('funding', 'студент видит только свою основу обучения',
    f_stu_own = v_sid || ':grant', f_stu_own);
  perform pg_temp.check('funding', 'студент не видит основу другого студента',
    f_stu_other = '0', coalesce(v_other, 'другого студента нет') || ' · ' || f_stu_other);
  perform pg_temp.check('funding', 'студент не меняет свою основу', pg_temp.denied(f_stu_update), f_stu_update);
  perform pg_temp.check('funding', 'студент не записывает основу (ни себе, ни другому)', pg_temp.denied(f_stu_insert), f_stu_insert);
  perform pg_temp.check('funding', 'студент не удаляет свою основу', pg_temp.denied(f_stu_delete), f_stu_delete);
  perform pg_temp.check('funding', 'преподаватель не видит основу обучения (ничью)', f_tea_all = '0', f_tea_all);
  perform pg_temp.check('funding', 'преподаватель не видит основу студента своей группы', f_tea_other = '0', f_tea_other);
  perform pg_temp.check('funding', 'преподаватель не меняет основу', pg_temp.denied(f_tea_write), f_tea_write);
  perform pg_temp.check('funding', 'admin видит основу студентов', f_adm_all = '2', f_adm_all);
  perform pg_temp.check('funding', 'admin меняет основу', f_adm_write = 'ok:1', f_adm_write);
  perform pg_temp.check('funding', 'значение вне grant / paid база не принимает',
    f_adm_bad like 'error:%student_funding_value%', f_adm_bad);
  perform pg_temp.check('funding', 'anon: нет доступа', f_anon like 'error:%permission denied%', f_anon);
  perform pg_temp.check('funding', 'изменение основы — в журнале (record_id = student_id)', f_audit = 1, f_audit::text);
  perform pg_temp.check('funding', 'импорт студентов записывает основу обучения',
    f_imported = 'paid', coalesce(f_imported, 'нет') || ' · ' || coalesce(f_import::text, ''));
end;
$$;

-- =============================================================================
-- Форма контроля в учебном плане (миграция 20261110120100_curriculum_control):
-- студент читает план своей группы с формой (ИУП), но не меняет её;
-- преподаватель — тоже; админ задаёт и снимает; значение вне списка база не
-- принимает. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  v_inst uuid;
  v_sgroup text;
  v_item uuid;
  v_other uuid;  -- строка плана другой группы (форма ставится и ей)
  c_stu_read text;
  c_stu_write text;
  c_tea_write text;
  c_adm_write text;
  c_adm_clear text;
  c_adm_bad text;
  e_err text;
begin
  select s.group_id, s.institution_id into v_sgroup, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select id into v_item from public.curriculum
   where institution_id = v_inst and group_id = v_sgroup order by semester, subject_id limit 1;
  select id into v_other from public.curriculum
   where institution_id = v_inst and group_id <> v_sgroup order by group_id, semester limit 1;
  if v_sgroup is null or adm is null or v_item is null then
    perform pg_temp.check('curriculum', 'форма контроля', null, 'нет тестовых аккаунтов или плана группы — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    update public.curriculum set control = 'diff_credit' where id in (v_item, v_other);

    c_stu_read := pg_temp.val(stu, format('select control from public.curriculum where id = %L', v_item));
    c_stu_write := pg_temp.run(stu, format('update public.curriculum set control = ''exam'' where id = %L', v_item));
    c_tea_write := pg_temp.run(tea, format('update public.curriculum set control = ''exam'' where id = %L', v_item));
    c_adm_write := pg_temp.run(adm, format('update public.curriculum set control = ''coursework'' where id = %L', v_item));
    c_adm_clear := pg_temp.run(adm, format('update public.curriculum set control = null where id = %L', v_item));
    c_adm_bad := pg_temp.run(adm, format('update public.curriculum set control = ''oral'' where id = %L', v_item));
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('curriculum', 'сценарии выполнились без ошибок', e_err is null, e_err);
  perform pg_temp.check('curriculum', 'студент видит форму контроля в плане своей группы', c_stu_read = 'diff_credit', c_stu_read);
  perform pg_temp.check('curriculum', 'студент не меняет форму контроля', pg_temp.denied(c_stu_write), c_stu_write);
  perform pg_temp.check('curriculum', 'преподаватель не меняет форму контроля', pg_temp.denied(c_tea_write), c_tea_write);
  perform pg_temp.check('curriculum', 'admin задаёт форму контроля', c_adm_write = 'ok:1', c_adm_write);
  perform pg_temp.check('curriculum', 'admin снимает форму контроля (null)', c_adm_clear = 'ok:1', c_adm_clear);
  perform pg_temp.check('curriculum', 'форму вне списка база не принимает',
    c_adm_bad like 'error:%curriculum_control_value%', c_adm_bad);
end;
$$;

-- =============================================================================
-- Тип теста (миграция 20261110120200_test_kind): меняет только автор — не
-- другой преподаватель того же учреждения, не студент и не админ; значение вне
-- списка база не принимает; студент видит тип теста своей группы; у старых
-- тестов — regular. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  tea2 constant text := 'rls-kind.teacher@example.com';
  u_tea2 constant uuid := 'b1a5e000-0000-4000-8000-00000000c1d2';
  adm text;
  v_inst uuid;
  v_tid text;
  v_tid2 text;
  v_sgroup text;
  v_test uuid;
  k_default text;
  k_author text;
  k_bad text;
  k_other text;
  k_student text;
  k_admin text;
  k_stu_read text;
  k_after text;
  v_in_group boolean;
  e_err text;
begin
  select t.id, t.institution_id into v_tid, v_inst
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select s.group_id into v_sgroup
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu and s.institution_id = v_inst;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  -- Тест автора в группе студента (иначе — любой тест автора)
  select id into v_test from public.tests
   where institution_id = v_inst and teacher_id = v_tid and status <> 'draft'
   order by (group_id = v_sgroup) desc, created_at desc limit 1;
  select group_id = v_sgroup into v_in_group from public.tests where id = v_test;
  -- Второй преподаватель того же учреждения без аккаунта — привяжем временно
  select id into v_tid2 from public.teachers
   where institution_id = v_inst and id <> v_tid and profile_id is null and archived_at is null
   order by id limit 1;
  if v_tid is null or adm is null or v_test is null or v_tid2 is null then
    perform pg_temp.check('test_kind', 'тип теста', null, 'нет тестовых аккаунтов, теста автора или второго преподавателя — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    select kind into k_default from public.tests where id = v_test;
    insert into auth.users (id, email) values (u_tea2, tea2);
    update public.profiles set institution_id = v_inst, role = 'teacher' where id = u_tea2;
    update public.teachers set profile_id = u_tea2 where institution_id = v_inst and id = v_tid2;
    update public.tests set kind = 'rk2' where id = v_test;

    k_author := pg_temp.run(tea, format('update public.tests set kind = ''exam'' where id = %L', v_test));
    k_bad := pg_temp.run(tea, format('update public.tests set kind = ''quiz'' where id = %L', v_test));
    k_other := pg_temp.run(tea2, format('update public.tests set kind = ''session'' where id = %L', v_test));
    k_student := pg_temp.run(stu, format('update public.tests set kind = ''session'' where id = %L', v_test));
    k_admin := pg_temp.run(adm, format('update public.tests set kind = ''session'' where id = %L', v_test));
    k_stu_read := pg_temp.val(stu, format('select kind from public.tests where id = %L', v_test));
    select kind into k_after from public.tests where id = v_test;
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then e_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('test_kind', 'сценарии выполнились без ошибок', e_err is null, e_err);
  perform pg_temp.check('test_kind', 'у существующих тестов тип по умолчанию — regular',
    k_default in ('regular', 'rk1', 'rk2', 'exam', 'session'), k_default);
  perform pg_temp.check('test_kind', 'автор меняет тип своего теста', k_author = 'ok:1', k_author);
  perform pg_temp.check('test_kind', 'значение вне списка база не принимает',
    k_bad like 'error:%tests_kind_value%', k_bad);
  perform pg_temp.check('test_kind', 'другой преподаватель учреждения не меняет тип чужого теста',
    pg_temp.denied(k_other), k_other);
  perform pg_temp.check('test_kind', 'студент не меняет тип теста', pg_temp.denied(k_student), k_student);
  perform pg_temp.check('test_kind', 'админ не меняет тип теста (только автор)',
    k_admin like 'error:%Тип теста меняет только автор%', k_admin);
  perform pg_temp.check('test_kind', 'студент видит тип теста своей группы',
    case when v_in_group then k_stu_read = 'rk2' end, coalesce(k_stu_read, 'тест не в группе студента'));
  perform pg_temp.check('test_kind', 'после запретов тип не изменился (rk2)', k_after = 'rk2', k_after);
end;
$$;

-- =============================================================================
-- Справки (миграции 20261111120000_group_study_form, 20261111120100_certificates):
-- студент видит только свои и создаёт только себе (номер, код и данные ставит
-- база); преподаватель не видит ничего; не больше 10 в день; без шаблона —
-- «не настроены»; в данных справки нет ИИН; аннулирует только админ — только
-- статус и с причиной, в журнал; проверка по коду — только секретным ключом и
-- только учреждение, номер, дата, ФИО с маской и статус; лимит частоты;
-- Storage: печать — только админ своего учреждения, PDF — только владелец
-- справки и админ. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  v_inst uuid;
  v_sid text;
  v_other text;
  v_iin text;
  v_today int;
  v_cert public.certificates;
  v_other_cert public.certificates;
  v_verify jsonb;
  v_unknown jsonb;
  v_limit20 jsonb;
  v_limit21 jsonb;
  v_after_revoke text;
  c_err text;
  c_not_configured text;
  c_stu_own text;
  c_stu_other text;
  c_stu_for_other text;
  c_stu_issue text;
  c_stu_number text;
  c_stu_forge text;
  c_fields text;
  c_hash_change text;
  c_limit_ok text;
  c_limit_over text;
  c_tea_read text;
  c_tea_tpl text;
  c_tea_issue text;
  c_tea_revoke text;
  c_stu_tpl text;
  c_stu_configured text;
  c_tpl_unknown text;
  c_tpl_foreign_stamp text;
  c_adm_issue text;
  c_adm_edit text;
  c_stu_revoke text;
  c_adm_noreason text;
  c_stu_delete text;
  c_adm_delete text;
  c_verify_anon text;
  c_verify_stu text;
  c_pdf_own text;
  c_pdf_other text;
  c_pdf_upload text;
  c_asset_adm text;
  c_asset_foreign text;
  c_asset_stu text;
  c_adm_revoke text;
  c_revoked_by boolean;
  c_audit int;
  c_adm_again text;
  c_export_adm text;
  c_export_tea text;
begin
  select s.id, s.institution_id into v_sid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select id into v_other from public.students
   where institution_id = v_inst and id <> v_sid and status = 'active' and archived_at is null
   order by id limit 1;
  if v_sid is null or adm is null or v_other is null then
    perform pg_temp.check('certificates', 'справки', null, 'нет тестовых аккаунтов или второго студента — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    -- Тестовый преподаватель — не куратор (права куратора — раздел curator)
    update public.groups g set curator_id = null
      from public.teachers t join auth.users u on u.id = t.profile_id
     where lower(u.email) = tea and t.institution_id = g.institution_id
       and g.institution_id = v_inst and g.curator_id = t.id;
    update public.students set status = 'active', archived_at = null
     where institution_id = v_inst and id = v_sid;
    -- ИИН студента — проверить, что в справку он не попадает
    insert into public.student_private (institution_id, student_id, iin)
    values (v_inst, v_sid, '990101300009')
    on conflict (institution_id, student_id) do nothing;
    select iin into v_iin from public.student_private where institution_id = v_inst and student_id = v_sid;

    -- Без шаблона — «не настроены»
    delete from public.certificate_templates where institution_id = v_inst;
    c_not_configured := pg_temp.run(stu, format(
      'insert into public.certificates (student_id) values (%L)', v_sid));
    insert into public.certificate_templates (institution_id, body, signer_name, signer_position)
    values (v_inst, 'Настоящая справка выдана {ФИО} ({группа}, {курс} курс, {форма обучения}, {основа обучения}).',
            'Иванов И. И.', 'Директор');

    -- Справка студента и справка другого студента (как от сервера) с файлами
    insert into public.certificates (institution_id, student_id) values (v_inst, v_sid) returning * into v_cert;
    insert into public.certificates (institution_id, student_id) values (v_inst, v_other) returning * into v_other_cert;
    update public.certificates
       set storage_path = v_inst || '/' || id || '.pdf', size_bytes = 1000, pdf_sha256 = repeat('a', 64)
     where id in (v_cert.id, v_other_cert.id);
    insert into storage.objects (bucket_id, name) values
      ('certificates', v_inst || '/' || v_cert.id || '.pdf'),
      ('certificates', v_inst || '/' || v_other_cert.id || '.pdf');
    begin
      update public.certificates set pdf_sha256 = repeat('b', 64) where id = v_cert.id;
      c_hash_change := 'изменён';
    exception when others then
      c_hash_change := 'error: ' || sqlerrm;
    end;
    c_fields := v_cert.fields::text;

    -- Студент: свои — да, чужие — нет, за другого — нет
    c_stu_own := pg_temp.val(stu, format('select count(*) from public.certificates where id = %L', v_cert.id));
    c_stu_other := pg_temp.val(stu, format('select count(*) from public.certificates where student_id <> %L', v_sid));
    c_stu_for_other := pg_temp.run(stu, format(
      'insert into public.certificates (student_id) values (%L)', v_other));
    c_stu_issue := pg_temp.run(stu, format(
      'insert into public.certificates (student_id) values (%L)', v_sid));
    c_stu_number := pg_temp.val(stu, format(
      'with c as (insert into public.certificates (student_id) values (%L) returning number, code, status, pdf_sha256)
       select number || ''|'' || code || ''|'' || status || ''|'' || coalesce(pdf_sha256, ''-'') from c', v_sid));
    -- Номер, код, ФИО и хэш студент не подставит
    c_stu_forge := pg_temp.val(stu, format(
      'with c as (insert into public.certificates (student_id, number, year, seq, code, status, pdf_sha256, student_name, fields, template)
                  values (%L, ''2000/000001'', 2000, 1, ''AAAAAAAAAAAAAAAAAAAA'', ''valid'', %L, ''Другое Имя'', ''{}'', ''x'')
                  returning number, code, student_name, pdf_sha256)
       select (number <> ''2000/000001'' and code <> ''AAAAAAAAAAAAAAAAAAAA''
               and student_name <> ''Другое Имя'' and pdf_sha256 is null)::text from c', v_sid, repeat('c', 64)));

    -- Лимит 10 в день — с уже выданными сегодня
    select count(*) into v_today from public.certificates
     where institution_id = v_inst and student_id = v_sid
       and issued_at >= ((now() at time zone 'Asia/Almaty')::date::timestamp at time zone 'Asia/Almaty');
    c_limit_ok := pg_temp.run(stu, format(
      'insert into public.certificates (student_id) select %L from generate_series(1, %s)', v_sid, greatest(10 - v_today, 0)));
    c_limit_over := pg_temp.run(stu, format(
      'insert into public.certificates (student_id) select %L from generate_series(1, %s)', v_sid, greatest(10 - v_today, 0) + 1));

    -- Преподаватель — ничего
    c_tea_read := pg_temp.val(tea, 'select count(*) from public.certificates');
    c_tea_tpl := pg_temp.val(tea, 'select count(*) from public.certificate_templates');
    c_tea_issue := pg_temp.run(tea, format('insert into public.certificates (student_id) values (%L)', v_sid));
    c_tea_revoke := pg_temp.run(tea, format(
      'update public.certificates set status = ''revoked'', revoke_reason = ''rls-test'' where id = %L', v_cert.id));

    -- Шаблон студенту не виден, но «настроены» — да; неизвестное поле и чужая печать — нет
    c_stu_tpl := pg_temp.val(stu, 'select count(*) from public.certificate_templates');
    c_stu_configured := pg_temp.val(stu, 'select public.certificates_configured()');
    c_tpl_unknown := pg_temp.run(adm, 'update public.certificate_templates set body = ''Справка {ФИО}, ИИН {ИИН}''');
    c_tpl_foreign_stamp := pg_temp.run(adm, format(
      'update public.certificate_templates set stamp_path = %L', gen_random_uuid() || '/stamp.png'));

    -- Админ: не выдаёт, не правит; студент и без причины — не аннулируют; удалить — никто
    c_adm_issue := pg_temp.run(adm, format('insert into public.certificates (student_id) values (%L)', v_sid));
    c_adm_edit := pg_temp.run(adm, format(
      'update public.certificates set student_name = ''Другое Имя'' where id = %L', v_cert.id));
    c_stu_revoke := pg_temp.run(stu, format(
      'update public.certificates set status = ''revoked'', revoke_reason = ''rls-test'' where id = %L', v_cert.id));
    c_adm_noreason := pg_temp.run(adm, format(
      'update public.certificates set status = ''revoked'' where id = %L', v_cert.id));
    c_stu_delete := pg_temp.run(stu, format('delete from public.certificates where id = %L', v_cert.id));
    c_adm_delete := pg_temp.run(adm, format('delete from public.certificates where id = %L', v_cert.id));

    -- Выгрузка журнала справок — в audit_log, только админу
    c_export_adm := pg_temp.run(adm, format(
      'select public.log_export(''certificates'', array[%L])', v_cert.id));
    c_export_tea := pg_temp.run(tea, format(
      'select public.log_export(''certificates'', array[%L])', v_cert.id));

    -- Проверка подлинности: только секретным ключом, только разрешённые поля, лимит
    c_verify_anon := pg_temp.run(null, format('select public.verify_certificate(%L, ''k'')', v_cert.code));
    c_verify_stu := pg_temp.run(stu, format('select public.verify_certificate(%L, ''k'')', v_cert.code));
    v_verify := public.verify_certificate(lower(v_cert.code), 'rls-test-key');
    v_unknown := public.verify_certificate('ZZZZZZZZZZZZZZZZZZZZ', 'rls-test-key');
    for i in 1..20 loop
      v_limit20 := public.verify_certificate(v_cert.code, 'rls-test-limit');
    end loop;
    v_limit21 := public.verify_certificate(v_cert.code, 'rls-test-limit');

    -- Storage
    c_pdf_own := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''certificates'' and name = %L', v_inst || '/' || v_cert.id || '.pdf'));
    c_pdf_other := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''certificates'' and name = %L', v_inst || '/' || v_other_cert.id || '.pdf'));
    c_pdf_upload := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name) values (''certificates'', %L)', v_inst || '/forged.pdf'));
    c_asset_adm := pg_temp.run(adm, format(
      'insert into storage.objects (bucket_id, name) values (''certificate-assets'', %L)', v_inst || '/stamp.png'));
    c_asset_foreign := pg_temp.run(adm, format(
      'insert into storage.objects (bucket_id, name) values (''certificate-assets'', %L)', gen_random_uuid() || '/stamp.png'));
    c_asset_stu := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name) values (''certificate-assets'', %L)', v_inst || '/stamp2.png'));

    -- Аннулирование: run — с откатом, затем по-настоящему (журнал, повтор, проверка)
    c_adm_revoke := pg_temp.run(adm, format(
      'update public.certificates set status = ''revoked'', revoke_reason = ''Выдана по ошибке'' where id = %L', v_cert.id));
    perform pg_temp.login(adm);
    update public.certificates set status = 'revoked', revoke_reason = 'Выдана по ошибке' where id = v_cert.id;
    reset role;
    perform pg_temp.clear_claims();
    select revoked_by is not null and revoked_at is not null into c_revoked_by
      from public.certificates where id = v_cert.id;
    select count(*) into c_audit from public.audit_log
     where table_name = 'certificates' and record_id = v_cert.id::text and action = 'UPDATE'
       and new_data ->> 'status' = 'revoked';
    c_adm_again := pg_temp.run(adm, format(
      'update public.certificates set status = ''revoked'', revoke_reason = ''ещё раз'' where id = %L', v_cert.id));
    v_after_revoke := public.verify_certificate(v_cert.code, 'rls-test-key2') ->> 'status';
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then c_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('certificates', 'сценарии выполнились без ошибок', c_err is null, c_err);
  perform pg_temp.check('certificates', 'без шаблона — «Справки пока не настроены учебной частью»',
    c_not_configured like 'error:%не настроены%', c_not_configured);
  perform pg_temp.check('certificates', 'студент видит свою справку', c_stu_own = '1', c_stu_own);
  perform pg_temp.check('certificates', 'студент не видит чужие справки', c_stu_other = '0', c_stu_other);
  perform pg_temp.check('certificates', 'студент не создаёт справку за другого', pg_temp.denied(c_stu_for_other), c_stu_for_other);
  perform pg_temp.check('certificates', 'студент создаёт справку себе', c_stu_issue = 'ok:1', c_stu_issue);
  perform pg_temp.check('certificates', 'номер — ГГГГ/NNNNNN, код — 20 символов, действительна, хэша пока нет',
    c_stu_number ~ '^[0-9]{4}/[0-9]{6}\|[2-9A-HJ-NP-Z]{20}\|valid\|-$', c_stu_number);
  perform pg_temp.check('certificates', 'номер, код, ФИО и хэш студент не подставит', c_stu_forge = 'true', c_stu_forge);
  perform pg_temp.check('certificates', 'в данных справки нет ИИН',
    c_fields is not null and strpos(c_fields, coalesce(v_iin, '990101300009')) = 0
      and c_fields not like '%iin%', c_fields);
  perform pg_temp.check('certificates', 'хэш PDF выданной справки не меняется', c_hash_change like 'error:%не меняются%', c_hash_change);
  perform pg_temp.check('certificates', 'лимит: до 10 справок в день — можно', c_limit_ok ~ '^ok:[0-9]+$', c_limit_ok);
  perform pg_temp.check('certificates', 'лимит: 11-я за день — нет', c_limit_over like 'error:%Не больше 10 справок в день%', c_limit_over);
  perform pg_temp.check('certificates', 'преподаватель не видит справок', c_tea_read = '0', c_tea_read);
  perform pg_temp.check('certificates', 'преподаватель не видит шаблон', c_tea_tpl = '0', c_tea_tpl);
  perform pg_temp.check('certificates', 'преподаватель не выдаёт справку', pg_temp.denied(c_tea_issue), c_tea_issue);
  perform pg_temp.check('certificates', 'преподаватель не аннулирует', pg_temp.denied(c_tea_revoke), c_tea_revoke);
  perform pg_temp.check('certificates', 'студент не видит шаблон, но знает, что справки настроены',
    c_stu_tpl = '0' and c_stu_configured = 'true', c_stu_tpl || ' · ' || c_stu_configured);
  perform pg_temp.check('certificates', 'шаблон: неизвестное поле ({ИИН}) — нет', c_tpl_unknown like 'error:%неизвестные поля%{ИИН}%', c_tpl_unknown);
  perform pg_temp.check('certificates', 'шаблон: печать из чужой папки — нет', c_tpl_foreign_stamp like 'error:%', c_tpl_foreign_stamp);
  perform pg_temp.check('certificates', 'админ не выдаёт справку за студента', pg_temp.denied(c_adm_issue), c_adm_issue);
  perform pg_temp.check('certificates', 'админ не меняет справку (только аннулирует)', c_adm_edit like 'error:%только аннулировать%', c_adm_edit);
  perform pg_temp.check('certificates', 'студент не аннулирует', pg_temp.denied(c_stu_revoke), c_stu_revoke);
  perform pg_temp.check('certificates', 'аннулирование без причины — нет', c_adm_noreason like 'error:%причину%', c_adm_noreason);
  perform pg_temp.check('certificates', 'справку не удалить (студент, админ)',
    pg_temp.denied(c_stu_delete) and pg_temp.denied(c_adm_delete), c_stu_delete || ' · ' || c_adm_delete);
  perform pg_temp.check('certificates', 'админ своего учреждения аннулирует', c_adm_revoke = 'ok:1', c_adm_revoke);
  perform pg_temp.check('certificates', 'аннулирование: кто и когда — записаны', c_revoked_by, coalesce(c_revoked_by::text, 'null'));
  perform pg_temp.check('certificates', 'аннулирование — в журнале', c_audit = 1, c_audit::text);
  perform pg_temp.check('certificates', 'повторно не аннулировать', c_adm_again like 'error:%уже аннулирована%', c_adm_again);
  perform pg_temp.check('certificates', 'после аннулирования проверка — revoked', v_after_revoke = 'revoked', v_after_revoke);
  perform pg_temp.check('certificates', 'verify_certificate: anon и вошедшему — нет (только секретный ключ)',
    c_verify_anon like 'error:%' and c_verify_stu like 'error:%', c_verify_anon || ' · ' || c_verify_stu);
  perform pg_temp.check('certificates', 'verify_certificate: только учреждение, номер, дата, ФИО с маской, статус',
    (select array_agg(k order by k) from jsonb_object_keys(v_verify) k)
      = array['institution', 'issued_at', 'name', 'number', 'status']
    and v_verify ->> 'status' = 'valid'
    and v_verify ->> 'number' = v_cert.number
    and v_verify ->> 'name' = public.mask_name(v_cert.student_name)
    and v_verify ->> 'name' <> v_cert.student_name, v_verify::text);
  perform pg_temp.check('certificates', 'mask_name: «Мансур Бақытжан Ерланович» → «Бақытжан М. Е.»',
    public.mask_name('Мансур Бақытжан Ерланович') = 'Бақытжан М. Е.', public.mask_name('Мансур Бақытжан Ерланович'));
  perform pg_temp.check('certificates', 'verify_certificate: неизвестный код — not_found без данных',
    v_unknown = '{"status": "not_found"}'::jsonb, v_unknown::text);
  perform pg_temp.check('certificates', 'verify_certificate: 20 за минуту — можно, 21-й — rate_limited',
    v_limit20 ->> 'status' = 'valid' and v_limit21 ->> 'status' = 'rate_limited'
      and (select array_agg(k order by k) from jsonb_object_keys(v_limit21) k) = array['status', 'wait'],
    coalesce(v_limit20::text, 'null') || ' · ' || coalesce(v_limit21::text, 'null'));
  perform pg_temp.check('certificates', 'Storage: студент читает PDF своей справки', c_pdf_own = '1', c_pdf_own);
  perform pg_temp.check('certificates', 'Storage: PDF чужой справки студенту не виден', c_pdf_other = '0', c_pdf_other);
  perform pg_temp.check('certificates', 'Storage: PDF справок пишет только сервер', pg_temp.denied(c_pdf_upload), c_pdf_upload);
  perform pg_temp.check('certificates', 'Storage: печать — админ в папку своего учреждения', c_asset_adm = 'ok:1', c_asset_adm);
  perform pg_temp.check('certificates', 'Storage: печать в чужую папку — нет', pg_temp.denied(c_asset_foreign), c_asset_foreign);
  perform pg_temp.check('certificates', 'Storage: студент печать не загружает', pg_temp.denied(c_asset_stu), c_asset_stu);
  perform pg_temp.check('certificates', 'выгрузка журнала справок: админ — да, преподаватель — нет',
    c_export_adm = 'ok:1' and c_export_tea like 'error:%', c_export_adm || ' · ' || c_export_tea);
end;
$$;

-- =============================================================================
-- Оплата обучения (миграция 20261112120000_tuition_payments): студент видит
-- только свой план, график и чеки; преподавателю — ничего; чек вставляет
-- только сервер (клиенту insert закрыт), статус студент не подменит; админ
-- подтверждает (сумму можно исправить), отклоняет и аннулирует — только с
-- причиной, подтверждённый не меняется; удалить чек нельзя; лимиты (5 на
-- проверке, 10 в сутки), платная основа, свой план, свой файл, дата; тип и
-- размер файла; Storage: свой чек — да, чужой — нет, загрузка — только в свою
-- папку; уведомления и напоминания; «Применить к группе» и импорт — только
-- админ. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  oth constant text := 'pay.other@rls.test';
  u_oth constant uuid := 'c0000000-0000-4000-8000-0000000000e1';
  adm text;
  v_inst uuid;
  v_sid text;
  v_suid uuid;
  v_group text;
  v_other text;
  v_grant text;
  v_plan uuid;
  v_other_plan uuid;
  v_pay public.payments;
  v_pay2 public.payments;
  v_other_pay public.payments;
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_n int;
  p_err text;
  p_stu_plan text;
  p_stu_sched text;
  p_stu_other_plan text;
  p_stu_pay text;
  p_stu_other_pay text;
  p_tea text;
  p_stu_insert text;
  p_stu_status text;
  p_stu_plan_write text;
  p_stu_plan_rpc text;
  p_tea_apply text;
  p_adm_delete text;
  p_confirm text;
  p_confirmed_amount text;
  p_reviewed boolean;
  p_audit int;
  p_change_confirmed text;
  p_reject_noreason text;
  p_reject text;
  p_annul_noreason text;
  p_annul text;
  p_annulled_again text;
  p_grant_insert text;
  p_foreign_plan text;
  p_foreign_file text;
  p_future text;
  p_big text;
  p_html text;
  p_pending_ok text;
  p_pending_over text;
  p_daily_over text;
  p_bucket text;
  p_obj_own text;
  p_obj_other text;
  p_obj_tea text;
  p_obj_adm text;
  p_up_own text;
  p_up_other text;
  p_up_inst text;
  p_up_tea text;
  p_up_ok_grant text;
  p_up_ok_paid text;
  p_inbox_adm int;
  p_inbox_stu text;
  p_reminders text;
  p_apply text;
  p_import text;
  p_schedule_bad text;
  p_export text;
begin
  select s.id, s.profile_id, s.group_id, s.institution_id into v_sid, v_suid, v_group, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  -- Второй студент (свой чек и папка) — из другой группы, третий (грант) — тоже:
  -- «Применить к группе» должен застать в группе одного студента на платной основе
  select id into v_other from public.students
   where institution_id = v_inst and id <> v_sid and group_id <> v_group
     and status = 'active' and archived_at is null and profile_id is null
   order by id limit 1;
  select id into v_grant from public.students
   where institution_id = v_inst and id not in (v_sid, coalesce(v_other, '')) and group_id <> v_group
     and status = 'active' and archived_at is null and profile_id is null
   order by id limit 1;
  if v_sid is null or adm is null or v_other is null or v_grant is null then
    perform pg_temp.check('payments', 'оплата', null, 'нет тестовых аккаунтов или студентов без аккаунта — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    -- Тестовый преподаватель — не куратор (права куратора — раздел curator)
    update public.groups g set curator_id = null
      from public.teachers t join auth.users u on u.id = t.profile_id
     where lower(u.email) = tea and t.institution_id = g.institution_id
       and g.institution_id = v_inst and g.curator_id = t.id;
    update public.students set status = 'active', archived_at = null
     where institution_id = v_inst and id = v_sid;
    insert into auth.users (id, email) values (u_oth, oth);
    update public.profiles set institution_id = v_inst, role = 'student' where id = u_oth;
    update public.students set profile_id = u_oth where institution_id = v_inst and id = v_other;
    -- В группе студента остальные — не на платной основе
    delete from public.student_funding
     where institution_id = v_inst and student_id in (select id from public.students
                                                       where institution_id = v_inst and group_id = v_group);
    insert into public.student_funding (institution_id, student_id, funding)
    values (v_inst, v_sid, 'paid'), (v_inst, v_other, 'paid'), (v_inst, v_grant, 'grant')
    on conflict (institution_id, student_id) do update set funding = excluded.funding;
    delete from public.payments where institution_id = v_inst;
    delete from public.tuition_plans where institution_id = v_inst;

    -- Планы — RPC админа; график: просрочен (−5 дней) и скоро (+2 дня)
    perform pg_temp.login(adm);
    v_plan := public.save_tuition_plan(v_sid, 2026, 300000, 0, 'rls-test',
      jsonb_build_array(jsonb_build_object('due', v_today - 5, 'amount', 150000),
                        jsonb_build_object('due', v_today + 2, 'amount', 150000)));
    v_other_plan := public.save_tuition_plan(v_other, 2026, 300000, 0, '', '[]');
    perform public.save_tuition_plan(v_grant, 2026, 300000, 0, '', '[]');
    reset role;
    perform pg_temp.clear_claims();

    -- Файлы и чеки — как от сервера (секретный ключ)
    insert into storage.objects (bucket_id, name, owner) values
      ('payment-receipts', v_inst || '/' || v_suid || '/a.pdf', v_suid),
      ('payment-receipts', v_inst || '/' || v_suid || '/b.pdf', v_suid),
      ('payment-receipts', v_inst || '/' || u_oth || '/c.pdf', u_oth);
    insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
    values (v_inst, v_sid, v_plan, 150000, v_today - 1, v_inst || '/' || v_suid || '/a.pdf', 'чек.pdf', 1000, 'application/pdf')
    returning * into v_pay;
    insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
    values (v_inst, v_sid, v_plan, 50000, v_today - 1, v_inst || '/' || v_suid || '/b.pdf', 'чек2.pdf', 1000, 'application/pdf')
    returning * into v_pay2;
    insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
    values (v_inst, v_other, v_other_plan, 100000, v_today, v_inst || '/' || u_oth || '/c.pdf', 'c.pdf', 1000, 'application/pdf')
    returning * into v_other_pay;
    select count(*) into p_inbox_adm from public.inbox i join auth.users u on u.id = i.profile_id
     where lower(u.email) = adm and i.kind = 'payment_review' and i.read_at is null;

    -- Видимость
    p_stu_plan := pg_temp.val(stu, 'select count(*) from public.tuition_plans');
    p_stu_sched := pg_temp.val(stu, 'select count(*) from public.payment_schedule');
    p_stu_other_plan := pg_temp.val(stu, format('select count(*) from public.tuition_plans where id = %L', v_other_plan));
    p_stu_pay := pg_temp.val(stu, format('select count(*) from public.payments where student_id = %L', v_sid));
    p_stu_other_pay := pg_temp.val(stu, format('select count(*) from public.payments where id = %L', v_other_pay.id));
    p_tea := pg_temp.val(tea, 'select (select count(*) from public.tuition_plans) || ''/'' || (select count(*) from public.payment_schedule) || ''/'' || (select count(*) from public.payments)');

    -- Студент: не вставляет чек, не меняет статус и план
    p_stu_insert := pg_temp.run(stu, format(
      'insert into public.payments (student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
       values (%L, %L, 1, current_date, %L, ''x.pdf'', 1, ''application/pdf'')', v_sid, v_plan, v_inst || '/' || v_suid || '/x.pdf'));
    p_stu_status := pg_temp.run(stu, format(
      'update public.payments set status = ''confirmed'', confirmed_amount = 300000 where id = %L', v_pay.id));
    p_stu_plan_write := pg_temp.run(stu, format('update public.tuition_plans set total = 1 where id = %L', v_plan));
    p_stu_plan_rpc := pg_temp.run(stu, format(
      'select public.save_tuition_plan(%L, 2026, 1, 0, '''', ''[]'')', v_sid));
    p_tea_apply := pg_temp.run(tea, format(
      'select public.apply_tuition_plan(%L, 2026, 100, 0, '''', ''[]'', true)', v_group));
    p_adm_delete := pg_temp.run(adm, format('delete from public.payments where id = %L', v_pay.id));

    -- Сервер: проверки триггера
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_grant, v_other_plan, 1, v_today, v_inst || '/' || u_oth || '/c.pdf', 'x', 1, 'application/pdf');
      p_grant_insert := 'принят';
    exception when others then p_grant_insert := 'error: ' || sqlerrm; end;
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_other_plan, 1, v_today, v_inst || '/' || v_suid || '/a2.pdf', 'x', 1, 'application/pdf');
      p_foreign_plan := 'принят';
    exception when others then p_foreign_plan := 'error: ' || sqlerrm; end;
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || u_oth || '/c.pdf', 'x', 1, 'application/pdf');
      p_foreign_file := 'принят';
    exception when others then p_foreign_file := 'error: ' || sqlerrm; end;
    insert into storage.objects (bucket_id, name) values ('payment-receipts', v_inst || '/' || v_suid || '/f.pdf');
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_plan, 1, v_today + 1, v_inst || '/' || v_suid || '/f.pdf', 'x', 1, 'application/pdf');
      p_future := 'принят';
    exception when others then p_future := 'error: ' || sqlerrm; end;
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || v_suid || '/f.pdf', 'x', 5242881, 'application/pdf');
      p_big := 'принят';
    exception when others then p_big := 'error: ' || sqlerrm; end;
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || v_suid || '/f.pdf', 'x', 1, 'text/html');
      p_html := 'принят';
    exception when others then p_html := 'error: ' || sqlerrm; end;
    select allowed_mime_types::text || ' ' || file_size_limit || ' ' || public into p_bucket
      from storage.buckets where id = 'payment-receipts';

    -- Storage: чтение и загрузка
    p_obj_own := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''payment-receipts'' and name = %L', v_pay.storage_path));
    p_obj_other := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''payment-receipts'' and name = %L', v_other_pay.storage_path));
    p_obj_tea := pg_temp.val(tea, 'select count(*) from storage.objects where bucket_id = ''payment-receipts''');
    p_obj_adm := pg_temp.val(adm, format(
      'select count(*) from storage.objects where bucket_id = ''payment-receipts'' and name in (%L, %L)',
      v_pay.storage_path, v_other_pay.storage_path));
    p_up_own := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''payment-receipts'', %L, auth.uid())',
      v_inst || '/' || v_suid || '/' || gen_random_uuid() || '.pdf'));
    p_up_other := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''payment-receipts'', %L, auth.uid())',
      v_inst || '/' || u_oth || '/' || gen_random_uuid() || '.pdf'));
    p_up_inst := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''payment-receipts'', %L, auth.uid())',
      gen_random_uuid() || '/' || v_suid || '/' || gen_random_uuid() || '.pdf'));
    p_up_tea := pg_temp.run(tea, format(
      'insert into storage.objects (bucket_id, name, owner) values (''payment-receipts'', %L, auth.uid())',
      v_inst || '/' || v_suid || '/' || gen_random_uuid() || '.pdf'));
    p_up_ok_paid := pg_temp.val(stu, 'select public.payment_receipt_upload_ok()');
    update public.student_funding set funding = 'grant' where institution_id = v_inst and student_id = v_sid;
    p_up_ok_grant := pg_temp.val(stu, 'select public.payment_receipt_upload_ok()');
    update public.student_funding set funding = 'paid' where institution_id = v_inst and student_id = v_sid;

    -- Админ: подтвердить с исправленной суммой; подтверждённый не меняется
    p_confirm := pg_temp.run(adm, format(
      'update public.payments set status = ''confirmed'', confirmed_amount = 140000 where id = %L', v_pay.id));
    perform pg_temp.login(adm);
    update public.payments set status = 'confirmed', confirmed_amount = 140000 where id = v_pay.id;
    reset role;
    perform pg_temp.clear_claims();
    select confirmed_amount::text || '/' || amount::text, reviewed_by is not null and reviewed_at is not null
      into p_confirmed_amount, p_reviewed from public.payments where id = v_pay.id;
    select count(*) into p_audit from public.audit_log
     where table_name = 'payments' and record_id = v_pay.id::text and action = 'UPDATE'
       and new_data ->> 'status' = 'confirmed';
    p_inbox_stu := pg_temp.val(stu, format(
      'select title || '' | '' || body from public.inbox where kind = ''payment'' and ref ->> ''paymentId'' = %L', v_pay.id));
    p_change_confirmed := pg_temp.run(adm, format(
      'update public.payments set confirmed_amount = 1 where id = %L', v_pay.id));
    p_reject_noreason := pg_temp.run(adm, format(
      'update public.payments set status = ''rejected'' where id = %L', v_pay2.id));
    p_reject := pg_temp.run(adm, format(
      'update public.payments set status = ''rejected'', reject_reason = ''Не видна сумма'' where id = %L', v_pay2.id));
    p_annul_noreason := pg_temp.run(adm, format(
      'update public.payments set status = ''annulled'' where id = %L', v_pay.id));
    p_annul := pg_temp.run(adm, format(
      'update public.payments set status = ''annulled'', annul_reason = ''Чек оказался чужим'' where id = %L', v_pay.id));
    perform pg_temp.login(adm);
    update public.payments set status = 'annulled', annul_reason = 'Чек оказался чужим' where id = v_pay.id;
    reset role;
    perform pg_temp.clear_claims();
    p_annulled_again := pg_temp.run(adm, format(
      'update public.payments set status = ''confirmed'' where id = %L', v_pay.id));

    -- Напоминания: просрочен (−5 дней) и скоро (+2 дня) — по разу
    perform public.notify_payment_reminders();
    perform public.notify_payment_reminders();
    p_reminders := pg_temp.val(stu,
      'select string_agg(title, '','' order by title) from public.inbox where kind = ''payment_due''');

    -- Лимит: 5 на проверке
    select count(*) into v_n from public.payments
     where institution_id = v_inst and student_id = v_sid and status = 'pending';
    begin
      for i in 1..(5 - v_n) loop
        insert into storage.objects (bucket_id, name) values ('payment-receipts', v_inst || '/' || v_suid || '/p' || i || '.pdf');
        insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
        values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || v_suid || '/p' || i || '.pdf', 'x', 1, 'application/pdf');
      end loop;
      p_pending_ok := 'ok';
    exception when others then p_pending_ok := 'error: ' || sqlerrm; end;
    insert into storage.objects (bucket_id, name) values ('payment-receipts', v_inst || '/' || v_suid || '/p6.pdf');
    begin
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || v_suid || '/p6.pdf', 'x', 1, 'application/pdf');
      p_pending_over := 'принят';
    exception when others then p_pending_over := 'error: ' || sqlerrm; end;
    -- Лимит: 10 за сутки — отклоняем ожидающие и добираем до 10
    update public.payments set status = 'rejected', reject_reason = 'rls-test'
     where institution_id = v_inst and student_id = v_sid and status = 'pending';
    begin
      select count(*) into v_n from public.payments
       where institution_id = v_inst and student_id = v_sid and created_at > now() - interval '1 day';
      for i in 1..(10 - v_n) loop
        insert into storage.objects (bucket_id, name) values ('payment-receipts', v_inst || '/' || v_suid || '/d' || i || '.pdf');
        insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
        values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || v_suid || '/d' || i || '.pdf', 'x', 1, 'application/pdf');
        update public.payments set status = 'rejected', reject_reason = 'rls-test'
         where institution_id = v_inst and student_id = v_sid and status = 'pending';
      end loop;
      insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
      values (v_inst, v_sid, v_plan, 1, v_today, v_inst || '/' || v_suid || '/p6.pdf', 'x', 1, 'application/pdf');
      p_daily_over := 'принят';
    exception when others then p_daily_over := 'error: ' || sqlerrm; end;

    -- «Применить к группе» и импорт — админ; план: сумма графика = сумма − скидка
    p_apply := pg_temp.val(adm, format(
      'select public.apply_tuition_plan(%L, 2027, 200000, 0, ''rls-test'', %L::jsonb, false)::text',
      v_group, '[{"due": "2027-09-01", "amount": 200000}]'));
    p_import := pg_temp.val(adm, format(
      'select (r -> ''added'')::text || ''|'' || jsonb_array_length(r -> ''failed'')
         from (select public.import_tuition_plans(%L::jsonb) r) x',
      jsonb_build_array(
        jsonb_build_object('row', 2, 'student_id', v_sid, 'academic_year', 2028, 'total', 100000,
                           'schedule', '[{"due": "2028-09-01", "amount": 100000}]'::jsonb),
        jsonb_build_object('row', 3, 'student_id', v_sid, 'academic_year', 2029, 'total', 100000,
                           'schedule', '[{"due": "2029-09-01", "amount": 90000}]'::jsonb))));
    p_schedule_bad := pg_temp.run(adm, format(
      'select public.save_tuition_plan(%L, 2026, 300000, 10000, '''', %L::jsonb)',
      v_sid, '[{"due": "2026-09-01", "amount": 150000}]'));
    p_export := pg_temp.run(adm, format('select public.log_export(''payments'', array[%L])', v_sid));

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then p_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('payments', 'сценарии выполнились без ошибок', p_err is null, p_err);
  perform pg_temp.check('payments', 'студент видит свой план и график', p_stu_plan = '1' and p_stu_sched = '2',
    p_stu_plan || ' / ' || p_stu_sched);
  perform pg_temp.check('payments', 'чужой план студенту не виден', p_stu_other_plan = '0', p_stu_other_plan);
  perform pg_temp.check('payments', 'студент видит свои чеки', p_stu_pay = '2', p_stu_pay);
  perform pg_temp.check('payments', 'чек другого студента не виден', p_stu_other_pay = '0', p_stu_other_pay);
  perform pg_temp.check('payments', 'преподаватель не видит планов, графиков и чеков', p_tea = '0/0/0', p_tea);
  perform pg_temp.check('payments', 'студент не вставляет чек напрямую (только сервер)', p_stu_insert like 'error:%', p_stu_insert);
  perform pg_temp.check('payments', 'студент не подменит статус чека', pg_temp.denied(p_stu_status), p_stu_status);
  perform pg_temp.check('payments', 'студент не меняет план (напрямую и RPC)',
    pg_temp.denied(p_stu_plan_write) and p_stu_plan_rpc like 'error:%', p_stu_plan_write || ' · ' || p_stu_plan_rpc);
  perform pg_temp.check('payments', 'преподаватель не применяет план к группе', p_tea_apply like 'error:%', p_tea_apply);
  perform pg_temp.check('payments', 'чек не удалить (админ)', pg_temp.denied(p_adm_delete), p_adm_delete);
  perform pg_temp.check('payments', 'сервер: студенту на гранте — «не на платной основе»',
    p_grant_insert like 'error:%не на платной основе%', p_grant_insert);
  perform pg_temp.check('payments', 'сервер: чужой план — «План оплаты не найден»',
    p_foreign_plan like 'error:%План оплаты не найден%', p_foreign_plan);
  perform pg_temp.check('payments', 'сервер: файл из чужой папки — «Файл чека не найден»',
    p_foreign_file like 'error:%Файл чека не найден%', p_foreign_file);
  perform pg_temp.check('payments', 'дата оплаты в будущем — нет', p_future like 'error:%в будущем%', p_future);
  perform pg_temp.check('payments', 'файл больше 5 МБ — нет', p_big like 'error:%payments_size%', p_big);
  perform pg_temp.check('payments', 'тип файла не PDF/JPEG/PNG — нет', p_html like 'error:%payments_mime%', p_html);
  perform pg_temp.check('payments', 'бакет: приватный, 5 МБ, только PDF/JPEG/PNG',
    p_bucket = '{application/pdf,image/jpeg,image/png} 5242880 false', p_bucket);
  perform pg_temp.check('payments', 'Storage: студент читает свой чек', p_obj_own = '1', p_obj_own);
  perform pg_temp.check('payments', 'Storage: чужой чек студенту не виден', p_obj_other = '0', p_obj_other);
  perform pg_temp.check('payments', 'Storage: преподаватель чеков не видит', p_obj_tea = '0', p_obj_tea);
  perform pg_temp.check('payments', 'Storage: админ своего учреждения видит чеки', p_obj_adm = '2', p_obj_adm);
  perform pg_temp.check('payments', 'Storage: студент загружает в свою папку', p_up_own = 'ok:1', p_up_own);
  perform pg_temp.check('payments', 'Storage: в папку другого студента — нет', pg_temp.denied(p_up_other), p_up_other);
  perform pg_temp.check('payments', 'Storage: в папку другого учреждения — нет', pg_temp.denied(p_up_inst), p_up_inst);
  perform pg_temp.check('payments', 'Storage: преподаватель чеки не загружает', pg_temp.denied(p_up_tea), p_up_tea);
  perform pg_temp.check('payments', 'загрузка: платная основа — да, грант — нет',
    p_up_ok_paid = 'true' and p_up_ok_grant = 'false', p_up_ok_paid || ' / ' || p_up_ok_grant);
  perform pg_temp.check('payments', 'админ подтверждает', p_confirm = 'ok:1', p_confirm);
  perform pg_temp.check('payments', 'исправленная сумма хранится рядом с заявленной',
    p_confirmed_amount = '140000.00/150000.00', p_confirmed_amount);
  perform pg_temp.check('payments', 'кто и когда проверил — записано', p_reviewed, coalesce(p_reviewed::text, 'null'));
  perform pg_temp.check('payments', 'подтверждение — в журнале', p_audit = 1, p_audit::text);
  perform pg_temp.check('payments', 'админам — «Чеки на проверке» (одно на админа)', p_inbox_adm = 1, p_inbox_adm::text);
  perform pg_temp.check('payments', 'студенту — «Оплата подтверждена» с исправленной суммой',
    p_inbox_stu like 'Оплата подтверждена | %150 000 ₸%на сумму 140 000 ₸%', p_inbox_stu);
  perform pg_temp.check('payments', 'подтверждённый чек нельзя тихо изменить',
    p_change_confirmed like 'error:%только аннулировать%', p_change_confirmed);
  perform pg_temp.check('payments', 'отклонение без причины — нет', p_reject_noreason like 'error:%причину отклонения%', p_reject_noreason);
  perform pg_temp.check('payments', 'отклонение с причиной', p_reject = 'ok:1', p_reject);
  perform pg_temp.check('payments', 'аннулирование без причины — нет', p_annul_noreason like 'error:%причину аннулирования%', p_annul_noreason);
  perform pg_temp.check('payments', 'аннулирование с причиной', p_annul = 'ok:1', p_annul);
  perform pg_temp.check('payments', 'аннулированный не вернуть', p_annulled_again like 'error:%уже проверен%', p_annulled_again);
  perform pg_temp.check('payments', 'напоминания: просрочен и скоро — по одному', p_reminders = 'Платёж просрочен,Скоро платёж', p_reminders);
  perform pg_temp.check('payments', 'лимит: 5 чеков на проверке — можно', p_pending_ok = 'ok', p_pending_ok);
  perform pg_temp.check('payments', 'лимит: 6-й на проверке — нет', p_pending_over like 'error:%Не больше 5 чеков на проверке%', p_pending_over);
  perform pg_temp.check('payments', 'лимит: 11-й за сутки — нет', p_daily_over like 'error:%Не больше 10 чеков в сутки%', p_daily_over);
  perform pg_temp.check('payments', '«Применить к группе»: только студентам на платной основе',
    p_apply like '%"applied": 1%' and p_apply like '%"students": 1%', p_apply);
  perform pg_temp.check('payments', 'импорт: верная строка принята, ошибочная пропущена', p_import = '[2]|1', p_import);
  perform pg_temp.check('payments', 'план: сумма графика ≠ сумме со скидкой — текст базы',
    p_schedule_bad like 'error:%Сумма платежей графика (150 000 ₸)%(290 000 ₸)%', p_schedule_bad);
  perform pg_temp.check('payments', 'выгрузка должников — в журнал', p_export = 'ok:1', p_export);
end;
$$;

-- =============================================================================
-- Постраничные списки оплаты (миграция 20261116120000_payments_pagination):
-- 1500+ строк: страницы доходят до конца без дублей (одинаковые ФИО — порядок
-- по id), фильтры, итоги года = сумма по планам; студенту, преподавателю и
-- админу другого учреждения чужого не видно, анониму функция закрыта.
-- Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm2 constant text := 'pages.adm2@rls.test';
  u_adm2 constant uuid := 'c0000000-0000-4000-8000-0000000000f2';
  grp constant text := 'RLS-PAGES';
  i2 uuid := gen_random_uuid();
  adm text;
  v_inst uuid;
  v_sid text;
  v_suid uuid;
  v_plan uuid;
  v_pay uuid;
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  g_err text;
  g_pages text;
  g_last text;
  g_noplan text;
  g_debt text;
  g_search text;
  g_like text;
  g_totals text;
  g_without text;
  g_years text;
  g_stu text;
  g_tea text;
  g_adm2 text;
  g_totals_stu text;
  g_anon text;
begin
  select s.id, s.profile_id, s.institution_id into v_sid, v_suid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_sid is null or adm is null then
    perform pg_temp.check('payment_pages', 'страницы оплаты', null, 'нет тестовых аккаунтов — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    update public.students set status = 'active', archived_at = null
     where institution_id = v_inst and id = v_sid;
    insert into public.institutions (id, name) values (i2, 'rls-test: страницы');
    insert into public.institution_settings (institution_id, name) values (i2, 'rls-test 2');
    insert into auth.users (id, email) values (u_adm2, adm2);
    update public.profiles set institution_id = i2, role = 'admin' where id = u_adm2;

    -- 1500 студентов с планом (ФИО одинаковые), 5 без плана, архивный и грант
    insert into public.groups (institution_id, id, course, program) values (v_inst, grp, 1, 'rls-test');
    insert into public.students (institution_id, id, full_name, email, group_id)
    select v_inst, 'PG-' || lpad(n::text, 4, '0'), 'Постраничный Студент', 'pg' || n || '@rls.test', grp
      from generate_series(1, 1507) n;
    update public.students set archived_at = now() where institution_id = v_inst and id = 'PG-1506';
    insert into public.student_funding (institution_id, student_id, funding)
    select v_inst, id, case when id = 'PG-1507' then 'grant' else 'paid' end
      from public.students where institution_id = v_inst and group_id = grp;
    insert into public.tuition_plans (institution_id, student_id, academic_year, total, discount)
    select v_inst, 'PG-' || lpad(n::text, 4, '0'), 2099, 100000, case when n = 1 then 100000 else 0 end
      from generate_series(1, 1500) n;

    -- Подтверждённый чек: исправленная сумма идёт в итоги
    insert into public.student_funding (institution_id, student_id, funding)
    values (v_inst, v_sid, 'paid')
    on conflict (institution_id, student_id) do update set funding = excluded.funding;
    insert into public.tuition_plans (institution_id, student_id, academic_year, total)
    values (v_inst, v_sid, 2099, 300000) returning id into v_plan;
    insert into storage.objects (bucket_id, name, owner)
    values ('payment-receipts', v_inst || '/' || v_suid || '/pages.pdf', v_suid);
    insert into public.payments (institution_id, student_id, plan_id, amount, paid_on, storage_path, file_name, size_bytes, mime_type)
    values (v_inst, v_sid, v_plan, 150000, v_today, v_inst || '/' || v_suid || '/pages.pdf', 'чек.pdf', 1000, 'application/pdf')
    returning id into v_pay;
    perform pg_temp.login(adm);
    update public.payments set status = 'confirmed', confirmed_amount = 140000 where id = v_pay;
    reset role;
    perform pg_temp.clear_claims();

    g_pages := pg_temp.val(adm, format(
      'select count(distinct r.student_id) || ''/'' || count(*) || ''/'' || max(r.n)
         from (select t.*, count(*) over (partition by p) n
                 from generate_series(0, 30) p,
                 lateral (select x.* from public.tuition_plan_rows(2099, '''', %L) x
                           order by x.group_id, x.student_name, x.student_id
                           limit 50 offset p * 50) t) r', grp));
    g_last := pg_temp.val(adm, format(
      'select string_agg(x.student_id, '','' order by x.student_id)
         from (select * from public.tuition_plan_rows(2099, '''', %L)
                order by group_id, student_name, student_id limit 50 offset 1500) x', grp));
    g_noplan := pg_temp.val(adm, format('select count(*) from public.tuition_plan_rows(2099, '''', %L, ''noplan'')', grp));
    g_debt := pg_temp.val(adm, format('select count(*) from public.tuition_plan_rows(2099, '''', %L, ''debt'')', grp));
    g_search := pg_temp.val(adm, format('select count(*) from public.tuition_plan_rows(2099, ''pg-0007'', %L)', grp));
    g_like := pg_temp.val(adm, format('select count(*) from public.tuition_plan_rows(2099, ''%%'', %L)', grp));
    g_totals := pg_temp.val(adm,
      'select (r ->> ''plans'') || ''|'' || (r ->> ''due'')::numeric::bigint || ''|'' || (r ->> ''paid'')::numeric::bigint
         from public.tuition_year_totals(2099) r');
    g_without := pg_temp.val(adm,
      'select ((select (r ->> ''without_plan'')::int from public.tuition_year_totals(2099) r)
               = (select count(*) from public.tuition_plan_rows(2099, '''', null, ''noplan'')))::text');
    g_years := pg_temp.val(adm, 'select (public.tuition_year_totals(2099) -> ''years'') @> ''[2099]''::jsonb');

    g_stu := pg_temp.val(stu, 'select count(*) from public.tuition_plan_rows(2099)');
    g_tea := pg_temp.val(tea, 'select count(*) from public.tuition_plan_rows(2099)');
    g_adm2 := pg_temp.val(adm2, 'select count(*) from public.tuition_plan_rows(2099)');
    g_totals_stu := pg_temp.val(stu, 'select public.tuition_year_totals(2099)');
    g_anon := pg_temp.run(null, 'select public.tuition_plan_rows(2099)');

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then g_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('payment_pages', 'сценарии выполнились без ошибок', g_err is null, g_err);
  perform pg_temp.check('payment_pages', '1505 строк: страницы по 50 без дублей и пропусков', g_pages = '1505/1505/50', g_pages);
  perform pg_temp.check('payment_pages', 'одинаковые ФИО: порядок по id, последняя страница полна',
    g_last = 'PG-1501,PG-1502,PG-1503,PG-1504,PG-1505', g_last);
  perform pg_temp.check('payment_pages', '«Без плана»: только платная основа и не в архиве', g_noplan = '5', g_noplan);
  perform pg_temp.check('payment_pages', '«С остатком»: полностью покрытый скидкой не считается', g_debt = '1499', g_debt);
  perform pg_temp.check('payment_pages', 'поиск по ID без учёта регистра', g_search = '1', g_search);
  perform pg_temp.check('payment_pages', 'символ % в поиске — буквально', g_like = '0', g_like);
  perform pg_temp.check('payment_pages', 'итоги года: планы, к оплате, исправленная сумма чека',
    g_totals = '1501|150200000|140000', g_totals);
  perform pg_temp.check('payment_pages', 'итоги: «без плана» = строкам списка', g_without = 'true', g_without);
  perform pg_temp.check('payment_pages', 'итоги: годы с планами', g_years = 'true', g_years);
  perform pg_temp.check('payment_pages', 'студенту строки не отдаются', g_stu = '0', g_stu);
  perform pg_temp.check('payment_pages', 'преподавателю строки не отдаются', g_tea = '0', g_tea);
  perform pg_temp.check('payment_pages', 'админ другого учреждения чужого не видит', g_adm2 = '0', g_adm2);
  perform pg_temp.check('payment_pages', 'итоги студенту не отдаются', g_totals_stu = 'null', g_totals_stu);
  perform pg_temp.check('payment_pages', 'анониму функция закрыта', pg_temp.denied(g_anon), g_anon);
end;
$$;

-- =============================================================================
-- Реквизиты для оплаты (миграция 20261113120000_payment_details):
-- institution_settings.payment_details — студент читает реквизиты своего
-- учреждения, чужого — нет; меняет только админ своего учреждения
-- (студент, преподаватель, админ другого учреждения — нет); не длиннее 1000;
-- изменение — в audit_log. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm2 constant text := 'details.adm2@rls.test';
  u_adm2 constant uuid := 'c0000000-0000-4000-8000-0000000000f1';
  i2 uuid := gen_random_uuid();
  adm text;
  v_inst uuid;
  d_err text;
  d_stu_read text;
  d_stu_other text;
  d_stu_upd text;
  d_tea_upd text;
  d_adm2_upd text;
  d_adm2_read text;
  d_adm_upd text;
  d_long text;
  d_after text;
  d_other_after text;
  d_audit int;
begin
  select s.institution_id into v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_inst is null or adm is null then
    perform pg_temp.check('payment_details', 'реквизиты', null, 'нет тестовых аккаунтов — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    update public.institution_settings set payment_details = 'Kaspi: 7 700 000 00 00, получатель — колледж'
     where institution_id = v_inst;
    -- Второе учреждение со своими реквизитами и своим админом
    insert into public.institutions (id, name) values (i2, 'rls-test: реквизиты');
    insert into public.institution_settings (institution_id, name, payment_details)
    values (i2, 'rls-test 2', 'Счёт второго учреждения');
    insert into auth.users (id, email) values (u_adm2, adm2);
    update public.profiles set institution_id = i2, role = 'admin' where id = u_adm2;

    d_stu_read := pg_temp.val(stu, 'select payment_details from public.institution_settings');
    d_stu_other := pg_temp.val(stu, format(
      'select count(*) from public.institution_settings where institution_id = %L', i2));
    d_stu_upd := pg_temp.run(stu, 'update public.institution_settings set payment_details = ''подмена''');
    d_tea_upd := pg_temp.run(tea, 'update public.institution_settings set payment_details = ''подмена''');
    d_adm2_upd := pg_temp.run(adm2, format(
      'update public.institution_settings set payment_details = ''подмена'' where institution_id = %L', v_inst));
    d_adm2_read := pg_temp.val(adm2, format(
      'select count(*) from public.institution_settings where institution_id = %L', v_inst));
    d_long := pg_temp.run(adm, format(
      'update public.institution_settings set payment_details = %L', repeat('x', 1001)));
    d_adm_upd := pg_temp.run(adm, 'update public.institution_settings set payment_details = ''Новые реквизиты''');
    perform pg_temp.login(adm);
    update public.institution_settings set payment_details = 'Новые реквизиты';
    reset role;
    perform pg_temp.clear_claims();
    select payment_details into d_after from public.institution_settings where institution_id = v_inst;
    select payment_details into d_other_after from public.institution_settings where institution_id = i2;
    select count(*) into d_audit from public.audit_log
     where table_name = 'institution_settings' and institution_id = v_inst
       and new_data ->> 'payment_details' = 'Новые реквизиты'
       and old_data ->> 'payment_details' is distinct from 'Новые реквизиты';
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then d_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('payment_details', 'сценарии выполнились без ошибок', d_err is null, d_err);
  perform pg_temp.check('payment_details', 'студент читает реквизиты своего учреждения',
    d_stu_read = 'Kaspi: 7 700 000 00 00, получатель — колледж', d_stu_read);
  perform pg_temp.check('payment_details', 'реквизиты другого учреждения студенту не видны', d_stu_other = '0', d_stu_other);
  perform pg_temp.check('payment_details', 'студент не меняет реквизиты', pg_temp.denied(d_stu_upd), d_stu_upd);
  perform pg_temp.check('payment_details', 'преподаватель не меняет реквизиты', pg_temp.denied(d_tea_upd), d_tea_upd);
  perform pg_temp.check('payment_details', 'админ другого учреждения не меняет и не видит чужие реквизиты',
    pg_temp.denied(d_adm2_upd) and d_adm2_read = '0', d_adm2_upd || ' · ' || d_adm2_read);
  perform pg_temp.check('payment_details', 'длиннее 1000 символов — нет',
    d_long like 'error:%payment_details_length%', d_long);
  perform pg_temp.check('payment_details', 'админ своего учреждения меняет', d_adm_upd = 'ok:1', d_adm_upd);
  perform pg_temp.check('payment_details', 'после правки: свои — новые, у другого учреждения — прежние',
    d_after = 'Новые реквизиты' and d_other_after = 'Счёт второго учреждения',
    coalesce(d_after, 'null') || ' · ' || coalesce(d_other_after, 'null'));
  perform pg_temp.check('payment_details', 'изменение реквизитов — в журнале', d_audit = 1, d_audit::text);
end;
$$;

-- =============================================================================
-- Вложения Blink (миграция 20261120120000_blink_attachments): приватный бакет
-- blink-attachments, путь {institution_id}/{uid}/<файл>. Студент читает,
-- загружает и удаляет только своё; вложение другого студента своего
-- учреждения и вложение другого учреждения — не читает, не удаляет, в чужую
-- папку не загружает; преподаватель и админ чужое не видят; anon — ничего;
-- изменить файл нельзя; лимит загрузок в час. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  oth constant text := 'blink.other@rls.test';
  far constant text := 'blink.far@rls.test';
  u_oth constant uuid := 'c0000000-0000-4000-8000-0000000000b1';
  u_far constant uuid := 'c0000000-0000-4000-8000-0000000000b2';
  i2 uuid := gen_random_uuid();
  adm text;
  v_auid uuid;
  v_inst uuid;
  v_suid uuid;
  v_tuid uuid;
  v_own text;
  v_oth text;
  v_far text;
  v_tea text;
  b_err text;
  b_bucket text;
  b_own text;
  b_oth text;
  b_far text;
  b_far_reads_own text;
  b_tea text;
  b_adm text;
  b_anon text;
  b_up_own text;
  b_up_oth text;
  b_up_inst text;
  b_up_tea text;
  b_up_adm text;
  b_upd text;
  b_del_oth text;
  b_del_far text;
  b_del_own text;
  b_ok_before text;
  b_ok_after text;
begin
  select s.profile_id, s.institution_id into v_suid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.profile_id into v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email), p.id into adm, v_auid
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_suid is null or v_tuid is null or adm is null
     or not exists (select 1 from storage.buckets where id = 'blink-attachments') then
    perform pg_temp.check('blink_attachments', 'вложения Blink', null,
      'нет тестовых аккаунтов или бакета blink-attachments — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    -- Второй студент того же учреждения и студент другого учреждения
    insert into public.institutions (id, name) values (i2, 'rls-test: вложения Blink');
    insert into auth.users (id, email) values (u_oth, oth), (u_far, far);
    update public.profiles set institution_id = v_inst, role = 'student' where id = u_oth;
    update public.profiles set institution_id = i2, role = 'student' where id = u_far;

    v_own := v_inst || '/' || v_suid || '/' || gen_random_uuid() || '.jpg';
    v_oth := v_inst || '/' || u_oth || '/' || gen_random_uuid() || '.pdf';
    v_far := i2 || '/' || u_far || '/' || gen_random_uuid() || '.png';
    v_tea := v_inst || '/' || v_tuid || '/' || gen_random_uuid() || '.txt';
    -- Файлы — как после загрузки
    insert into storage.objects (bucket_id, name, owner) values
      ('blink-attachments', v_own, v_suid),
      ('blink-attachments', v_oth, u_oth),
      ('blink-attachments', v_far, u_far),
      ('blink-attachments', v_tea, v_tuid);

    select public || ' ' || file_size_limit into b_bucket
      from storage.buckets where id = 'blink-attachments';

    -- Чтение (временную ссылку Storage выдаёт только по видимой строке)
    b_own := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_own));
    b_oth := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_oth));
    b_far := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_far));
    b_far_reads_own := pg_temp.val(far, format(
      'select count(*) from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_own));
    b_tea := pg_temp.val(tea, format(
      'select count(*) from storage.objects where bucket_id = ''blink-attachments'' and name in (%L, %L)', v_own, v_oth));
    b_adm := pg_temp.val(adm,
      'select count(*) from storage.objects where bucket_id = ''blink-attachments''');
    b_anon := pg_temp.val(null,
      'select count(*) from storage.objects where bucket_id = ''blink-attachments''');

    -- Загрузка: своя папка — да; чужая папка, другое учреждение, админ — нет
    b_up_own := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''blink-attachments'', %L, auth.uid())',
      v_inst || '/' || v_suid || '/' || gen_random_uuid() || '.pdf'));
    b_up_oth := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''blink-attachments'', %L, auth.uid())',
      v_inst || '/' || u_oth || '/' || gen_random_uuid() || '.pdf'));
    b_up_inst := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''blink-attachments'', %L, auth.uid())',
      i2 || '/' || v_suid || '/' || gen_random_uuid() || '.pdf'));
    b_up_tea := pg_temp.run(tea, format(
      'insert into storage.objects (bucket_id, name, owner) values (''blink-attachments'', %L, auth.uid())',
      v_inst || '/' || v_tuid || '/' || gen_random_uuid() || '.jpg'));
    b_up_adm := pg_temp.run(adm, format(
      'insert into storage.objects (bucket_id, name, owner) values (''blink-attachments'', %L, auth.uid())',
      v_inst || '/' || v_auid || '/' || gen_random_uuid() || '.jpg'));

    -- Изменить и удалить чужое — нет; своё удалить — да
    b_upd := pg_temp.run(stu, format(
      'update storage.objects set name = name where bucket_id = ''blink-attachments'' and name = %L', v_own));
    b_del_oth := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_oth));
    b_del_far := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_far));
    b_del_own := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''blink-attachments'' and name = %L', v_own));

    -- Лимит: 30 загрузок за час — дальше нельзя
    b_ok_before := pg_temp.val(stu, 'select public.blink_attachment_upload_ok()');
    perform pg_temp.clear_claims();
    insert into storage.objects (bucket_id, name, owner)
    select 'blink-attachments', v_inst || '/' || v_suid || '/' || gen_random_uuid() || '.jpg', v_suid
      from generate_series(1, 30);
    b_ok_after := pg_temp.val(stu, 'select public.blink_attachment_upload_ok()');
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then b_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('blink_attachments', 'сценарии выполнились без ошибок', b_err is null, b_err);
  perform pg_temp.check('blink_attachments', 'бакет приватный, до 10 МБ', b_bucket = 'false 10485760', b_bucket);
  perform pg_temp.check('blink_attachments', 'студент видит своё вложение', b_own = '1', b_own);
  perform pg_temp.check('blink_attachments', 'студент не читает вложение другого студента', b_oth = '0', b_oth);
  perform pg_temp.check('blink_attachments', 'студент не читает вложение другого учреждения', b_far = '0', b_far);
  perform pg_temp.check('blink_attachments', 'студент другого учреждения не читает чужое вложение',
    b_far_reads_own = '0', b_far_reads_own);
  perform pg_temp.check('blink_attachments', 'преподаватель не видит вложения студентов', b_tea = '0', b_tea);
  perform pg_temp.check('blink_attachments', 'админ не видит вложения', b_adm = '0', b_adm);
  perform pg_temp.check('blink_attachments', 'anon не видит вложения', b_anon = '0' or b_anon like 'error:%', b_anon);
  perform pg_temp.check('blink_attachments', 'студент загружает в свою папку', b_up_own = 'ok:1', b_up_own);
  perform pg_temp.check('blink_attachments', 'в папку другого студента — нет', pg_temp.denied(b_up_oth), b_up_oth);
  perform pg_temp.check('blink_attachments', 'в папку другого учреждения — нет', pg_temp.denied(b_up_inst), b_up_inst);
  perform pg_temp.check('blink_attachments', 'преподаватель загружает в свою папку', b_up_tea = 'ok:1', b_up_tea);
  perform pg_temp.check('blink_attachments', 'админ не загружает', pg_temp.denied(b_up_adm), b_up_adm);
  perform pg_temp.check('blink_attachments', 'изменить файл нельзя', pg_temp.denied(b_upd), b_upd);
  perform pg_temp.check('blink_attachments', 'чужое вложение не удалить', pg_temp.denied(b_del_oth), b_del_oth);
  perform pg_temp.check('blink_attachments', 'вложение другого учреждения не удалить', pg_temp.denied(b_del_far), b_del_far);
  perform pg_temp.check('blink_attachments', 'своё вложение удаляется', b_del_own = 'ok:1', b_del_own);
  perform pg_temp.check('blink_attachments', 'лимит: 30 загрузок в час',
    b_ok_before = 'true' and b_ok_after = 'false', b_ok_before || ' → ' || b_ok_after);
end;
$$;

-- =============================================================================
-- Строгий режим Blink (миграция 20261121120000_blink_strict):
-- institution_settings.blink_strict — по умолчанию false; студент и
-- преподаватель читают режим своего учреждения (маршрут Blink — под их
-- сессией), чужого — нет; меняет только админ своего учреждения. Всё
-- откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm2 constant text := 'strict.adm2@rls.test';
  u_adm2 constant uuid := 'c0000000-0000-4000-8000-0000000000f3';
  i2 uuid := gen_random_uuid();
  adm text;
  v_inst uuid;
  s_err text;
  s_default text;
  s_stu_read text;
  s_tea_read text;
  s_stu_other text;
  s_stu_upd text;
  s_tea_upd text;
  s_adm2_upd text;
  s_adm_upd text;
  s_after text;
  s_other_after text;
begin
  select s.institution_id into v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_inst is null or adm is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'institution_settings'
                       and column_name = 'blink_strict') then
    perform pg_temp.check('blink_strict', 'строгий режим Blink', null,
      'нет тестовых аккаунтов или колонки blink_strict — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    select blink_strict::text into s_default from public.institution_settings where institution_id = v_inst;
    insert into public.institutions (id, name) values (i2, 'rls-test: строгий режим');
    insert into public.institution_settings (institution_id, name, blink_strict) values (i2, 'rls-test 2', true);
    insert into auth.users (id, email) values (u_adm2, adm2);
    update public.profiles set institution_id = i2, role = 'admin' where id = u_adm2;

    s_stu_read := pg_temp.val(stu, 'select blink_strict::text from public.institution_settings');
    s_tea_read := pg_temp.val(tea, 'select blink_strict::text from public.institution_settings');
    s_stu_other := pg_temp.val(stu, format(
      'select count(*) from public.institution_settings where institution_id = %L', i2));
    s_stu_upd := pg_temp.run(stu, 'update public.institution_settings set blink_strict = true');
    s_tea_upd := pg_temp.run(tea, 'update public.institution_settings set blink_strict = true');
    s_adm2_upd := pg_temp.run(adm2, format(
      'update public.institution_settings set blink_strict = false where institution_id = %L or institution_id = %L',
      v_inst, i2));
    s_adm_upd := pg_temp.run(adm, 'update public.institution_settings set blink_strict = true');
    perform pg_temp.login(adm);
    update public.institution_settings set blink_strict = true;
    reset role;
    perform pg_temp.clear_claims();
    select blink_strict::text into s_after from public.institution_settings where institution_id = v_inst;
    select blink_strict::text into s_other_after from public.institution_settings where institution_id = i2;
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then s_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('blink_strict', 'сценарии выполнились без ошибок', s_err is null, s_err);
  perform pg_temp.check('blink_strict', 'по умолчанию — выключен', s_default = 'false', s_default);
  perform pg_temp.check('blink_strict', 'студент и преподаватель читают режим своего учреждения',
    s_stu_read = 'false' and s_tea_read = 'false', s_stu_read || ' · ' || s_tea_read);
  perform pg_temp.check('blink_strict', 'настройки другого учреждения студенту не видны', s_stu_other = '0', s_stu_other);
  perform pg_temp.check('blink_strict', 'студент не меняет режим', pg_temp.denied(s_stu_upd), s_stu_upd);
  perform pg_temp.check('blink_strict', 'преподаватель не меняет режим', pg_temp.denied(s_tea_upd), s_tea_upd);
  perform pg_temp.check('blink_strict', 'админ другого учреждения меняет только своё',
    s_adm2_upd = 'ok:1', s_adm2_upd);
  perform pg_temp.check('blink_strict', 'админ своего учреждения меняет', s_adm_upd = 'ok:1', s_adm_upd);
  perform pg_temp.check('blink_strict', 'после правки: своё — true, у другого учреждения — прежнее (true)',
    s_after = 'true' and s_other_after = 'true',
    coalesce(s_after, 'null') || ' · ' || coalesce(s_other_after, 'null'));
end;
$$;

-- =============================================================================
-- Память Blink (миграция 20261126120000_blink_memory): blink_memory — факты
-- пользователя. Читает и удаляет только владелец; другой студент,
-- преподаватель, админ, студент другого учреждения, anon — не видят и не
-- удаляют. Вставка и изменение — только сервер (клиенту закрыты); база не
-- принимает ИИН, телефон, карту, email, чужое учреждение, выключенную память
-- (у пользователя или учреждения). Не больше 40 фактов — вытесняются «other»
-- и давние. Флаг пользователя — только set_my_blink_memory, флаг учреждения —
-- только админ своего учреждения. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  oth constant text := 'memory.other@rls.test';
  far constant text := 'memory.far@rls.test';
  u_oth constant uuid := 'c0000000-0000-4000-8000-0000000001e1';
  u_far constant uuid := 'c0000000-0000-4000-8000-0000000001e2';
  i2 uuid := gen_random_uuid();
  adm text;
  v_inst uuid;
  v_suid uuid;
  v_tuid uuid;
  v_fact uuid;
  v_oth_fact uuid;
  m_err text;
  m_defaults text;
  m_own text;
  m_oth text;
  m_tea text;
  m_adm text;
  m_far text;
  m_anon text;
  m_ins text;
  m_upd text;
  m_del_oth text;
  m_del_far text;
  m_del_own text;
  m_iin text;
  m_phone text;
  m_card text;
  m_email text;
  m_date text;
  m_foreign text;
  m_admin_row text;
  m_trim text;
  m_trim_other text;
  m_off_user text;
  m_off_inst text;
  m_flag_own text;
  m_flag_direct text;
  m_inst_stu text;
  m_inst_adm text;
begin
  select s.profile_id, s.institution_id into v_suid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.profile_id into v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_suid is null or v_tuid is null or adm is null
     or to_regclass('public.blink_memory') is null then
    perform pg_temp.check('blink_memory', 'память Blink', null,
      'нет тестовых аккаунтов или таблицы blink_memory — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    select (select blink_memory_enabled::text from public.profiles where id = v_suid) || ' · ' ||
           (select blink_memory_allowed::text from public.institution_settings where institution_id = v_inst)
      into m_defaults;
    insert into public.institutions (id, name) values (i2, 'rls-test: память Blink');
    insert into public.institution_settings (institution_id, name) values (i2, 'rls-test 2');
    insert into auth.users (id, email) values (u_oth, oth), (u_far, far);
    update public.profiles set institution_id = v_inst, role = 'student' where id = u_oth;
    update public.profiles set institution_id = i2, role = 'student' where id = u_far;

    -- Факты — как от сервера (секретный ключ, мимо RLS)
    insert into public.blink_memory (institution_id, profile_id, fact, category)
    values (v_inst, v_suid, 'С философией плохо — объяснять проще', 'weak_subject')
    returning id into v_fact;
    insert into public.blink_memory (institution_id, profile_id, fact, category)
    values (v_inst, u_oth, 'Готовлюсь к ГКС', 'goal') returning id into v_oth_fact;
    insert into public.blink_memory (institution_id, profile_id, fact, category)
    values (i2, u_far, 'Хочу сдать сессию', 'goal');
    -- Учебный год и дата — не личные данные
    insert into public.blink_memory (institution_id, profile_id, fact, category)
    values (v_inst, v_suid, 'Сессия 2025-2026, экзамен 15.12.2026', 'plan');
    m_date := 'ok';

    m_own := pg_temp.val(stu, 'select count(*) from public.blink_memory');
    m_oth := pg_temp.val(stu, format('select count(*) from public.blink_memory where profile_id = %L', u_oth));
    m_tea := pg_temp.val(tea, 'select count(*) from public.blink_memory');
    m_adm := pg_temp.val(adm, 'select count(*) from public.blink_memory');
    m_far := pg_temp.val(far, format('select count(*) from public.blink_memory where profile_id <> %L', u_far));
    m_anon := pg_temp.val(null, 'select count(*) from public.blink_memory');
    m_ins := pg_temp.run(stu, format(
      'insert into public.blink_memory (institution_id, profile_id, fact) values (%L, %L, ''x'')', v_inst, v_suid));
    m_upd := pg_temp.run(stu, format(
      'update public.blink_memory set fact = ''x'' where id = %L', v_fact));
    m_del_oth := pg_temp.run(stu, format('delete from public.blink_memory where id = %L', v_oth_fact));
    m_del_far := pg_temp.run(far, format('delete from public.blink_memory where id = %L', v_fact));

    -- Личные данные и чужое учреждение база не принимает
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (v_inst, v_suid, 'Мой ИИН 050401300123');
      m_iin := 'ok';
    exception when others then m_iin := 'error:' || sqlerrm; end;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (v_inst, v_suid, 'Телефон +7 (701) 234-56-78');
      m_phone := 'ok';
    exception when others then m_phone := 'error:' || sqlerrm; end;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (v_inst, v_suid, 'Карта 4400 4301 2345 6789');
      m_card := 'ok';
    exception when others then m_card := 'error:' || sqlerrm; end;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (v_inst, v_suid, 'Почта d.s@mail.kz');
      m_email := 'ok';
    exception when others then m_email := 'error:' || sqlerrm; end;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (i2, v_suid, 'Готовлюсь к сессии');
      m_foreign := 'ok';
    exception when others then m_foreign := 'error:' || sqlerrm; end;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact)
      select v_inst, p.id, 'Готовлюсь к сессии' from public.profiles p
        join auth.users u on u.id = p.id where lower(u.email) = adm;
      m_admin_row := 'ok';
    exception when others then m_admin_row := 'error:' || sqlerrm; end;

    -- Лимит 40: 39 «other» + 3 «goal» → остаются 40, вытеснены давние «other»
    insert into public.blink_memory (institution_id, profile_id, fact, category, created_at)
    select v_inst, u_oth, 'rls-test факт ' || g.i, 'other', now() from generate_series(1, 39) g(i);
    insert into public.blink_memory (institution_id, profile_id, fact, category)
    values (v_inst, u_oth, 'Цель 1', 'goal'), (v_inst, u_oth, 'Цель 2', 'goal');
    select count(*)::text, (select count(*) from public.blink_memory
                             where profile_id = u_oth and category <> 'other')::text
      into m_trim, m_trim_other
      from public.blink_memory where profile_id = u_oth;

    -- Флаг пользователя: только свой, через RPC; выключен — база не пишет
    m_flag_direct := pg_temp.run(stu, 'update public.profiles set blink_memory_enabled = false where id = auth.uid()');
    perform pg_temp.login(stu);
    perform public.set_my_blink_memory(false);
    reset role;
    perform pg_temp.clear_claims();
    select blink_memory_enabled::text into m_flag_own from public.profiles where id = v_suid;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (v_inst, v_suid, 'Готовлюсь к сессии');
      m_off_user := 'ok';
    exception when others then m_off_user := 'error:' || sqlerrm; end;

    -- Флаг учреждения: студент не меняет, админ — меняет; выключен — не пишет
    m_inst_stu := pg_temp.run(stu, 'update public.institution_settings set blink_memory_allowed = false');
    m_inst_adm := pg_temp.run(adm, 'update public.institution_settings set blink_memory_allowed = false');
    -- run откатывает свой запрос — выключаем ещё раз до конца подтранзакции
    update public.institution_settings set blink_memory_allowed = false where institution_id = v_inst;
    begin
      insert into public.blink_memory (institution_id, profile_id, fact) values (v_inst, u_oth, 'Хочу ГКС');
      m_off_inst := 'ok';
    exception when others then m_off_inst := 'error:' || sqlerrm; end;

    -- Удалить своё студент может и при выключенной памяти
    m_del_own := pg_temp.run(stu, format('delete from public.blink_memory where id = %L', v_fact));

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then m_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('blink_memory', 'сценарии выполнились без ошибок', m_err is null, m_err);
  perform pg_temp.check('blink_memory', 'по умолчанию память включена у пользователя и в учреждении',
    m_defaults = 'true · true', m_defaults);
  perform pg_temp.check('blink_memory', 'студент видит свои факты', m_own = '2', m_own);
  perform pg_temp.check('blink_memory', 'студент не видит факты другого студента', m_oth = '0', m_oth);
  perform pg_temp.check('blink_memory', 'преподаватель не видит факты студентов', m_tea = '0', m_tea);
  perform pg_temp.check('blink_memory', 'админ учреждения не видит факты', m_adm = '0', m_adm);
  perform pg_temp.check('blink_memory', 'студент другого учреждения не видит чужие факты', m_far = '0', m_far);
  perform pg_temp.check('blink_memory', 'anon не видит факты', m_anon = '0' or m_anon like 'error:%', m_anon);
  perform pg_temp.check('blink_memory', 'клиент не вставляет факт (только сервер)', m_ins like 'error:%permission denied%', m_ins);
  perform pg_temp.check('blink_memory', 'клиент не меняет факт (только сервер)', m_upd like 'error:%permission denied%', m_upd);
  perform pg_temp.check('blink_memory', 'чужой факт не удалить', pg_temp.denied(m_del_oth), m_del_oth);
  perform pg_temp.check('blink_memory', 'факт из другого учреждения не удалить', pg_temp.denied(m_del_far), m_del_far);
  perform pg_temp.check('blink_memory', 'свой факт удаляется (и при выключенной памяти)', m_del_own = 'ok:1', m_del_own);
  perform pg_temp.check('blink_memory', 'ИИН не принимается', m_iin like 'error:%blink_memory_no_pii%', m_iin);
  perform pg_temp.check('blink_memory', 'телефон не принимается', m_phone like 'error:%blink_memory_no_pii%', m_phone);
  perform pg_temp.check('blink_memory', 'номер карты не принимается', m_card like 'error:%blink_memory_no_pii%', m_card);
  perform pg_temp.check('blink_memory', 'email не принимается', m_email like 'error:%blink_memory_no_pii%', m_email);
  perform pg_temp.check('blink_memory', 'дата и учебный год — принимаются', m_date = 'ok', m_date);
  perform pg_temp.check('blink_memory', 'факт с чужим учреждением не записать', m_foreign like 'error:%', m_foreign);
  perform pg_temp.check('blink_memory', 'админу память не пишется', m_admin_row like 'error:%', m_admin_row);
  perform pg_temp.check('blink_memory', 'не больше 40 фактов, вытесняются «other»',
    m_trim = '40' and m_trim_other = '3', m_trim || ' · не other: ' || m_trim_other);
  perform pg_temp.check('blink_memory', 'флаг напрямую не меняется (только set_my_blink_memory)',
    pg_temp.denied(m_flag_direct), m_flag_direct);
  perform pg_temp.check('blink_memory', 'set_my_blink_memory выключает свою память', m_flag_own = 'false', m_flag_own);
  perform pg_temp.check('blink_memory', 'память выключена пользователем — база не пишет', m_off_user like 'error:%выключена%', m_off_user);
  perform pg_temp.check('blink_memory', 'студент не меняет флаг учреждения', pg_temp.denied(m_inst_stu), m_inst_stu);
  perform pg_temp.check('blink_memory', 'админ меняет флаг своего учреждения', m_inst_adm = 'ok:1', m_inst_adm);
  perform pg_temp.check('blink_memory', 'память выключена учреждением — база не пишет', m_off_inst like 'error:%выключена%', m_off_inst);
end;
$$;

-- =============================================================================
-- Фон кабинета (миграция 20261203120000_ui_prefs): ui_prefs — строка на
-- профиль. Читает только владелец: преподаватель, админ учреждения, anon —
-- не видят. Пишет только set_my_background (свой профиль, учреждение из
-- профиля); прямых insert / update / delete у клиента нет; размытие 0–30,
-- затемнение 0–75, фон — только null или 'photo' (миграция
-- 20261208120000_student_background_photo: готовых фонов больше нет), 'photo'
-- — только с загруженным фото. null — «Без фона». Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  v_inst uuid;
  v_suid uuid;
  u_err text;
  u_saved text;
  u_own text;
  u_tea text;
  u_adm text;
  u_anon text;
  u_ins text;
  u_upd text;
  u_del text;
  u_bad_id text;
  u_blur text;
  u_dim text;
  u_anon_rpc text;
  u_reset text;
  u_tea_own text;
  u_no_photo text;
begin
  select s.profile_id, s.institution_id into v_suid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_suid is null or adm is null or to_regclass('public.ui_prefs') is null then
    perform pg_temp.check('ui_prefs', 'фон кабинета', null,
      'нет тестовых аккаунтов или таблицы ui_prefs — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;

    -- Фото уже загружено (как после upload в student-backgrounds)
    insert into storage.objects (bucket_id, name, owner)
    values ('student-backgrounds', v_suid || '/bg.webp', v_suid);
    u_no_photo := pg_temp.run(stu, 'select public.set_my_background(''photo'', 24, 60)');
    perform pg_temp.login(stu);
    perform public.set_my_background_photo(v_suid || '/bg.webp', 1765000000000);
    perform public.set_my_background('photo', 24, 60);
    reset role;
    perform pg_temp.clear_claims();
    select concat_ws(' · ', background_id, background_blur, background_dim, (institution_id = v_inst)::text)
      into u_saved from public.ui_prefs where profile_id = v_suid;

    u_own := pg_temp.val(stu, 'select background_id from public.ui_prefs');
    u_tea := pg_temp.val(tea, format('select count(*) from public.ui_prefs where profile_id = %L', v_suid));
    u_adm := pg_temp.val(adm, format('select count(*) from public.ui_prefs where profile_id = %L', v_suid));
    u_anon := pg_temp.val(null, 'select count(*) from public.ui_prefs');
    u_ins := pg_temp.run(tea, format(
      'insert into public.ui_prefs (institution_id, profile_id, background_blur) values (%L, %L, 10)', v_inst, v_suid));
    u_upd := pg_temp.run(stu, 'update public.ui_prefs set background_dim = 0');
    u_del := pg_temp.run(stu, 'delete from public.ui_prefs');
    u_bad_id := pg_temp.run(stu, 'select public.set_my_background(''0894'', 20, 40)');
    u_blur := pg_temp.run(stu, 'select public.set_my_background(''photo'', 31, 40)');
    u_dim := pg_temp.run(stu, 'select public.set_my_background(''photo'', 20, 80)');
    u_anon_rpc := pg_temp.run(null, 'select public.set_my_background(null, 20, 40)');
    -- Преподаватель пишет только свою строку — студенческая не меняется
    perform pg_temp.login(tea);
    perform public.set_my_background(null, 10, 50);
    reset role;
    perform pg_temp.clear_claims();
    select count(*)::text || ' · ' || (select background_id from public.ui_prefs where profile_id = v_suid)
      into u_tea_own from public.ui_prefs;

    perform pg_temp.login(stu);
    perform public.set_my_background(null, 20, 35);
    reset role;
    perform pg_temp.clear_claims();
    select coalesce(background_id, 'null') into u_reset from public.ui_prefs where profile_id = v_suid;

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then u_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('ui_prefs', 'сценарии выполнились без ошибок', u_err is null, u_err);
  perform pg_temp.check('ui_prefs', '«Своё фото» без загруженного фото — отказ',
    u_no_photo like 'error:%Сначала загрузите фото%', u_no_photo);
  perform pg_temp.check('ui_prefs', 'set_my_background сохраняет свой фон (учреждение — из профиля)',
    u_saved = 'photo · 24 · 60 · true', u_saved);
  perform pg_temp.check('ui_prefs', 'студент видит свой фон', u_own = 'photo', u_own);
  perform pg_temp.check('ui_prefs', 'преподаватель не видит фон студента', u_tea = '0', u_tea);
  perform pg_temp.check('ui_prefs', 'админ учреждения не видит фон студента', u_adm = '0', u_adm);
  perform pg_temp.check('ui_prefs', 'anon не видит', u_anon = '0' or u_anon like 'error:%', u_anon);
  perform pg_temp.check('ui_prefs', 'клиент не вставляет строку напрямую', u_ins like 'error:%permission denied%', u_ins);
  perform pg_temp.check('ui_prefs', 'клиент не меняет строку напрямую', pg_temp.denied(u_upd), u_upd);
  perform pg_temp.check('ui_prefs', 'клиент не удаляет строку напрямую', pg_temp.denied(u_del), u_del);
  perform pg_temp.check('ui_prefs', 'готовый фон из прежней коллекции — отказ', u_bad_id like 'error:%Неизвестный фон%', u_bad_id);
  perform pg_temp.check('ui_prefs', 'размытие вне 0–30 — отказ', u_blur like 'error:%', u_blur);
  perform pg_temp.check('ui_prefs', 'затемнение вне 0–75 — отказ', u_dim like 'error:%', u_dim);
  perform pg_temp.check('ui_prefs', 'anon не вызывает set_my_background', u_anon_rpc like 'error:%', u_anon_rpc);
  perform pg_temp.check('ui_prefs', 'другой пользователь пишет только свою строку', u_tea_own = '2 · photo', u_tea_own);
  perform pg_temp.check('ui_prefs', 'null — снова «Без фона»', u_reset = 'null', u_reset);
end;
$$;

-- =============================================================================
-- Своё фото фона (миграция 20261208120000_student_background_photo): приватный
-- бакет student-backgrounds, путь {uid}/bg.webp | {uid}/bg.jpg. Студент
-- читает, загружает, заменяет и удаляет только своё; фото другого студента
-- своего учреждения и другого учреждения — не читает, не меняет, не удаляет,
-- в чужую папку не загружает; другое имя файла — нет; преподаватель и админ
-- фото не загружают и чужое не видят; anon — ничего. set_my_background_photo —
-- только свой путь и только загруженный файл; null — фото и выбор сброшены.
-- Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  oth constant text := 'bg.other@rls.test';
  far constant text := 'bg.far@rls.test';
  u_oth constant uuid := 'c0000000-0000-4000-8000-0000000000e1';
  u_far constant uuid := 'c0000000-0000-4000-8000-0000000000e2';
  i2 uuid := gen_random_uuid();
  adm text;
  v_inst uuid;
  v_suid uuid;
  v_tuid uuid;
  s_err text;
  s_bucket text;
  s_own text;
  s_oth text;
  s_far text;
  s_tea text;
  s_adm text;
  s_anon text;
  s_up_own text;
  s_up_name text;
  s_up_oth text;
  s_up_tea text;
  s_upd_own text;
  s_upd_oth text;
  s_del_oth text;
  s_del_far text;
  s_del_own text;
  s_rpc_oth text;
  s_rpc_missing text;
  s_rpc_tea text;
  s_rpc_ok text;
  s_rpc_null text;
begin
  select s.profile_id, s.institution_id into v_suid, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.profile_id into v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_suid is null or v_tuid is null or adm is null
     or not exists (select 1 from storage.buckets where id = 'student-backgrounds') then
    perform pg_temp.check('student_backgrounds', 'своё фото фона', null,
      'нет тестовых аккаунтов или бакета student-backgrounds — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    insert into public.institutions (id, name) values (i2, 'rls-test: фото фона');
    insert into auth.users (id, email) values (u_oth, oth), (u_far, far);
    update public.profiles set institution_id = v_inst, role = 'student' where id = u_oth;
    update public.profiles set institution_id = i2, role = 'student' where id = u_far;
    insert into storage.objects (bucket_id, name, owner) values
      ('student-backgrounds', v_suid || '/bg.webp', v_suid),
      ('student-backgrounds', u_oth || '/bg.webp', u_oth),
      ('student-backgrounds', u_far || '/bg.jpg', u_far);

    select public || ' ' || file_size_limit || ' ' || array_to_string(allowed_mime_types, ',')
      into s_bucket from storage.buckets where id = 'student-backgrounds';

    s_own := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''student-backgrounds'' and name = %L', v_suid || '/bg.webp'));
    s_oth := pg_temp.val(stu, format(
      'select count(*) from storage.objects where bucket_id = ''student-backgrounds'' and name = %L', u_oth || '/bg.webp'));
    s_far := pg_temp.val(far, format(
      'select count(*) from storage.objects where bucket_id = ''student-backgrounds'' and name = %L', v_suid || '/bg.webp'));
    s_tea := pg_temp.val(tea,
      'select count(*) from storage.objects where bucket_id = ''student-backgrounds''');
    s_adm := pg_temp.val(adm,
      'select count(*) from storage.objects where bucket_id = ''student-backgrounds''');
    s_anon := pg_temp.val(null,
      'select count(*) from storage.objects where bucket_id = ''student-backgrounds''');

    s_up_own := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''student-backgrounds'', %L, auth.uid())',
      v_suid || '/bg.jpg'));
    s_up_name := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''student-backgrounds'', %L, auth.uid())',
      v_suid || '/other.webp'));
    s_up_oth := pg_temp.run(stu, format(
      'insert into storage.objects (bucket_id, name, owner) values (''student-backgrounds'', %L, auth.uid())',
      u_oth || '/bg.jpg'));
    s_up_tea := pg_temp.run(tea, format(
      'insert into storage.objects (bucket_id, name, owner) values (''student-backgrounds'', %L, auth.uid())',
      v_tuid || '/bg.webp'));
    s_upd_own := pg_temp.run(stu, format(
      'update storage.objects set name = name where bucket_id = ''student-backgrounds'' and name = %L', v_suid || '/bg.webp'));
    s_upd_oth := pg_temp.run(stu, format(
      'update storage.objects set name = name where bucket_id = ''student-backgrounds'' and name = %L', u_oth || '/bg.webp'));
    s_del_oth := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''student-backgrounds'' and name = %L', u_oth || '/bg.webp'));
    s_del_far := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''student-backgrounds'' and name = %L', u_far || '/bg.jpg'));
    s_del_own := pg_temp.run(stu, format(
      'delete from storage.objects where bucket_id = ''student-backgrounds'' and name = %L', v_suid || '/bg.webp'));

    s_rpc_oth := pg_temp.run(stu, format(
      'select public.set_my_background_photo(%L, 1)', u_oth || '/bg.webp'));
    s_rpc_missing := pg_temp.run(stu, format(
      'select public.set_my_background_photo(%L, 1)', v_suid || '/bg.jpg'));
    s_rpc_tea := pg_temp.run(tea, format(
      'select public.set_my_background_photo(%L, 1)', v_tuid || '/bg.webp'));

    perform pg_temp.login(stu);
    perform public.set_my_background_photo(v_suid || '/bg.webp', 1765000000000);
    reset role;
    perform pg_temp.clear_claims();
    select concat_ws(' · ', background_id, (background_photo = v_suid || '/bg.webp')::text, background_photo_version)
      into s_rpc_ok from public.ui_prefs where profile_id = v_suid;

    perform pg_temp.login(stu);
    perform public.set_my_background_photo(null, null);
    reset role;
    perform pg_temp.clear_claims();
    select concat_ws(' · ', coalesce(background_id, 'null'), coalesce(background_photo, 'null'))
      into s_rpc_null from public.ui_prefs where profile_id = v_suid;

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then s_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('student_backgrounds', 'сценарии выполнились без ошибок', s_err is null, s_err);
  perform pg_temp.check('student_backgrounds', 'бакет приватный, до 1 МБ, только WebP и JPEG',
    s_bucket = 'false 1048576 image/webp,image/jpeg', s_bucket);
  perform pg_temp.check('student_backgrounds', 'студент видит своё фото', s_own = '1', s_own);
  perform pg_temp.check('student_backgrounds', 'фото другого студента своего учреждения не видно', s_oth = '0', s_oth);
  perform pg_temp.check('student_backgrounds', 'студент другого учреждения не видит', s_far = '0', s_far);
  perform pg_temp.check('student_backgrounds', 'преподаватель не видит фото студентов', s_tea = '0', s_tea);
  perform pg_temp.check('student_backgrounds', 'админ не видит фото студентов', s_adm = '0', s_adm);
  perform pg_temp.check('student_backgrounds', 'anon не видит', s_anon = '0' or s_anon like 'error:%', s_anon);
  perform pg_temp.check('student_backgrounds', 'загрузка в свою папку — да', s_up_own = 'ok:1', s_up_own);
  perform pg_temp.check('student_backgrounds', 'другое имя файла — нет', s_up_name like 'error:%', s_up_name);
  perform pg_temp.check('student_backgrounds', 'в чужую папку — нет', s_up_oth like 'error:%', s_up_oth);
  perform pg_temp.check('student_backgrounds', 'преподаватель фото фона не загружает', s_up_tea like 'error:%', s_up_tea);
  perform pg_temp.check('student_backgrounds', 'замена своего (upsert) — да', s_upd_own = 'ok:1', s_upd_own);
  perform pg_temp.check('student_backgrounds', 'чужое не меняется', pg_temp.denied(s_upd_oth), s_upd_oth);
  perform pg_temp.check('student_backgrounds', 'чужое своего учреждения не удаляется', pg_temp.denied(s_del_oth), s_del_oth);
  perform pg_temp.check('student_backgrounds', 'другого учреждения не удаляется', pg_temp.denied(s_del_far), s_del_far);
  perform pg_temp.check('student_backgrounds', 'своё удаляется', s_del_own = 'ok:1', s_del_own);
  perform pg_temp.check('student_backgrounds', 'set_my_background_photo: чужой путь — отказ', s_rpc_oth like 'error:%', s_rpc_oth);
  perform pg_temp.check('student_backgrounds', 'set_my_background_photo: файл не загружен — отказ',
    s_rpc_missing like 'error:%не загружено%', s_rpc_missing);
  perform pg_temp.check('student_backgrounds', 'set_my_background_photo: преподаватель — отказ', s_rpc_tea like 'error:%', s_rpc_tea);
  perform pg_temp.check('student_backgrounds', 'загруженное фото сразу выбрано, путь и версия сохранены',
    s_rpc_ok = 'photo · true · 1765000000000', s_rpc_ok);
  perform pg_temp.check('student_backgrounds', 'null — фото и выбор сброшены', s_rpc_null = 'null · null', s_rpc_null);
end;
$$;

-- =============================================================================
-- Экзамены и банк вопросов (миграции 20261128120000_exams,
-- 20261130120000_exam_bank): студент читает только экзамены своей группы и не
-- пишет; преподаватель только читает (свои группы и где назначен) — создаёт,
-- меняет и удаляет админ; другое учреждение и anon — ничего. Тексты чистятся
-- («**»), конец позже начала, модуль — той же группы. Материалы (банк) правят
-- назначенный преподаватель и админ; студенту таблицы банка закрыты, черновик
-- не виден, пул — без ключей; опубликовать нельзя с вопросом без ответа или
-- неподтверждённым ответом ИИ; публикация — уведомление группе. Тренировку
-- проверяет и пишет только база (check_exam_answer, submit_exam_practice).
-- Напоминания за 3 дня и 1 день, удалённый экзамен убирает их. Всё
-- откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  far constant text := 'exams.far@rls.test';
  u_far constant uuid := 'c0000000-0000-4000-8000-0000000001f1';
  i2 uuid := gen_random_uuid();
  adm text;
  v_inst uuid;
  v_suid uuid;
  v_sid text;
  v_group text;
  v_tid text;
  v_subject text;
  v_other text;
  v_other_module uuid;
  v_bank uuid;
  q1 uuid;
  q2 uuid;
  q3 uuid;
  q4 uuid;
  q_draft uuid;
  e1 uuid;
  e2 uuid;
  e_other uuid;
  x_err text;
  x_stu_own text;
  x_stu_other text;
  x_stu_ins text;
  x_stu_upd text;
  x_stu_del text;
  x_tea_own text;
  x_tea_ins text;
  x_tea_upd text;
  x_tea_del text;
  x_tea_upd_other text;
  x_adm text;
  x_adm_ins text;
  x_bank_imp text;
  x_ai_unconfirmed text;
  x_tea_imp_other text;
  x_tea_bank_other text;
  x_stu_imp text;
  x_stu_bank text;
  x_stu_q_upd text;
  x_far_bank text;
  x_editor text;
  x_ai_insert text;
  x_bad_correct text;
  x_pool_draft text;
  x_pub_missing text;
  x_pub_ai text;
  x_pub text;
  x_pub_notify text;
  x_pub_unready text;
  x_check text;
  x_check_tea text;
  x_check_other text;
  x_adm_imp text;
  x_submit_draft text;
  x_quota_stu text;
  x_quota_tea text;
  x_far text;
  x_anon text;
  x_clean text;
  x_time text;
  x_module text;
  x_pool text;
  x_pool_other text;
  x_pool_far text;
  x_pool_tea text;
  x_submit text;
  x_submit_tea text;
  x_attempts_stu text;
  x_attempts_tea text;
  x_attempts_far text;
  x_attempt_ins text;
  x_remind text;
  x_inbox text;
  x_inbox_after text;
  x_resched text;
  x_renotify text;
  x_skip text;
  x_nodate text;
begin
  select s.profile_id, s.institution_id, s.id, s.group_id into v_suid, v_inst, v_sid, v_group
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id into v_tid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  select l.subject_id into v_subject from public.lessons l
   where l.institution_id = v_inst and l.group_id = v_group and l.teacher_id = v_tid
   order by l.day, l.slot limit 1;
  -- Группа, которую преподаватель не ведёт
  select g.id into v_other from public.groups g
   where g.institution_id = v_inst and g.id <> v_group
     and not exists (select 1 from public.lessons l where l.institution_id = v_inst
                      and l.group_id = g.id and l.teacher_id = v_tid)
     and not exists (select 1 from public.curriculum c where c.institution_id = v_inst
                      and c.group_id = g.id and c.teacher_id = v_tid)
   order by g.id limit 1;
  if v_suid is null or v_tid is null or adm is null or v_subject is null or v_other is null
     or to_regclass('public.exams') is null then
    perform pg_temp.check('exams', 'экзамены', null,
      'нет тестовых аккаунтов, пары преподавателя у группы студента или таблицы exams — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    insert into public.institutions (id, name) values (i2, 'rls-test: экзамены');
    insert into auth.users (id, email) values (u_far, far);
    update public.profiles set institution_id = i2, role = 'student' where id = u_far;

    -- Модуль чужой группы — только для проверки exams_clean (module_id больше
    -- нигде не используется)
    insert into public.modules (institution_id, teacher_id, group_id, subject_id, title)
    values (v_inst, v_tid, v_other, v_subject, 'rls-test модуль чужой группы') returning id into v_other_module;

    -- e1 — группа студента, назначен преподаватель; e2 — та же группа, без
    -- назначенного; e_other — чужая группа
    insert into public.exams (institution_id, group_id, subject, kind, format, date, starts_at, ends_at, room, teacher_id)
    values (v_inst, v_group, '**rls-test   Философия**', 'exam', 'computer_test',
            (now() at time zone 'Asia/Almaty')::date + 3, '09:00', '11:00', '2.4-305', v_tid)
    returning id into e1;
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
    values (v_inst, v_group, 'rls-test без преподавателя', date '2026-12-16', '09:00', '10:00')
    returning id into e2;
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
    values (v_inst, v_other, 'rls-test чужая группа', date '2026-12-15', '09:00', '10:00')
    returning id into e_other;
    select subject into x_clean from public.exams where id = e1;

    begin
      insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
      values (v_inst, v_group, 'rls-test', date '2026-12-15', '10:00', '09:00');
      x_time := 'ok';
    exception when others then x_time := 'error:' || sqlerrm; end;
    begin
      insert into public.exams (institution_id, group_id, subject, module_id, date, starts_at, ends_at)
      values (v_inst, v_group, 'rls-test', v_other_module, date '2026-12-15', '09:00', '10:00');
      x_module := 'ok';
    exception when others then x_module := 'error:' || sqlerrm; end;

    x_stu_own := pg_temp.val(stu, format('select count(*) from public.exams where id = %L', e1));
    x_stu_other := pg_temp.val(stu, format('select count(*) from public.exams where id = %L', e_other));
    x_stu_ins := pg_temp.run(stu, format(
      'insert into public.exams (group_id, subject, date, starts_at, ends_at) values (%L, ''x'', date ''2026-12-20'', ''09:00'', ''10:00'')', v_group));
    x_stu_upd := pg_temp.run(stu, format('update public.exams set room = ''1'' where id = %L', e1));
    x_stu_del := pg_temp.run(stu, format('delete from public.exams where id = %L', e1));
    x_tea_own := pg_temp.val(tea, format('select count(*) from public.exams where id in (%L, %L, %L)', e1, e2, e_other));
    x_tea_ins := pg_temp.run(tea, format(
      'insert into public.exams (group_id, subject, date, starts_at, ends_at) values (%L, ''rls-test преп'', date ''2026-12-20'', ''09:00'', ''10:00'')', v_group));
    x_tea_upd := pg_temp.run(tea, format('update public.exams set room = ''1'' where id = %L', e1));
    x_tea_del := pg_temp.run(tea, format('delete from public.exams where id = %L', e1));
    x_tea_upd_other := pg_temp.run(tea, format('update public.exams set room = ''1'' where id = %L', e_other));
    x_adm := pg_temp.val(adm, format('select count(*) from public.exams where id in (%L, %L, %L)', e1, e2, e_other));
    x_adm_ins := pg_temp.run(adm, format(
      'insert into public.exams (group_id, subject, date, starts_at, ends_at, teacher_id) values (%L, ''rls-test админ'', date ''2026-12-20'', ''09:00'', ''10:00'', %L)', v_group, v_tid));
    x_far := pg_temp.val(far, format('select count(*) from public.exams where institution_id = %L', v_inst));
    x_anon := pg_temp.val(null, 'select count(*) from public.exams');

    -- Банк e1: преподаватель импортирует 4 вопроса (2 с ответом, 1 ответ ИИ,
    -- 1 без ответа)
    perform pg_temp.login(tea);
    x_bank_imp := public.exam_bank_import(e1, jsonb_build_array(
      jsonb_build_object('text', '1 + 1?', 'options', jsonb_build_array('1', '2'), 'correct', 1,
                         'topic', 'Арифметика', 'explanation', 'Один плюс один — два'),
      jsonb_build_object('text', '2 + 2?', 'options', jsonb_build_array('4', '5'), 'correct', 0,
                         'topic', 'Арифметика'),
      jsonb_build_object('text', '3 + 3?', 'options', jsonb_build_array('6', '7'), 'correct', 0,
                         'answer_source', 'ai', 'ai_confidence', 'high'),
      jsonb_build_object('text', 'Столица?', 'options', jsonb_build_array('А', 'Б')))) ->> 'added';
    reset role;
    perform pg_temp.clear_claims();
    select b.id into v_bank from public.exam_banks b where b.exam_id = e1;
    select id into q1 from public.exam_bank_questions where bank_id = v_bank and text = '1 + 1?';
    select id into q2 from public.exam_bank_questions where bank_id = v_bank and text = '2 + 2?';
    select id into q3 from public.exam_bank_questions where bank_id = v_bank and text = '3 + 3?';
    select id into q4 from public.exam_bank_questions where bank_id = v_bank and text = 'Столица?';
    select confirmed::text into x_ai_unconfirmed from public.exam_bank_questions where id = q3;

    -- Чужие материалы: преподаватель не назначен на e2, студент и другое
    -- учреждение — ничего
    x_tea_imp_other := pg_temp.run(tea, format(
      'select public.exam_bank_import(%L, ''[{"text": "x?", "options": ["a", "b"]}]''::jsonb)', e2));
    x_tea_bank_other := pg_temp.run(tea, format('insert into public.exam_banks (exam_id) values (%L)', e2));
    x_stu_imp := pg_temp.run(stu, format(
      'select public.exam_bank_import(%L, ''[{"text": "x?", "options": ["a", "b"]}]''::jsonb)', e1));
    x_stu_bank := pg_temp.val(stu, format(
      'select (select count(*) from public.exam_banks where exam_id = %L) || '':'' || (select count(*) from public.exam_bank_questions)', e1));
    x_stu_q_upd := pg_temp.run(stu, format('update public.exam_bank_questions set correct = 0 where id = %L', q1));
    x_far_bank := pg_temp.val(far, format(
      'select (select count(*) from public.exam_banks where institution_id = %L) || '':'' || (select count(*) from public.exam_bank_questions where institution_id = %L)', v_inst, v_inst));
    x_editor := pg_temp.val(tea, format('select public.exam_bank_editor(%L) || '':'' || public.exam_bank_editor(%L)', e1, e2))
      || '/' || pg_temp.val(stu, format('select public.exam_bank_editor(%L)', e1))
      || '/' || pg_temp.val(far, format('select public.exam_bank_editor(%L)', e1))
      || '/' || pg_temp.val(adm, format('select public.exam_bank_editor(%L)', e2));
    x_ai_insert := pg_temp.val(tea, format($q$
      with x as (insert into public.exam_bank_questions (bank_id, text, options, correct, answer_source, ai_confidence, confirmed)
                 values (%L, 'ИИ?', '["a", "b"]', 0, 'ai', 'high', true) returning confirmed)
      select confirmed::text from x$q$, v_bank));
    x_bad_correct := pg_temp.run(tea, format(
      'update public.exam_bank_questions set correct = 5 where id = %L', q4));

    -- Черновик студенту не виден
    x_pool_draft := pg_temp.val(stu, format(
      'select (p ->> ''published'') || '':'' || jsonb_array_length(p -> ''questions'') from (select public.exam_practice_pool(%L) p) x', e1));

    -- Публикация: есть вопрос без ответа → нет; ответ ИИ не подтверждён → нет
    x_pub_missing := pg_temp.run(tea, format('update public.exam_banks set status = ''published'' where id = %L', v_bank));
    perform pg_temp.login(tea);
    update public.exam_bank_questions set correct = 0 where id = q4;
    reset role;
    perform pg_temp.clear_claims();
    x_pub_ai := pg_temp.run(tea, format('update public.exam_banks set status = ''published'' where id = %L', v_bank));
    delete from public.inbox where profile_id = v_suid and kind = 'exam';
    perform pg_temp.login(tea);
    update public.exam_bank_questions set confirmed = true where id = q3;
    update public.exam_banks set status = 'published' where id = v_bank;
    reset role;
    perform pg_temp.clear_claims();
    select status into x_pub from public.exam_banks where id = v_bank;
    select count(*)::text into x_pub_notify from public.inbox
     where profile_id = v_suid and kind = 'exam' and title like 'Преподаватель загрузил материалы к экзамену%';
    x_pub_unready := pg_temp.run(tea, format('update public.exam_bank_questions set correct = null where id = %L', q1));

    -- Пул опубликованного: 4 вопроса, без ключей и пояснений
    x_pool := pg_temp.val(stu, format($q$
      select jsonb_array_length(p -> 'questions') || ':' || (p -> 'questions' -> 0 ? 'correct')::text
             || ':' || (p -> 'questions' -> 0 ? 'explanation')::text || ':' || (p -> 'questions' -> 0 ->> 'topic')
        from (select public.exam_practice_pool(%L) p) x$q$, e1));
    x_pool_other := pg_temp.run(stu, format('select public.exam_practice_pool(%L)', e_other));
    x_pool_far := pg_temp.run(far, format('select public.exam_practice_pool(%L)', e1));
    x_pool_tea := pg_temp.val(tea, format(
      'select jsonb_array_length(public.exam_practice_pool(%L) -> ''questions'')', e1));
    x_check := pg_temp.val(stu, format(
      'select (r ->> ''ok'') || '':'' || (r -> ''correct'' ->> 0) || '':'' || (r ->> ''explanation'') from (select public.check_exam_answer(%L, %L, 0) r) x', e1, q1));
    x_check_tea := pg_temp.run(tea, format('select public.check_exam_answer(%L, %L, 0)', e1, q1));
    x_check_other := pg_temp.run(stu, format('select public.check_exam_answer(%L, %L, 0)', e_other, q1));

    -- Черновик e2 (админ — редактор любого экзамена учреждения)
    perform pg_temp.login(adm);
    x_adm_imp := public.exam_bank_import(e2, jsonb_build_array(
      jsonb_build_object('text', 'Черновик?', 'options', jsonb_build_array('a', 'b'), 'correct', 0))) ->> 'added';
    reset role;
    perform pg_temp.clear_claims();
    select q.id into q_draft from public.exam_bank_questions q
      join public.exam_banks b on b.id = q.bank_id where b.exam_id = e2;

    -- Тренировка: один верный, один неверный → 50; запись — только RPC
    perform pg_temp.login(stu);
    x_submit := (public.submit_exam_practice(e1, 'exam',
      jsonb_build_object(q1::text, '[1]'::jsonb, q2::text, '[1]'::jsonb)) ->> 'score');
    reset role;
    perform pg_temp.clear_claims();
    x_submit_tea := pg_temp.run(tea, format(
      'select public.submit_exam_practice(%L, ''training'', %L::jsonb)', e1, jsonb_build_object(q1::text, '[1]'::jsonb)));
    x_submit_draft := pg_temp.run(stu, format(
      'select public.submit_exam_practice(%L, ''training'', %L::jsonb)', e2, jsonb_build_object(q_draft::text, '[0]'::jsonb)));
    x_attempts_stu := pg_temp.val(stu, format(
      'select count(*) || '':'' || max(score) from public.exam_practice_attempts where exam_id = %L', e1));
    x_attempts_tea := pg_temp.val(tea, format(
      'select count(*) from public.exam_practice_attempts where exam_id = %L', e1));
    x_attempts_far := pg_temp.val(far, format(
      'select count(*) from public.exam_practice_attempts where institution_id = %L', v_inst));
    x_attempt_ins := pg_temp.run(stu, format(
      'insert into public.exam_practice_attempts (exam_id, student_id, mode, correct, total, score) values (%L, %L, ''exam'', 1, 1, 100)',
      e1, v_sid));

    -- Лимит ИИ банка: студенту — нет, преподавателю — да
    x_quota_stu := pg_temp.run(stu, 'select public.take_ai_quota(''exam-bank'')');
    x_quota_tea := pg_temp.val(tea, 'select public.take_ai_quota(''exam-bank'') ->> ''ok''');

    -- Напоминания: экзамен через 3 дня → студенту группы, один раз
    delete from public.inbox where profile_id = v_suid and kind = 'exam';
    perform public.notify_exam_reminders();
    perform public.notify_exam_reminders();
    select count(*)::text into x_inbox from public.inbox
     where profile_id = v_suid and kind = 'exam' and ref ->> 'examId' = e1::text;
    x_remind := (select title from public.inbox
                  where profile_id = v_suid and kind = 'exam' and ref ->> 'examId' = e1::text limit 1);
    -- Прошедший и «через 2 дня» — без напоминаний
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
    values (v_inst, v_group, 'rls-test прошёл', (now() at time zone 'Asia/Almaty')::date - 3, '09:00', '10:00'),
           (v_inst, v_group, 'rls-test через 2 дня', (now() at time zone 'Asia/Almaty')::date + 2, '09:00', '10:00');
    perform public.notify_exam_reminders();
    select count(*)::text into x_skip from public.inbox i
      join public.exams e on e.id::text = i.ref ->> 'examId'
     where i.profile_id = v_suid and i.kind = 'exam' and e.subject in ('rls-test прошёл', 'rls-test через 2 дня');
    -- Без даты экзамен не сохранить
    begin
      insert into public.exams (institution_id, group_id, subject, starts_at, ends_at)
      values (v_inst, v_group, 'rls-test без даты', '09:00', '10:00');
      x_nodate := 'ok';
    exception when others then x_nodate := 'error:' || sqlerrm; end;
    -- Перенос: прежнее напоминание убирается, по новой дате — снова одно
    update public.exams set date = (now() at time zone 'Asia/Almaty')::date + 10 where id = e1;
    select count(*)::text into x_resched from public.inbox
     where profile_id = v_suid and kind = 'exam' and ref ->> 'examId' = e1::text;
    update public.exams set date = (now() at time zone 'Asia/Almaty')::date + 3, starts_at = '10:00', ends_at = '12:00' where id = e1;
    perform public.notify_exam_reminders();
    perform public.notify_exam_reminders();
    select count(*)::text || ':' || coalesce(max(body), '') into x_renotify from public.inbox
     where profile_id = v_suid and kind = 'exam' and ref ->> 'examId' = e1::text;
    delete from public.exams where id = e1;
    select count(*)::text into x_inbox_after from public.inbox
     where profile_id = v_suid and kind = 'exam' and ref ->> 'examId' = e1::text;

    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then x_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('exams', 'сценарии выполнились без ошибок', x_err is null, x_err);
  perform pg_temp.check('exams', 'текст чистится: без «*» и лишних пробелов', x_clean = 'rls-test Философия', x_clean);
  perform pg_temp.check('exams', 'конец раньше начала — не принимается', x_time like 'error:%exams_time_order%', x_time);
  perform pg_temp.check('exams', 'модуль другой группы — не принимается', x_module like 'error:%другой группе%', x_module);
  perform pg_temp.check('exams', 'студент видит экзамен своей группы', x_stu_own = '1', x_stu_own);
  perform pg_temp.check('exams', 'студент не видит экзамен чужой группы', x_stu_other = '0', x_stu_other);
  perform pg_temp.check('exams', 'студент не создаёт экзамен', pg_temp.denied(x_stu_ins), x_stu_ins);
  perform pg_temp.check('exams', 'студент не меняет экзамен', pg_temp.denied(x_stu_upd), x_stu_upd);
  perform pg_temp.check('exams', 'студент не удаляет экзамен', pg_temp.denied(x_stu_del), x_stu_del);
  perform pg_temp.check('exams', 'преподаватель видит экзамены только своих групп', x_tea_own = '2', x_tea_own);
  perform pg_temp.check('exams', 'преподаватель не создаёт экзамен', pg_temp.denied(x_tea_ins), x_tea_ins);
  perform pg_temp.check('exams', 'преподаватель не меняет свой экзамен', pg_temp.denied(x_tea_upd), x_tea_upd);
  perform pg_temp.check('exams', 'преподаватель не удаляет свой экзамен', pg_temp.denied(x_tea_del), x_tea_del);
  perform pg_temp.check('exams', 'преподаватель не меняет экзамен чужой группы', pg_temp.denied(x_tea_upd_other), x_tea_upd_other);
  perform pg_temp.check('exams', 'админ видит экзамены учреждения', x_adm = '3', x_adm);
  perform pg_temp.check('exams', 'админ создаёт экзамен с преподавателем', x_adm_ins = 'ok:1', x_adm_ins);
  perform pg_temp.check('exams', 'другое учреждение не видит экзамены', x_far = '0', x_far);
  perform pg_temp.check('exams', 'anon не видит экзамены', x_anon = '0' or x_anon like 'error:%', x_anon);
  perform pg_temp.check('exam_bank', 'назначенный преподаватель импортирует материалы', x_bank_imp = '4', x_bank_imp);
  perform pg_temp.check('exam_bank', 'ответ ИИ при импорте — не подтверждён', x_ai_unconfirmed = 'false', x_ai_unconfirmed);
  perform pg_temp.check('exam_bank', 'ответ ИИ не вставить подтверждённым', x_ai_insert = 'false', x_ai_insert);
  perform pg_temp.check('exam_bank', 'правильный вне вариантов — не принимается', x_bad_correct like 'error:%correct_range%', x_bad_correct);
  perform pg_temp.check('exam_bank', 'преподаватель не грузит материалы в чужой экзамен', x_tea_imp_other like 'error:%Нет доступа%', x_tea_imp_other);
  perform pg_temp.check('exam_bank', 'преподаватель не создаёт банк чужого экзамена', pg_temp.denied(x_tea_bank_other), x_tea_bank_other);
  perform pg_temp.check('exam_bank', 'студент не грузит материалы', x_stu_imp like 'error:%Нет доступа%', x_stu_imp);
  perform pg_temp.check('exam_bank', 'студент не читает банк и ключи', x_stu_bank = '0:0', x_stu_bank);
  perform pg_temp.check('exam_bank', 'студент не меняет вопросы', pg_temp.denied(x_stu_q_upd), x_stu_q_upd);
  perform pg_temp.check('exam_bank', 'другое учреждение не видит банк', x_far_bank = '0:0', x_far_bank);
  perform pg_temp.check('exam_bank', 'редактор: назначенный и админ — да, остальные — нет',
    x_editor = 'true:false/false/false/true', x_editor);
  perform pg_temp.check('exam_bank', 'черновик студенту не виден', x_pool_draft = 'false:0', x_pool_draft);
  perform pg_temp.check('exam_bank', 'с вопросом без ответа не опубликовать', x_pub_missing like 'error:%без правильного ответа%', x_pub_missing);
  perform pg_temp.check('exam_bank', 'с неподтверждённым ответом ИИ не опубликовать', x_pub_ai like 'error:%ждут подтверждения%', x_pub_ai);
  perform pg_temp.check('exam_bank', 'готовый банк публикуется', x_pub = 'published', x_pub);
  perform pg_temp.check('exam_bank', 'публикация — одно уведомление студенту', x_pub_notify = '1', x_pub_notify);
  perform pg_temp.check('exam_bank', 'в опубликованном нельзя убрать ответ', x_pub_unready like 'error:%опубликованы%', x_pub_unready);
  perform pg_temp.check('exam_bank', 'пул: 4 вопроса без ключей и пояснений, с темой', x_pool = '4:false:false:Арифметика', x_pool);
  perform pg_temp.check('exams', 'пул чужой группы — «не найден»', x_pool_other like 'error:%не найден%', x_pool_other);
  perform pg_temp.check('exams', 'пул из другого учреждения — «не найден»', x_pool_far like 'error:%не найден%', x_pool_far);
  perform pg_temp.check('exams', 'преподаватель группы видит пул', x_pool_tea = '4', x_pool_tea);
  perform pg_temp.check('exam_bank', 'проверка ответа: верно ли, ключ и пояснение', x_check = 'false:1:Один плюс один — два', x_check);
  perform pg_temp.check('exam_bank', 'преподаватель не проверяет как студент', x_check_tea like 'error:%не найден%', x_check_tea);
  perform pg_temp.check('exam_bank', 'проверка ответа чужой группы — «не найден»', x_check_other like 'error:%не найден%', x_check_other);
  perform pg_temp.check('exam_bank', 'админ грузит материалы в любой экзамен', x_adm_imp = '1', x_adm_imp);
  perform pg_temp.check('exam_bank', 'вопрос черновика не засчитывается', x_submit_draft like 'error:%Нет вопросов%', x_submit_draft);
  perform pg_temp.check('exam_bank', 'лимит ИИ банка: студенту — нет', x_quota_stu like 'error:%Нет доступа%', x_quota_stu);
  perform pg_temp.check('exam_bank', 'лимит ИИ банка: преподавателю — да', x_quota_tea = 'true', x_quota_tea);
  perform pg_temp.check('exams', 'тренировку проверяет база: 1 из 2 → 50', x_submit = '50', x_submit);
  perform pg_temp.check('exams', 'преподаватель не сдаёт тренировку', x_submit_tea like 'error:%не найден%', x_submit_tea);
  perform pg_temp.check('exams', 'студент видит свою тренировку', x_attempts_stu = '1:50', x_attempts_stu);
  perform pg_temp.check('exams', 'преподаватель видит тренировки по своему экзамену', x_attempts_tea = '1', x_attempts_tea);
  perform pg_temp.check('exams', 'другое учреждение не видит тренировки', x_attempts_far = '0', x_attempts_far);
  perform pg_temp.check('exams', 'тренировку напрямую не записать', x_attempt_ins like 'error:%permission denied%', x_attempt_ins);
  perform pg_temp.check('exams', 'напоминание за 3 дня — одно', x_inbox = '1' and x_remind like 'Экзамен через 3 дня%',
    coalesce(x_inbox, 'null') || ' · ' || coalesce(x_remind, 'null'));
  perform pg_temp.check('exams', 'удалённый экзамен убирает напоминания', x_inbox_after = '0', x_inbox_after);
  perform pg_temp.check('exams', 'прошедший экзамен и «через 2 дня» — без напоминаний', x_skip = '0', x_skip);
  perform pg_temp.check('exams', 'экзамен без даты не сохраняется', x_nodate like 'error:%date%', x_nodate);
  perform pg_temp.check('exams', 'перенос убирает прежнее напоминание', x_resched = '0', x_resched);
  perform pg_temp.check('exams', 'после переноса — одно напоминание с новым временем',
    x_renotify like '1:%10:00%', x_renotify);
end;
$$;

-- =============================================================================
-- Лимиты банка вопросов (миграция 20261130130000_exam_bank_limits):
-- exam_bank_max_questions / exam_bank_max_file_mb / ai_daily_question_limit —
-- читают все своего учреждения, меняет только админ; предел банка — раз на
-- оператор; импорт — до 1000 за вызов; дневной лимит ИИ учреждения — только
-- секретным ключом, остаток — преподавателю и админу. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  v_inst uuid;
  v_group text;
  v_tid text;
  v_tuid uuid;
  e1 uuid;
  s_err text;
  s_default text;
  s_tea_read text;
  s_stu_upd text;
  s_tea_upd text;
  s_adm_upd text;
  s_bad text;
  s_over text;
  s_fit text;
  s_big text;
  s_take_client text;
  s_take1 text;
  s_take2 text;
  s_left_tea text;
  s_left_stu text;
  s_long text;
begin
  select s.institution_id, s.group_id into v_inst, v_group
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id, t.profile_id into v_tid, v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_inst is null or v_tid is null or adm is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'institution_settings'
                       and column_name = 'ai_daily_question_limit') then
    perform pg_temp.check('exam_bank_limits', 'лимиты банка', null,
      'нет тестовых аккаунтов или колонок лимитов банка — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    select exam_bank_max_questions || ':' || exam_bank_max_file_mb || ':' || ai_daily_question_limit
      into s_default from public.institution_settings where institution_id = v_inst;
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at, teacher_id)
    values (v_inst, v_group, 'rls-test лимиты', date '2026-12-20', '09:00', '10:00', v_tid)
    returning id into e1;

    s_tea_read := pg_temp.val(tea, 'select ai_daily_question_limit::text from public.institution_settings');
    s_stu_upd := pg_temp.run(stu, 'update public.institution_settings set exam_bank_max_questions = 100');
    s_tea_upd := pg_temp.run(tea, 'update public.institution_settings set ai_daily_question_limit = 0');
    s_bad := pg_temp.run(adm, 'update public.institution_settings set exam_bank_max_file_mb = 0');
    s_adm_upd := pg_temp.run(adm, 'update public.institution_settings set exam_bank_max_questions = 100, ai_daily_question_limit = 30');
    reset role;
    perform pg_temp.clear_claims();
    update public.institution_settings set exam_bank_max_questions = 100, ai_daily_question_limit = 30
     where institution_id = v_inst;

    -- Предел банка: 101 вопрос не входит, 100 — входит
    s_over := pg_temp.run(tea, format('select public.exam_bank_import(%L, (select jsonb_agg(jsonb_build_object(''text'', ''Q'' || i, ''options'', jsonb_build_array(''a'', ''b''), ''correct'', 0)) from generate_series(1, 101) i))', e1));
    s_fit := pg_temp.val(tea, format('select public.exam_bank_import(%L, (select jsonb_agg(jsonb_build_object(''text'', ''Q'' || i, ''options'', jsonb_build_array(''a'', ''b''), ''correct'', 0)) from generate_series(1, 100) i)) ->> ''added''', e1));
    s_big := pg_temp.run(tea, format('select public.exam_bank_import(%L, (select jsonb_agg(jsonb_build_object(''text'', ''Q'' || i, ''options'', jsonb_build_array(''a'', ''b''))) from generate_series(1, 1001) i))', e1));
    s_long := pg_temp.val(tea, format('select public.exam_bank_import(%L, jsonb_build_array(jsonb_build_object(''text'', repeat(''я'', 15000), ''options'', jsonb_build_array(repeat(''a'', 3000), ''b''))), true) ->> ''added''', e1));

    -- Дневной лимит ИИ: клиенту списывать нельзя, сервер — до 30
    s_take_client := pg_temp.run(tea, format('select public.take_exam_bank_ai(%L, 1)', v_tuid));
    reset role;
    perform pg_temp.clear_claims();
    s_take1 := (public.take_exam_bank_ai(v_tuid, 20)) ->> 'remaining';
    s_take2 := (public.take_exam_bank_ai(v_tuid, 20)) ->> 'ok';
    s_left_tea := pg_temp.val(tea, 'select public.exam_bank_ai_left() ->> ''remaining''');
    s_left_stu := pg_temp.val(stu, 'select public.exam_bank_ai_left() ->> ''remaining''');
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then s_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('exam_bank_limits', 'сценарии выполнились без ошибок', s_err is null, s_err);
  perform pg_temp.check('exam_bank_limits', 'по умолчанию — 20000 вопросов, 50 МБ, 1500 ИИ в сутки',
    s_default = '20000:50:1500', s_default);
  perform pg_temp.check('exam_bank_limits', 'преподаватель читает лимиты своего учреждения', s_tea_read = '1500', s_tea_read);
  perform pg_temp.check('exam_bank_limits', 'студент не меняет лимиты', pg_temp.denied(s_stu_upd), s_stu_upd);
  perform pg_temp.check('exam_bank_limits', 'преподаватель не меняет лимиты', pg_temp.denied(s_tea_upd), s_tea_upd);
  perform pg_temp.check('exam_bank_limits', 'админ меняет лимиты', s_adm_upd = 'ok:1', s_adm_upd);
  perform pg_temp.check('exam_bank_limits', 'размер файла 0 МБ — не принимается', s_bad like 'error:%check%', s_bad);
  perform pg_temp.check('exam_bank_limits', 'сверх предела банка — отказ', s_over like 'error:%не больше 100 вопросов%', s_over);
  perform pg_temp.check('exam_bank_limits', 'в предел — импорт одним оператором', s_fit = '100', s_fit);
  perform pg_temp.check('exam_bank_limits', 'больше 1000 за вызов — отказ', s_big like 'error:%порциями%', s_big);
  perform pg_temp.check('exam_bank_limits', 'вопрос 15000 и вариант 3000 символов принимаются', s_long = '1', s_long);
  perform pg_temp.check('exam_bank_limits', 'дневной лимит ИИ клиенту не списать', s_take_client like 'error:%permission denied%', s_take_client);
  perform pg_temp.check('exam_bank_limits', 'сервер списывает: осталось 10 из 30', s_take1 = '10', s_take1);
  perform pg_temp.check('exam_bank_limits', 'сверх дневного лимита — отказ', s_take2 = 'false', s_take2);
  perform pg_temp.check('exam_bank_limits', 'остаток видит преподаватель', s_left_tea = '10', s_left_tea);
  perform pg_temp.check('exam_bank_limits', 'остаток студенту — нет', s_left_stu like 'error:%Нет доступа%', s_left_stu);
end;
$$;

-- =============================================================================
-- Перемешивание вариантов (миграция 20261130140000_exam_shuffle):
-- exams.shuffle_options — по умолчанию да, меняет редактор экзамена
-- (назначенный преподаватель или админ) через set_exam_shuffle; студент и
-- преподаватель без назначения — нет; студент получает значение в пуле.
-- Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  adm text;
  v_inst uuid;
  v_group text;
  v_tid text;
  e1 uuid;
  e2 uuid;
  s_err text;
  s_default text;
  s_stu text;
  s_tea text;
  s_tea_other text;
  s_adm text;
  s_pool text;
  s_direct text;
begin
  select s.institution_id, s.group_id into v_inst, v_group
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id into v_tid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea;
  select lower(u.email) into adm
    from public.profiles p join auth.users u on u.id = p.id
   where p.role = 'admin' and not p.is_developer and p.institution_id = v_inst
   order by p.created_at, p.id limit 1;
  if v_inst is null or v_tid is null or adm is null
     or not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'exams'
                       and column_name = 'shuffle_options') then
    perform pg_temp.check('exam_shuffle', 'перемешивание вариантов', null,
      'нет тестовых аккаунтов или колонки exams.shuffle_options — см. setup');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at, teacher_id)
    values (v_inst, v_group, 'rls-test перемешивание', date '2026-12-20', '09:00', '10:00', v_tid)
    returning id into e1;
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
    values (v_inst, v_group, 'rls-test без преподавателя', date '2026-12-21', '09:00', '10:00')
    returning id into e2;
    select shuffle_options::text into s_default from public.exams where id = e1;

    s_stu := pg_temp.val(stu, format('select public.set_exam_shuffle(%L, false)::text', e1));
    s_tea_other := pg_temp.val(tea, format('select public.set_exam_shuffle(%L, false)::text', e2));
    s_direct := pg_temp.run(tea, format('update public.exams set shuffle_options = false where id = %L', e1));
    s_tea := pg_temp.val(tea, format('select public.set_exam_shuffle(%L, false)::text', e1));
    -- val откатывает свою запись — записываем по-настоящему
    perform pg_temp.login(tea);
    perform public.set_exam_shuffle(e1, false);
    reset role;
    perform pg_temp.clear_claims();
    s_pool := pg_temp.val(stu, format('select (public.exam_practice_pool(%L) ->> ''shuffle_options'')', e1));
    s_adm := pg_temp.val(adm, format('select public.set_exam_shuffle(%L, true)::text', e2));
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then s_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('exam_shuffle', 'сценарии выполнились без ошибок', s_err is null, s_err);
  perform pg_temp.check('exam_shuffle', 'по умолчанию — перемешивать', s_default = 'true', s_default);
  perform pg_temp.check('exam_shuffle', 'студент не меняет', s_stu like 'error:%Нет доступа%', s_stu);
  perform pg_temp.check('exam_shuffle', 'преподаватель без назначения не меняет', s_tea_other like 'error:%Нет доступа%', s_tea_other);
  perform pg_temp.check('exam_shuffle', 'напрямую update преподавателю закрыт', pg_temp.denied(s_direct), s_direct);
  perform pg_temp.check('exam_shuffle', 'назначенный преподаватель выключает', s_tea = 'false', s_tea);
  perform pg_temp.check('exam_shuffle', 'студент видит настройку в пуле', s_pool = 'false', s_pool);
  perform pg_temp.check('exam_shuffle', 'админ меняет у любого экзамена', s_adm = 'true', s_adm);
end;
$$;

-- =============================================================================
-- Куратор группы (миграция 20261201120000_curator_group): тестовый
-- преподаватель — куратор группы тестового студента. Видит её студентов,
-- основу обучения, оценки по дисциплинам, которые сам не ведёт, планы оплаты,
-- справки, экзамены и пул; чужую группу — нет. Подтверждает и отклоняет
-- справки, правит контакты, пишет объявления, выгрузка — в журнал. Не меняет
-- оценки, посещаемость, оплату, студентов и группу. Снятый куратор — снова
-- обычный преподаватель. Всё откатывается.
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  tea constant text := 'b.sarsenbaev@blk.edu';
  v_inst uuid;
  v_sid text;
  v_group text;
  v_tid text;
  v_tuid uuid;
  v_ogroup text;    -- чужая группа: не ведёт и не курирует
  v_osid text;      -- её студент
  v_subject text;   -- дисциплина группы, которую куратор не ведёт
  v_cert uuid;
  v_ocert uuid;
  v_exam uuid;
  v_oexam uuid;
  c_err text;
  c_students text;
  c_students_real text;
  c_ostudents text;
  c_grade text;
  c_fund text;
  c_ofund text;
  c_plan text;
  c_oplan text;
  c_payments text;
  c_cert text;
  c_ocert text;
  c_exam text;
  c_oexam text;
  c_pool text;
  c_contact_ins text;
  c_contact_bad text;
  c_ocontact_ins text;
  c_ocontact_sel text;
  c_review_other text;
  c_review_short text;
  c_review_direct text;
  c_confirmed text;
  c_revoked text;
  c_grade_upd text;
  c_grade_ins text;
  c_att_upd text;
  c_pay_upd text;
  c_plan_upd text;
  c_status text;
  c_delete text;
  c_group_upd text;
  c_notify text;
  c_onotify text;
  c_export_other text;
  c_audit_cert int;
  c_audit_contact int;
  c_audit_notify int;
  c_audit_export int;
  c_stu_contacts text;
  n_fund text;
  n_contact text;
  n_cert text;
  n_review text;
  n_export text;
  n_notify text;
begin
  select s.id, s.group_id, s.institution_id into v_sid, v_group, v_inst
    from public.students s join auth.users u on u.id = s.profile_id
   where lower(u.email) = stu;
  select t.id, u.id into v_tid, v_tuid
    from public.teachers t join auth.users u on u.id = t.profile_id
   where lower(u.email) = tea and t.institution_id = v_inst;
  if v_sid is null or v_tid is null then
    perform pg_temp.check('curator', 'куратор группы', null, 'нет тестовых аккаунтов — см. setup');
    return;
  end if;
  select g.id into v_ogroup from public.groups g
   where g.institution_id = v_inst and g.id <> v_group
     and not exists (select 1 from public.lessons l where l.institution_id = v_inst
                       and l.group_id = g.id and l.teacher_id = v_tid)
     and not exists (select 1 from public.curriculum c where c.institution_id = v_inst
                       and c.group_id = g.id and c.teacher_id = v_tid)
     and exists (select 1 from public.students s where s.institution_id = v_inst
                   and s.group_id = g.id and s.status = 'active' and s.archived_at is null)
   order by g.id limit 1;
  select s.id into v_osid from public.students s
   where s.institution_id = v_inst and s.group_id = v_ogroup
     and s.status = 'active' and s.archived_at is null
   order by s.id limit 1;
  select sb.id into v_subject from public.subjects sb
   where sb.institution_id = v_inst
     and not exists (select 1 from public.lessons l where l.institution_id = v_inst
                       and l.group_id = v_group and l.subject_id = sb.id and l.teacher_id = v_tid)
     and not exists (select 1 from public.curriculum c where c.institution_id = v_inst
                       and c.group_id = v_group and c.subject_id = sb.id and c.teacher_id = v_tid)
   order by sb.id limit 1;
  if v_ogroup is null or v_osid is null or v_subject is null then
    perform pg_temp.check('curator', 'куратор группы', null,
      'нет второй группы без пар преподавателя или дисциплины, которую он не ведёт — см. seed');
    return;
  end if;

  begin
    perform pg_temp.clear_claims();
    update public.app_settings set maintenance = false where id;
    perform set_config('blk.institution', v_inst::text, true);
    update public.groups set curator_id = v_tid where institution_id = v_inst and id = v_group;
    update public.groups set curator_id = null where institution_id = v_inst and id = v_ogroup;

    -- Данные обеих групп (как от админа / сервера)
    delete from public.grades where institution_id = v_inst and student_id = v_sid and subject_id = v_subject;
    insert into public.grades (institution_id, student_id, subject_id, semester, rk1)
    values (v_inst, v_sid, v_subject, 1, 70);
    delete from public.student_funding where institution_id = v_inst and student_id in (v_sid, v_osid);
    insert into public.student_funding (institution_id, student_id, funding)
    values (v_inst, v_sid, 'paid'), (v_inst, v_osid, 'paid');
    delete from public.tuition_plans where institution_id = v_inst and student_id in (v_sid, v_osid) and academic_year = 2099;
    insert into public.tuition_plans (institution_id, student_id, academic_year, total)
    values (v_inst, v_sid, 2099, 100000), (v_inst, v_osid, 2099, 100000);
    insert into public.certificate_templates (institution_id, body) values (v_inst, 'rls-test справка {ФИО}')
    on conflict (institution_id) do nothing;
    insert into public.certificates (institution_id, student_id) values (v_inst, v_sid) returning id into v_cert;
    insert into public.certificates (institution_id, student_id) values (v_inst, v_osid) returning id into v_ocert;
    insert into public.student_contacts (institution_id, student_id, phone) values (v_inst, v_osid, '+7 700 111 22 33');
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
    values (v_inst, v_group, 'rls-test экзамен куратора', date '2026-12-22', '09:00', '10:00') returning id into v_exam;
    insert into public.exams (institution_id, group_id, subject, date, starts_at, ends_at)
    values (v_inst, v_ogroup, 'rls-test экзамен чужой группы', date '2026-12-22', '09:00', '10:00') returning id into v_oexam;
    select count(*)::text into c_students_real from public.students
     where institution_id = v_inst and group_id = v_group;

    -- Чтение
    c_students := pg_temp.val(tea, format('select count(*) from public.students where group_id = %L', v_group));
    c_ostudents := pg_temp.val(tea, format('select count(*) from public.students where group_id = %L', v_ogroup));
    c_grade := pg_temp.val(tea, format(
      'select count(*) from public.grades where student_id = %L and subject_id = %L', v_sid, v_subject));
    c_fund := pg_temp.val(tea, format('select count(*) from public.student_funding where student_id = %L', v_sid));
    c_ofund := pg_temp.val(tea, format('select count(*) from public.student_funding where student_id = %L', v_osid));
    c_plan := pg_temp.val(tea, format(
      'select count(*) from public.tuition_plans where student_id = %L and academic_year = 2099', v_sid));
    c_oplan := pg_temp.val(tea, format(
      'select count(*) from public.tuition_plans where student_id = %L and academic_year = 2099', v_osid));
    c_payments := pg_temp.run(tea, 'select * from public.payments');
    c_cert := pg_temp.val(tea, format('select count(*) from public.certificates where id = %L', v_cert));
    c_ocert := pg_temp.val(tea, format('select count(*) from public.certificates where id = %L', v_ocert));
    c_exam := pg_temp.val(tea, format('select count(*) from public.exams where id = %L', v_exam));
    c_oexam := pg_temp.val(tea, format('select count(*) from public.exams where id = %L', v_oexam));
    c_pool := pg_temp.val(tea, format('select (public.exam_practice_pool(%L) ? ''questions'')::text', v_exam));

    -- Контакты
    c_contact_ins := pg_temp.run(tea, format(
      'insert into public.student_contacts (student_id, phone, email) values (%L, ''+7 701 000 00 01'', ''Parent@Example.com'')', v_sid));
    c_contact_bad := pg_temp.run(tea, format(
      'insert into public.student_contacts (student_id, phone) values (%L, ''звоните мне'')', v_sid));
    c_ocontact_ins := pg_temp.run(tea, format(
      'update public.student_contacts set phone = ''+7 702 000 00 02'' where student_id = %L', v_osid));
    c_ocontact_sel := pg_temp.val(tea, format('select count(*) from public.student_contacts where student_id = %L', v_osid));

    -- Справки: чужая, короткая причина, напрямую
    c_review_other := pg_temp.run(tea, format('select public.curator_review_certificate(%L, true)', v_ocert));
    c_review_short := pg_temp.run(tea, format('select public.curator_review_certificate(%L, false, ''x'')', v_cert));
    c_review_direct := pg_temp.run(tea, format(
      'update public.certificates set curator_confirmed_at = now() where id = %L', v_cert));

    -- Запреты
    c_grade_upd := pg_temp.run(tea, format(
      'update public.grades set rk1 = 10 where student_id = %L and subject_id = %L', v_sid, v_subject));
    c_grade_ins := pg_temp.run(tea, format(
      'insert into public.grades (student_id, subject_id, semester, rk1) values (%L, %L, 2, 10)', v_sid, v_subject));
    c_att_upd := pg_temp.run(tea, format(
      'update public.attendance set status = ''absent'' where student_id = %L
         and lesson_id in (select id from public.lessons where teacher_id <> %L)', v_sid, v_tid));
    c_pay_upd := pg_temp.run(tea, format(
      'update public.payments set status = ''confirmed'' where student_id = %L', v_sid));
    c_plan_upd := pg_temp.run(tea, format(
      'update public.tuition_plans set total = 1 where student_id = %L', v_sid));
    c_status := pg_temp.run(tea, format('update public.students set status = status where id = %L', v_sid));
    c_delete := pg_temp.run(tea, format('delete from public.students where id = %L', v_sid));
    c_group_upd := pg_temp.run(tea, format(
      'update public.groups set curator_id = null where id = %L', v_group));
    c_onotify := pg_temp.run(tea, format(
      'insert into public.notifications (title, message, audience, group_id, author_id)
       values (''rls-test'', ''текст'', ''group'', %L, %L)', v_ogroup, v_tuid));
    c_export_other := pg_temp.run(tea, format('select public.log_curator_export(%L, 1)', v_ogroup));

    -- Разрешённое — по-настоящему (журнал): контакт, подтверждение, отклонение,
    -- объявление, выгрузка
    perform pg_temp.login(tea);
    insert into public.student_contacts (student_id, phone) values (v_sid, '+7 701 000 00 01');
    perform public.curator_review_certificate(v_cert, true);
    insert into public.notifications (title, message, audience, group_id, author_id)
    values ('rls-test куратор', 'текст', 'group', v_group, v_tuid);
    c_notify := 'ok';
    perform public.log_curator_export(v_group, 3);
    reset role;
    perform pg_temp.clear_claims();
    select coalesce(curator_confirmed_by = v_tuid, false)::text into c_confirmed
      from public.certificates where id = v_cert;
    perform pg_temp.login(tea);
    perform public.curator_review_certificate(v_cert, false, 'rls-test: ошибка в данных');
    reset role;
    perform pg_temp.clear_claims();
    select status || ':' || coalesce((revoked_by = v_tuid)::text, 'null') into c_revoked
      from public.certificates where id = v_cert;
    select count(*) into c_audit_cert from public.audit_log
     where table_name = 'certificates' and record_id = v_cert::text and actor_id = v_tuid;
    select count(*) into c_audit_contact from public.audit_log
     where table_name = 'student_contacts' and record_id = v_sid and actor_id = v_tuid;
    select count(*) into c_audit_notify from public.audit_log
     where table_name = 'notifications' and actor_id = v_tuid and new_data ->> 'title' = 'rls-test куратор';
    select count(*) into c_audit_export from public.audit_log
     where table_name = 'curator_group' and action = 'EXPORT' and record_id = v_group and actor_id = v_tuid;
    c_stu_contacts := pg_temp.val(stu, 'select count(*) from public.student_contacts');

    -- Снятый куратор — обычный преподаватель: лишнего не видит
    update public.groups set curator_id = null where institution_id = v_inst and id = v_group;
    n_fund := pg_temp.val(tea, format('select count(*) from public.student_funding where student_id = %L', v_sid));
    n_contact := pg_temp.val(tea, format('select count(*) from public.student_contacts where student_id = %L', v_sid));
    n_cert := pg_temp.val(tea, format('select count(*) from public.certificates where student_id = %L', v_sid));
    n_review := pg_temp.run(tea, format('select public.curator_review_certificate(%L, true)', v_cert));
    n_export := pg_temp.run(tea, format('select public.log_curator_export(%L, 1)', v_group));
    n_notify := pg_temp.run(tea, format(
      'insert into public.notifications (title, message, audience, group_id, author_id)
       values (''rls-test'', ''текст'', ''group'', %L, %L)', v_ogroup, v_tuid));
    raise exception 'blk:rollback';
  exception when others then
    if sqlerrm <> 'blk:rollback' then c_err := sqlerrm; end if;
  end;
  reset role;
  perform pg_temp.clear_claims();

  perform pg_temp.check('curator', 'сценарии выполнились без ошибок', c_err is null, c_err);
  perform pg_temp.check('curator', 'видит всех студентов своей группы', c_students = c_students_real,
    c_students || ' из ' || c_students_real);
  perform pg_temp.check('curator', 'не видит студентов чужой группы', c_ostudents = '0', c_ostudents);
  perform pg_temp.check('curator', 'видит оценку по дисциплине, которую не ведёт', c_grade = '1', c_grade);
  perform pg_temp.check('curator', 'видит основу обучения своей группы', c_fund = '1', c_fund);
  perform pg_temp.check('curator', 'не видит основу обучения чужой группы', c_ofund = '0', c_ofund);
  perform pg_temp.check('curator', 'видит план оплаты своей группы', c_plan = '1', c_plan);
  perform pg_temp.check('curator', 'не видит план оплаты чужой группы', c_oplan = '0', c_oplan);
  perform pg_temp.check('curator', 'читает чеки без ошибки', c_payments like 'ok:%', c_payments);
  perform pg_temp.check('curator', 'видит справку своей группы', c_cert = '1', c_cert);
  perform pg_temp.check('curator', 'не видит справку чужой группы', c_ocert = '0', c_ocert);
  perform pg_temp.check('curator', 'видит экзамен своей группы', c_exam = '1', c_exam);
  perform pg_temp.check('curator', 'не видит экзамен чужой группы', c_oexam = '0', c_oexam);
  perform pg_temp.check('curator', 'пул экзамена своей группы (готовность)', c_pool = 'true', c_pool);
  perform pg_temp.check('curator', 'правит контакты студента своей группы', c_contact_ins = 'ok:1', c_contact_ins);
  perform pg_temp.check('curator', 'неверный телефон база не принимает',
    c_contact_bad like 'error:%student_contacts_phone_format%', c_contact_bad);
  perform pg_temp.check('curator', 'не правит контакты чужой группы', pg_temp.denied(c_ocontact_ins), c_ocontact_ins);
  perform pg_temp.check('curator', 'не видит контакты чужой группы', c_ocontact_sel = '0', c_ocontact_sel);
  perform pg_temp.check('curator', 'справка чужой группы — «не найдена»',
    c_review_other like 'error:%Справка не найдена%', c_review_other);
  perform pg_temp.check('curator', 'отклонение без причины — отказ',
    c_review_short like 'error:%причину%', c_review_short);
  perform pg_temp.check('curator', 'напрямую update справки закрыт', pg_temp.denied(c_review_direct), c_review_direct);
  perform pg_temp.check('curator', 'подтверждает справку (отметка — кто)', c_confirmed = 'true', c_confirmed);
  perform pg_temp.check('curator', 'отклоняет справку (аннулирована им)', c_revoked = 'revoked:true', c_revoked);
  perform pg_temp.check('curator', 'не меняет оценки', pg_temp.denied(c_grade_upd), c_grade_upd);
  perform pg_temp.check('curator', 'не выставляет оценки по чужой дисциплине', pg_temp.denied(c_grade_ins), c_grade_ins);
  perform pg_temp.check('curator', 'не меняет посещаемость чужих пар', pg_temp.denied(c_att_upd), c_att_upd);
  perform pg_temp.check('curator', 'не подтверждает оплату', pg_temp.denied(c_pay_upd), c_pay_upd);
  perform pg_temp.check('curator', 'не меняет план оплаты', pg_temp.denied(c_plan_upd), c_plan_upd);
  perform pg_temp.check('curator', 'не меняет статус студента', pg_temp.denied(c_status), c_status);
  perform pg_temp.check('curator', 'не удаляет студента', pg_temp.denied(c_delete), c_delete);
  perform pg_temp.check('curator', 'не меняет группу и куратора', pg_temp.denied(c_group_upd), c_group_upd);
  perform pg_temp.check('curator', 'пишет объявление своей группе', c_notify = 'ok', c_notify);
  perform pg_temp.check('curator', 'не пишет объявление чужой группе', pg_temp.denied(c_onotify), c_onotify);
  perform pg_temp.check('curator', 'выгрузка чужой группы — отказ', c_export_other like 'error:%куратор%', c_export_other);
  perform pg_temp.check('curator', 'журнал: подтверждение и отклонение справки', c_audit_cert = 2, c_audit_cert::text);
  perform pg_temp.check('curator', 'журнал: правка контактов', c_audit_contact = 1, c_audit_contact::text);
  perform pg_temp.check('curator', 'журнал: объявление группе', c_audit_notify = 1, c_audit_notify::text);
  perform pg_temp.check('curator', 'журнал: выгрузка Excel', c_audit_export = 1, c_audit_export::text);
  perform pg_temp.check('curator', 'студент видит свои контакты', c_stu_contacts = '1', c_stu_contacts);
  perform pg_temp.check('curator', 'не куратор: основы обучения не видит', n_fund = '0', n_fund);
  perform pg_temp.check('curator', 'не куратор: контактов не видит', n_contact = '0', n_contact);
  perform pg_temp.check('curator', 'не куратор: справок не видит', n_cert = '0', n_cert);
  perform pg_temp.check('curator', 'не куратор: справку не подтверждает',
    n_review like 'error:%Справка не найдена%', n_review);
  perform pg_temp.check('curator', 'не куратор: выгрузка группы — отказ', n_export like 'error:%куратор%', n_export);
  perform pg_temp.check('curator', 'не куратор: объявление чужой группе — отказ', pg_temp.denied(n_notify), n_notify);
end;
$$;

-- =============================================================================
-- telegram: «Telegram-дежурный» (миграции 20261202120000…120200) — таблицы и
-- функции только для сервера (секретный ключ); в сводках нет личных данных
-- =============================================================================
do $$
declare
  stu constant text := 'd.seitkazy@blk.edu';
  t_state text;
  t_counts text;
  t_days text;
  t_bump text;
  t_platform text;
  t_pilot text;
  t_progress text;
  t_acts text;
  t_anon text;
  v_puid uuid;
  v_group text;
  v_name text;
  v_email text;
  v_before int;
  v_after int;
  v_days int;
  v_n int;
  v_pilot jsonb;
  v_platform jsonb;
  v_progress jsonb;
begin
  t_state := pg_temp.run(stu, 'select * from public.telegram_alert_state');
  t_counts := pg_temp.run(stu, 'select * from public.telegram_event_counts');
  t_days := pg_temp.run(stu, 'select * from public.telegram_blink_days');
  t_bump := pg_temp.run(stu, 'select public.telegram_bump(''server_5xx'', ''/x'', 1)');
  t_platform := pg_temp.run(stu, 'select public.telegram_platform_stats(now() - interval ''1 day'', now())');
  t_pilot := pg_temp.run(stu, 'select public.telegram_pilot_stats(''CS-2401'', now() - interval ''1 day'', now())');
  t_progress := pg_temp.run(stu, 'select public.telegram_login_progress()');
  t_acts := pg_temp.run(stu, 'select count(*) from public.telegram_acts(now() - interval ''1 day'', now())');
  t_anon := pg_temp.run(null, 'select public.telegram_login_progress()');
  reset role;
  perform pg_temp.clear_claims();

  select s.profile_id, s.group_id, s.full_name, s.email into v_puid, v_group, v_name, v_email
    from public.students s where lower(s.email) = stu limit 1;

  -- Запись от postgres (как сервер) — с откатом
  begin
    select coalesce(sum(n), 0) into v_before from public.telegram_event_counts where kind = 'server_5xx' and label = '/rls-test';
    perform public.telegram_bump('server_5xx', '/rls-test', 2);
    perform public.telegram_bump('server_5xx', '/rls-test', 3);
    select coalesce(sum(n), 0) into v_after from public.telegram_event_counts where kind = 'server_5xx' and label = '/rls-test';
    if v_puid is not null then
      insert into public.ai_rate_events (profile_id, feature) values (v_puid, 'blink'), (v_puid, 'blink');
      select coalesce(sum(n), 0) into v_days from public.telegram_blink_days
       where profile_id = v_puid and day = (now() at time zone 'Asia/Almaty')::date;
    end if;
    v_pilot := public.telegram_pilot_stats(coalesce(v_group, ''), now() - interval '1 day', now() + interval '1 day');
    v_platform := public.telegram_platform_stats(now() - interval '1 day', now() + interval '1 day');
    v_progress := public.telegram_login_progress();
    raise exception 'rollback';
  exception when others then
    if sqlerrm <> 'rollback' then
      perform pg_temp.check('telegram', 'запись от сервера', false, sqlerrm);
    end if;
  end;

  perform pg_temp.check('telegram', 'клиенту закрыты таблицы дежурного',
    pg_temp.denied(t_state) and pg_temp.denied(t_counts) and pg_temp.denied(t_days),
    concat_ws(' · ', t_state, t_counts, t_days));
  perform pg_temp.check('telegram', 'клиенту закрыты функции дежурного (студент и anon)',
    t_bump like 'error:%' and t_platform like 'error:%' and t_pilot like 'error:%'
      and t_progress like 'error:%' and t_acts like 'error:%' and t_anon like 'error:%',
    concat_ws(' · ', t_bump, t_platform, t_pilot, t_progress, t_acts, t_anon));
  perform pg_temp.check('telegram', 'telegram_bump складывает счётчик минуты', v_after - v_before = 5,
    format('%s → %s', v_before, v_after));
  perform pg_temp.check('telegram', 'Blink студента попадает в telegram_blink_days',
    case when v_puid is not null then v_days >= 2 end, coalesce(v_days::text, 'нет аккаунта студента'));
  select count(*) into v_n from jsonb_array_elements(coalesce(v_platform -> 'institutions', '[]')) e
   where e ? 'name' and e ? 'students' and e ? 'top_groups';
  perform pg_temp.check('telegram', 'сводка платформы — по учреждениям, ошибки сервера отдельно',
    v_n >= 1 and v_platform ? 'server_errors', left(v_platform::text, 200));
  perform pg_temp.check('telegram', 'пилот: группа найдена, студенты посчитаны, Blink виден',
    case when v_group is not null then (v_pilot ->> 'groups')::int >= 1 and (v_pilot ->> 'students')::int >= 1
      and (v_puid is null or (v_pilot ->> 'blink_requests')::int >= 2) end,
    left(v_pilot::text, 200));
  perform pg_temp.check('telegram', 'в сводках нет ФИО и email',
    case when v_name is not null then
      position(v_name in v_pilot::text || v_platform::text || v_progress::text) = 0
      and position(lower(v_email) in lower(v_pilot::text || v_platform::text || v_progress::text)) = 0
      and position('@' in v_pilot::text || v_platform::text || v_progress::text) = 0 end,
    'проверено по студенту ' || coalesce(v_group, '—'));
end;
$$;

-- telegram: QR-отметка в сводке — скан, даже если преподаватель потом
-- поправил статус (method → manual, session_id остаётся; миграция
-- 20261203130000_telegram_qr_metric). Сессия — с откатом
do $$
declare
  v_lesson public.lessons;
  v_session uuid;
  v_res text;
  r jsonb;
begin
  select * into v_lesson from public.lessons limit 1;
  if v_lesson.id is null then
    perform pg_temp.check('telegram', 'QR в сводке: скан с поправленным статусом', null, 'нет пар');
    return;
  end if;
  begin
    insert into public.attendance_sessions (institution_id, lesson_id, teacher_id, date, started_at, closed_at)
    values (v_lesson.institution_id, v_lesson.id, v_lesson.teacher_id, current_date,
            now() - interval '30 minutes', now() - interval '5 minutes')
    returning id into v_session;
    r := jsonb_build_object('institution_id', v_lesson.institution_id, 'lesson_id', v_lesson.id,
                            'date', current_date, 'student_id', 'x', 'present', true);
    select string_agg(public.telegram_is_qr(jsonb_populate_record(null::public.attendance, r || c))::text, ',' order by n)
      into v_res
      from (values
        (1, jsonb_build_object('status', 'late', 'method', 'qr', 'session_id', v_session, 'marked_at', now() - interval '20 minutes')),
        (2, jsonb_build_object('status', 'absent', 'method', 'qr', 'session_id', v_session, 'marked_at', now() - interval '5 minutes')),
        (3, jsonb_build_object('status', 'present', 'method', 'manual', 'session_id', v_session, 'marked_at', now() - interval '19 minutes')),
        (4, jsonb_build_object('status', 'present', 'method', 'manual', 'session_id', v_session, 'marked_at', now())),
        (5, jsonb_build_object('status', 'late', 'method', 'manual', 'marked_at', now() - interval '19 minutes'))
      ) t(n, c);
    raise exception 'rollback';
  exception when others then
    if sqlerrm <> 'rollback' then v_res := 'error: ' || sqlerrm; end if;
  end;
  -- скан; «отсутствовал» от «Завершить»; скан, поправленный до завершения;
  -- «отсутствовал», исправленный после завершения; ручная без сессии
  perform pg_temp.check('telegram', 'QR в сводке: скан с поправленным статусом считается, ручные — нет',
    v_res = 'true,false,true,false,false', v_res);
end;
$$;

select n, area, result, check_name, detail
  from pg_temp.rls_results
 order by (result = 'PASS'), n;
