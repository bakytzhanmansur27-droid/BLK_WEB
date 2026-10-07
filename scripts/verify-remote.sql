-- Проверка демо-данных в Supabase после миграции и seed.sql.
-- Вставить в SQL Editor → Run. Повторяет проверки scripts/verify-seed.ts
-- (эталонные значения — из lib/data/seed.ts). Каждая строка: PASS/FAIL.
with
counts as (
  select (select count(*) from public.groups) as groups,
         (select count(*) from public.rooms) as rooms,
         (select count(*) from public.subjects) as subjects,
         (select count(*) from public.teachers) as teachers,
         (select count(*) from public.students) as students,
         (select count(*) from public.lessons) as lessons,
         (select count(*) from public.grades) as grades,
         (select count(*) from public.attendance) as attendance
),
-- Шкала по умолчанию = DEFAULT_SCALE из lib/data/institution.ts (эталон GPA — для неё)
gpa as (
  select round(sum((case when g.final >= 95 then 4.0 when g.final >= 90 then 3.67
                         when g.final >= 85 then 3.33 when g.final >= 80 then 3.0
                         when g.final >= 75 then 2.67 when g.final >= 70 then 2.33
                         when g.final >= 65 then 2.0 when g.final >= 60 then 1.67
                         when g.final >= 55 then 1.33 when g.final >= 50 then 1.0
                         else 0 end) * s.credits) / sum(s.credits), 2) as value
  from public.grades g join public.subjects s on s.id = g.subject_id
  where g.student_id = 'ST-24002'
),
att as (
  select count(*) filter (where present) as attended, count(*) as total
  from public.attendance where student_id = 'ST-24002'
)
select 'таблицы: 5/6/11/12/23/39/160/1060' as "проверка",
       case when (groups, rooms, subjects, teachers, students, lessons, grades, attendance)
                 = (5, 6, 11, 12, 23, 39, 160, 1060) then 'PASS' else 'FAIL' end as "итог",
       format('%s/%s/%s/%s/%s/%s/%s/%s', groups, rooms, subjects, teachers, students,
              lessons, grades, attendance) as "факт"
from counts
union all
select 'настройки учреждения: одна запись',
       case when count(*) = 1 then 'PASS' else 'FAIL' end, count(*) || ' строк'
from public.institution_settings
union all
select 'final = grade_final() (доли из настроек учреждения)',
       case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*) || ' расхождений'
from public.grades where final is distinct from public.grade_final(rk1, rk2, exam)
union all
select 'GPA Данияра (ST-24002) = 3.85',
       case when value = 3.85 then 'PASS' else 'FAIL' end, value::text
from gpa
union all
select 'посещаемость Данияра = 63/68 (92%)',
       case when (attended, total) = (63, 68) then 'PASS' else 'FAIL' end,
       attended || '/' || total || ' = ' || floor(attended * 100.0 / nullif(total, 0)) || '%'
from att
union all
select 'группа у каждого студента есть в groups',
       case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*) || ' без группы'
from public.students st left join public.groups g on g.id = st.group_id where g.id is null
union all
select 'audit_log пуст (seed не пишет в журнал)',
       case when count(*) = 0 then 'PASS' else 'FAIL' end, count(*) || ' записей'
from public.audit_log
union all
select 'RLS включён на всех таблицах public',
       case when count(*) = 0 then 'PASS' else 'FAIL' end,
       coalesce(string_agg(relname, ', '), 'все')
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
