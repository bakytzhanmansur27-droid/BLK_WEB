-- =============================================================================
-- Оплата: списки админа страницами на сервере и итоги в базе.
--
-- PostgREST отдаёт не больше 1000 строк на ответ: клиент читал планы и чеки
-- целиком, и при большем числе строк они молча обрезались (docs/audit-1000-rows.md).
--
--   * tuition_plan_rows() — строки вкладки «Планы»: фильтры здесь, порядок и
--     страницы — запросом (.order().range(), count: exact).
--   * tuition_year_totals() — итоги учебного года для шапки раздела.
--
-- Обе security invoker: RLS та же, что у таблиц; права не меняются.
--
-- ПОРЯДОК ВЫКАТА: миграция — до деплоя кода. Код без миграции: вкладка
-- «Планы» показывает «Функция появится после обновления базы данных», шапка —
-- без сумм; чеки и должники работают. Миграция без кода: функции никто не
-- зовёт. Проверки: раздел payments в scripts/rls-test.sql, db:verify-seed.
-- =============================================================================

-- Студенты на платной основе (не в архиве) и все, у кого есть план на год.
-- p_show: all | noplan (без плана) | debt (план с остатком).
create function public.tuition_plan_rows(
  p_year int,
  p_query text default '',
  p_group text default null,
  p_show text default 'all'
)
returns table (
  student_id text,
  student_name text,
  group_id text,
  funding text,
  plan_id uuid
)
language sql stable security invoker set search_path = ''
as $$
  select s.id, s.full_name, s.group_id, f.funding, p.id
    from public.students s
    left join public.student_funding f
      on f.institution_id = s.institution_id and f.student_id = s.id
    left join public.tuition_plans p
      on p.institution_id = s.institution_id and p.student_id = s.id
     and p.academic_year = p_year
   where (select public.is_admin())
     and ((f.funding = 'paid' and s.archived_at is null) or p.id is not null)
     and (p_group is null or s.group_id = p_group)
     and (coalesce(p_query, '') = ''
          or strpos(lower(s.full_name), lower(p_query)) > 0
          or strpos(lower(s.id), lower(p_query)) > 0)
     and case p_show
           when 'noplan' then p.id is null
           when 'debt' then p.id is not null and p.total - p.discount > coalesce((
             select sum(coalesce(c.confirmed_amount, c.amount))
               from public.payments c
              where c.plan_id = p.id and c.status = 'confirmed'), 0)
           else true
         end
$$;

revoke execute on function public.tuition_plan_rows(int, text, text, text) from public, anon;
grant execute on function public.tuition_plan_rows(int, text, text, text) to authenticated;

-- Итоги года (= сумма tuitionSummary() по планам). Не админу — null.
create function public.tuition_year_totals(p_year int)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object(
    'plans', (select count(*) from public.tuition_plans p where p.academic_year = p_year),
    'due', (select coalesce(sum(p.total - p.discount), 0)
              from public.tuition_plans p where p.academic_year = p_year),
    'paid', (select coalesce(sum(coalesce(c.confirmed_amount, c.amount)), 0)
               from public.payments c
               join public.tuition_plans p on p.id = c.plan_id
              where p.academic_year = p_year and c.status = 'confirmed'),
    'without_plan', (
      select count(*)
        from public.students s
        join public.student_funding f
          on f.institution_id = s.institution_id and f.student_id = s.id
       where f.funding = 'paid' and s.archived_at is null
         and not exists (
           select 1 from public.tuition_plans x
            where x.institution_id = s.institution_id and x.student_id = s.id
              and x.academic_year = p_year)),
    'years', (
      select coalesce(jsonb_agg(y.academic_year), '[]'::jsonb)
        from (select distinct x.academic_year from public.tuition_plans x) y))
   where (select public.is_admin())
$$;

revoke execute on function public.tuition_year_totals(int) from public, anon;
grant execute on function public.tuition_year_totals(int) to authenticated;

-- Планы года: итоги читают год учреждения целиком
create index if not exists tuition_plans_year
  on public.tuition_plans (institution_id, academic_year);
