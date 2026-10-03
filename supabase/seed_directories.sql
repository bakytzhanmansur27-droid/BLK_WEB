-- =============================================================================
-- Справочники BLK_WEB: кураторы и старосты групп, корпуса и типы аудиторий.
-- СГЕНЕРИРОВАНО scripts/seed.ts из lib/data/seed.ts (DATA_VERSION 6).
--
-- Для базы, куда уже залит прежний seed.sql. Выполнять после миграции
-- 20261003120000_admin_directories.sql. Повторный запуск безопасен.
-- Для пустой базы — просто seed.sql.
-- =============================================================================

begin;

update public.rooms set building = 'Главный корпус', type = 'lecture'::public.room_type where id = '118';
update public.rooms set building = 'Главный корпус', type = 'computer_lab'::public.room_type where id = '210';
update public.rooms set building = 'Главный корпус', type = 'computer_lab'::public.room_type where id = '305';
update public.rooms set building = 'Главный корпус', type = 'lecture'::public.room_type where id = '402';
update public.rooms set building = 'Корпус Б', type = 'lecture'::public.room_type where id = '501';
update public.rooms set building = 'Спорткомплекс', type = 'gym'::public.room_type where id = 'gym';

update public.groups set curator_id = 'T-001' where id = 'CS-2401' and exists (select 1 from public.teachers where id = 'T-001');
update public.groups set curator_id = 'T-003' where id = 'CS-2402' and exists (select 1 from public.teachers where id = 'T-003');
update public.groups set curator_id = 'T-004' where id = 'SE-2402' and exists (select 1 from public.teachers where id = 'T-004');
update public.groups set curator_id = 'T-009' where id = 'SE-2303' and exists (select 1 from public.teachers where id = 'T-009');
update public.groups set curator_id = 'T-005' where id = 'IT-2205' and exists (select 1 from public.teachers where id = 'T-005');

update public.groups set headman_id = 'ST-24001' where id = 'CS-2401' and exists (select 1 from public.students where id = 'ST-24001' and group_id = 'CS-2401');
update public.groups set headman_id = 'ST-24008' where id = 'CS-2402' and exists (select 1 from public.students where id = 'ST-24008' and group_id = 'CS-2402');
update public.groups set headman_id = 'ST-24004' where id = 'SE-2402' and exists (select 1 from public.students where id = 'ST-24004' and group_id = 'SE-2402');
update public.groups set headman_id = 'ST-23005' where id = 'SE-2303' and exists (select 1 from public.students where id = 'ST-23005' and group_id = 'SE-2303');

-- Заполнение справочников — не действие пользователя
delete from public.audit_log where actor_id is null
  and table_name in ('groups', 'rooms', 'curriculum');

commit;
