-- =============================================================================
-- Очистка тестовых данных перед пилотом. НЕ миграция — запускать вручную
-- в Supabase → SQL Editor после проверки.
--
-- Список составлен по базе на 03.10.2026 (сравнение с демо-данными seed).
-- Демо-данные (студенты ST-24001…, преподаватели T-001…, расписание, демо-
-- оценки и отметки) НЕ трогаются — только то, что появилось при тестировании.
--
-- Порядок: 1) выполните блок «ПРОВЕРКА» и сверьте числа; 2) выполните весь
-- файл — он в транзакции, при любой ошибке ничего не изменится;
-- 3) удалите файлы из Storage вручную (список в конце — SQL их не удаляет).
-- =============================================================================

-- ---------------------------------------------------------------- ПРОВЕРКА
-- Ожидается на 03.10.2026: 5 | 3 | 41 | 1 | 7 | 2 | 1 | 2 | 1
select
  (select count(*) from public.students
    where id in ('ST-26024','ST-26025','ST-26026','ST-26027','ST-26028')) as test_students,
  (select count(*) from auth.users where email in (
    'bakytzhanmansur27+test1@gmail.com','bakytzhanmansur27+test2@gmail.com',
    'bakytzhanmansur27+test3@gmail.com')) as test_student_logins,
  (select count(*) from public.attendance where marked_by is not null) as test_attendance,
  (select count(*) from public.attendance_sessions) as qr_sessions,
  (select count(*) from public.materials where id::text not like '20000000-%') as test_materials,
  (select count(*) from public.submissions
    where student_id = 'ST-24002' and id::text not like '40000000-%') as test_submissions,
  (select count(*) from public.test_results
    where student_id = 'ST-24002' and id::text not like '70000000-%') as test_results,
  (select count(*) from public.notifications where author_id is not null) as test_notifications,
  (select count(*) from public.dean_requests where id = 1052) as test_dean_requests;

begin;

-- Скрипт написан для базы с одним учреждением (до мультиарендности все данные —
-- учреждение №1) и удаляет записи по кодам: со вторым учреждением те же коды
-- задели бы и его
do $$
begin
  if to_regclass('public.institutions') is not null
     and (select count(*) from public.institutions) > 1 then
    raise exception 'В базе несколько учреждений — скрипт рассчитан только на одно (№1)';
  end if;
end;
$$;

-- ------------------------------------- 0. Оплата обучения (необязательно)
-- Миграция 20261112120000_tuition_payments. Чеки — финансовые записи: со
-- студентом они НЕ удаляются (ссылка restrict), поэтому, если при проверке
-- загружали чеки тестовых студентов из п. 1, раскомментируйте строки ниже —
-- иначе п. 1 остановится с ошибкой и транзакция откатится. Удаляются ВСЕ
-- планы, графики и чеки (до пилота они тестовые). Файлы чеков — бакет
-- payment-receipts (Storage, вручную).
-- delete from public.payments;
-- delete from public.payment_schedule;
-- delete from public.tuition_plans;
-- delete from public.inbox where kind in ('payment', 'payment_due', 'payment_review');

-- ------------------------------------------------- 1. Тестовые студенты
-- ST-26024 «Бакытжан Мансур» — bakytzhanmansur27@gmail.com, РЕАЛЬНЫЙ ИИН,
--          привязан к учётной записи АДМИНА (сама учётная запись админа остаётся)
-- ST-26025 «Тест Второй» — test2@blk.edu, ИИН, в архиве, без входа
-- ST-26026 «Дамир Каиратовичь» — +test1@gmail.com, ИИН
-- ST-26027 «Тестов Арман Ерланович» — +test3@gmail.com
-- ST-26028 «Проверкина Алия Маратовна» — +test2@gmail.com, ник, фото
-- Каскадом удаляются их оценки, отметки, сдачи, результаты тестов, справки.
delete from public.students
 where id in ('ST-26024', 'ST-26025', 'ST-26026', 'ST-26027', 'ST-26028');

-- Их учётные записи для входа (профили удалятся каскадом)
delete from auth.users
 where email in (
   'bakytzhanmansur27+test1@gmail.com',
   'bakytzhanmansur27+test2@gmail.com',
   'bakytzhanmansur27+test3@gmail.com'
 );

-- ------------------------------- 2. Тестовые входы демо-преподавателей
-- T-003 Ахметова и T-006 Смит: email заменили на ваши +адреса для проверки.
-- Удаляем эти учётные записи и возвращаем демо-email.
delete from auth.users
 where email in (
   'bakytzhanmansur27+ahmetova@gmail.com',
   'bakytzhanmansur27+e.smith@gmail.com'
 );
