-- =============================================================================
-- Справочники BLK_WEB: кураторы и старосты групп, корпуса и типы аудиторий.
-- СГЕНЕРИРОВАНО scripts/seed.ts из lib/data/seed.ts (DATA_VERSION 14).
--
-- Для базы, куда уже залит прежний seed.sql. Выполнять после миграции
-- 20261003120000_admin_directories.sql. Повторный запуск безопасен.
-- Для пустой базы — просто seed.sql.
-- =============================================================================

begin;

-- Учреждение №1 (миграция 20261025120000_institutions): institution_id по умолчанию
select set_config('blk.institution', '00000000-0000-4000-8000-000000000001', true);

update public.rooms set building = 'Главный корпус', type = 'lecture'::public.room_type where id = '118' and institution_id = '00000000-0000-4000-8000-000000000001';
update public.rooms set building = 'Главный корпус', type = 'computer_lab'::public.room_type where id = '210' and institution_id = '00000000-0000-4000-8000-000000000001';
update public.rooms set building = 'Главный корпус', type = 'computer_lab'::public.room_type where id = '305' and institution_id = '00000000-0000-4000-8000-000000000001';
update public.rooms set building = 'Главный корпус', type = 'lecture'::public.room_type where id = '402' and institution_id = '00000000-0000-4000-8000-000000000001';
update public.rooms set building = 'Корпус Б', type = 'lecture'::public.room_type where id = '501' and institution_id = '00000000-0000-4000-8000-000000000001';
update public.rooms set building = 'Спорткомплекс', type = 'gym'::public.room_type where id = 'gym' and institution_id = '00000000-0000-4000-8000-000000000001';

update public.groups set curator_id = 'T-001' where id = 'CS-2401' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.teachers where id = 'T-001' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set curator_id = 'T-003' where id = 'CS-2402' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.teachers where id = 'T-003' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set curator_id = 'T-004' where id = 'SE-2402' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.teachers where id = 'T-004' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set curator_id = 'T-009' where id = 'SE-2303' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.teachers where id = 'T-009' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set curator_id = 'T-005' where id = 'IT-2205' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.teachers where id = 'T-005' and institution_id = '00000000-0000-4000-8000-000000000001');

update public.groups set headman_id = 'ST-24001' where id = 'CS-2401' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.students where id = 'ST-24001' and group_id = 'CS-2401' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set headman_id = 'ST-24008' where id = 'CS-2402' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.students where id = 'ST-24008' and group_id = 'CS-2402' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set headman_id = 'ST-24004' where id = 'SE-2402' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.students where id = 'ST-24004' and group_id = 'SE-2402' and institution_id = '00000000-0000-4000-8000-000000000001');
update public.groups set headman_id = 'ST-23005' where id = 'SE-2303' and institution_id = '00000000-0000-4000-8000-000000000001' and exists (select 1 from public.students where id = 'ST-23005' and group_id = 'SE-2303' and institution_id = '00000000-0000-4000-8000-000000000001');

-- Заполнение справочников — не действие пользователя
delete from public.audit_log where actor_id is null
  and table_name in ('groups', 'rooms', 'curriculum');

commit;
