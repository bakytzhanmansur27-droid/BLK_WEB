-- =============================================================================
-- ТОЛЬКО STAGING. Удалить данные нагрузочного теста (учреждение
-- 10ad0000-…-000000000001 и аккаунты *.load@example.com), чтобы засеять
-- заново другим --scale. Выполнить в SQL Editor проекта staging.
-- Файлы в Storage (бакет submissions, папки заданий нагрузки) удаляет
-- run.ts после S6; оставшиеся — Dashboard → Storage.
-- =============================================================================

-- 1. Аккаунты: каскадом — профили, их inbox, push-подписки, лимиты ИИ
delete from auth.users where email like '%.load@example.com';

-- 2. Строки учреждения во всех таблицах с institution_id. Триггеры и
--    проверки внешних ключей на время удаления выключены (replica): иначе
--    порядок таблиц и защитные триггеры (архив, сдачи) мешают — удаляется
--    всё учреждение целиком, висячих ссылок не остаётся.
begin;
set local session_replication_role = replica;
do $$
declare
  t record;
begin
  for t in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables tb
        on tb.table_schema = c.table_schema and tb.table_name = c.table_name
     where c.table_schema = 'public' and c.column_name = 'institution_id'
       and tb.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where institution_id = %L',
                   t.table_name, '10ad0000-0000-4000-8000-000000000001');
  end loop;
end $$;
delete from public.institutions where id = '10ad0000-0000-4000-8000-000000000001';
commit;

-- 3. Проверка: всё по нулям
select (select count(*) from public.students where institution_id = '10ad0000-0000-4000-8000-000000000001') as students,
       (select count(*) from auth.users where email like '%.load@example.com') as accounts;