update public.teachers set email = 'g.akhmetova@blk.edu', profile_id = null where id = 'T-003';
update public.teachers set email = 'e.smith@blk.edu', profile_id = null where id = 'T-006';

-- ------------------------------------------ 3. Тестовая посещаемость
-- 41 отметка, поставленная вручную в журнале (29.09, 01.10, 03.10) — у демо-
-- отметок marked_by пустой. Часть уже удалена каскадом в п. 1.
delete from public.attendance where marked_by is not null;
-- QR-сессии (одна тестовая, не закрыта) и пропуска (каскадом)
delete from public.attendance_sessions;

-- --------------------------------------------- 4. Тестовые оценки (РК)
-- «Базы данных» — правила Ахметова (тестовый вход). Возвращаем демо-значения.
update public.grades g
   set rk1 = v.rk1, rk2 = v.rk2, exam = v.exam
  from (values
    ('ST-24001', 97, 84, 60), ('ST-24002', 96, 98, 97), ('ST-24012', 75, 90, 52),
    ('ST-24013', 96, 56, 89), ('ST-24014', 93, 60, 94), ('ST-24015', 58, 98, 67),
    ('ST-24016', 63, 79, 64), ('ST-24018', 63, 79, 66)
  ) as v(student_id, rk1, rk2, exam)
 where g.student_id = v.student_id and g.subject_id = 'db' and g.semester = 1;

-- Демо-студенты, которых переводили в SE-2303 при проверке массовых действий
update public.students set group_id = 'IT-2205' where id in ('ST-22006', 'ST-22007');

-- ----------------------------------------------- 5. Тестовый контент
-- Материалы, загруженные при проверке (у демо — id 20000000-…)
delete from public.materials where id::text not like '20000000-%';
-- Сдачи Данияра (ST-24002) при проверке: «Лабараторная работа Б.Мансур.docx»,
-- «template.docx» (у демо — id 40000000-…)
delete from public.submissions
 where student_id = 'ST-24002' and id::text not like '40000000-%';
-- Результат теста Данияра «Античная философия» (33/100), сданный при проверке
delete from public.test_results
 where student_id = 'ST-24002' and id::text not like '70000000-%';
-- Оповещения от админа при проверке: «уууууу», «уйге кайтамыз»
delete from public.notifications where author_id is not null;
-- Справка ST-24002 «Транскрипт · ЦОН» от 30.09 (демо — 987, 1043, 1051)
delete from public.dean_requests where id = 1052;

-- ----------------------------------------------- 6. Необязательно
-- Аудитория 205 «Главный корпус, компьютерный класс» добавлена при проверке.
-- Если она настоящая — оставьте строку закомментированной.
-- delete from public.rooms where id = '205';

-- Лента «Последние действия» (143 записи о тестовых действиях).
-- delete from public.audit_log;

-- Панель разработчика (20261022120000_dev_panel): тестовые обращения и
-- журнал запросов к ИИ за время проверки.
-- delete from public.support_tickets;
-- delete from public.ai_usage;

-- Справки (20261111120100_certificates), выданные при проверке, — реестр
-- начнётся с нуля (номер 2026/000001). Файлы PDF — бакет certificates
-- (Storage, вручную). Шаблон и печать учреждения не трогаются.
-- delete from public.certificates;
-- delete from public.certificate_verify_attempts;

commit;

-- =============================================================================
-- Storage — удалить вручную (Dashboard → Storage), SQL этого не делает:
--
-- avatars:
--   453acb94-89e7-4299-b942-fe50844b7792/   (папка целиком — фото Проверкиной)
-- materials:
--   T-001/3da2a2f2-2e5a-4bc4-81d7-e4281e0556fa.docx
--   T-001/7981b8a0-abc5-43db-92f5-517bb3b132bb.docx
--   T-001/f02a0729-f2cc-4539-83a7-3bc4635c52b2.docx
--   T-001/5a8a11a1-c34c-4d04-a8dd-57ee48bdea2d.docx
--   T-001/00fbebc4-be2a-401a-b8a8-9badf25a9143.docx
--   T-001/6ecee12c-ec69-4401-b19b-6a3a4c0e80cb.docx
--   T-003/486a8311-51f2-4f83-b97c-1cbe48cf7b0f.docx
-- submissions:
--   30000000-0000-4000-8000-000000000003/ST-26028/   (папка)
--   30000000-0000-4000-8000-000000000004/ST-26028/   (папка)
--   30000000-0000-4000-8000-000000000003/ST-24002/3f7261d0-23b2-4eea-9552-42b7f34f6faa.docx
--   30000000-0000-4000-8000-000000000004/ST-24002/4f145a3f-64f9-40ad-a639-18677606b44f.docx
-- =============================================================================
