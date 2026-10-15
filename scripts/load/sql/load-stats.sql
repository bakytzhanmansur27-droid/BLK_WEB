-- =============================================================================
-- ТОЛЬКО STAGING. Не миграция — выполнить вручную в SQL Editor проекта
-- staging (docs/load-test-setup.md, шаг 5). В продакшен не применять.
--
-- load_test_stats() — что показать после ступени нагрузки (run.ts зовёт её
-- секретным ключом): размер базы и крупнейших таблиц, соединения по
-- состояниям, max_connections, попадание в кеш, топ-10 запросов по общему
-- времени (pg_stat_statements). load_test_stats_reset() — обнулить
-- pg_stat_statements перед ступенью.
-- Обе — только service_role; работают, только если в базе есть учреждение
-- нагрузки (scripts/load/seed-staging.ts), иначе ошибка.
-- =============================================================================

create extension if not exists pg_stat_statements with schema extensions;

create or replace function public.load_test_stats()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v jsonb;
  v_top jsonb;
begin
  if not exists (select 1 from public.institutions where id = '10ad0000-0000-4000-8000-000000000001') then
    raise exception 'load_test_stats: это не база нагрузочного теста';
  end if;

  select jsonb_build_object(
    'at', now(),
    'db_size_bytes', pg_database_size(current_database()),
    'max_connections', current_setting('max_connections')::int,
    'connections', (
      select coalesce(jsonb_object_agg(coalesce(state, 'background'), n), '{}')
        from (select state, count(*) as n from pg_stat_activity
               where datname = current_database() group by 1) t),
    'connections_by_app', (
      select coalesce(jsonb_object_agg(app, n), '{}')
        from (select coalesce(nullif(application_name, ''), usename::text, '?') as app, count(*) as n
                from pg_stat_activity where datname = current_database() group by 1) t),
    'cache_hit', (
      select round(sum(blks_hit)::numeric / nullif(sum(blks_hit) + sum(blks_read), 0), 4)
        from pg_stat_database where datname = current_database()),
    'tables', (
      select coalesce(jsonb_agg(jsonb_build_object(
               'table', relname, 'bytes', bytes, 'rows', n_live_tup,
               'seq_scan', seq_scan, 'idx_scan', idx_scan) order by bytes desc), '[]')
        from (select relname, pg_total_relation_size(relid) as bytes, n_live_tup,
                     seq_scan, coalesce(idx_scan, 0) as idx_scan
                from pg_stat_user_tables where schemaname = 'public'
               order by 2 desc limit 15) t)
  ) into v;

  if to_regclass('extensions.pg_stat_statements') is not null then
    execute $q$
      select coalesce(jsonb_agg(x), '[]') from (
        select left(regexp_replace(query, '\s+', ' ', 'g'), 400) as query,
               calls,
               round(total_exec_time::numeric, 1) as total_ms,
               round(mean_exec_time::numeric, 2) as mean_ms,
               rows
          from extensions.pg_stat_statements
         where query not ilike '%pg_stat_statements%'
         order by total_exec_time desc
         limit 10) x
    $q$ into v_top;
    v := v || jsonb_build_object('top_queries', v_top);
  end if;
  return v;
end;
$$;

create or replace function public.load_test_stats_reset()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (select 1 from public.institutions where id = '10ad0000-0000-4000-8000-000000000001') then
    raise exception 'load_test_stats_reset: это не база нагрузочного теста';
  end if;
  if to_regclass('extensions.pg_stat_statements') is not null then
    perform extensions.pg_stat_statements_reset();
  end if;
end;
$$;

revoke execute on function public.load_test_stats() from public, anon, authenticated;
revoke execute on function public.load_test_stats_reset() from public, anon, authenticated;
grant execute on function public.load_test_stats() to service_role;
grant execute on function public.load_test_stats_reset() to service_role;
