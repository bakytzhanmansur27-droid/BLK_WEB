-- =============================================================================
-- Панель «ИИ»: кто ответил — по fallback_used, а не по status.
--
-- До 20261104120000_ai_fallback ответ запасной модели писался как
-- status = 'ok' + fallback_used = true; счёт по status относил его к
-- основной. ai_usage_outcome(status, fallback_used) — одна классификация для
-- всех карточек dev_ai_usage():
--   primary  — ответила основная (ok / blocked без запасной),
--   fallback — ответила запасная (fallback, или ok / blocked с fallback_used),
--   refused  — не ответила ни одна, пользователю «перегружен»
--              (quota_429; overloaded — и старые строки 500/503 после запасной),
--   error    — остальное (limit, network, unavailable, bad_response).
-- blocked — ответ модели, заменённый фильтром на R2: модель ответила.
-- Плюс задержка и число ответов по каждой модели и по исходу.
-- =============================================================================

create function public.ai_usage_outcome(p_status text, p_fallback_used boolean)
returns text
language sql immutable set search_path = ''
as $$
  select case
    when p_status = 'fallback'
      or (p_status in ('ok', 'blocked') and p_fallback_used) then 'fallback'
    when p_status in ('ok', 'blocked') then 'primary'
    when p_status in ('quota_429', 'overloaded') then 'refused'
    else 'error'
  end
$$;

revoke execute on function public.ai_usage_outcome(text, boolean) from public, anon, authenticated;

-- Строки журнала с исходом — источник всех агрегатов dev_ai_usage()
create function public.ai_usage_rows(p_institution uuid, p_from timestamptz)
returns table (
  created_at timestamptz, feature text, model text, outcome text,
  latency_ms int, input_chars int, output_chars int, http_429 int
)
language sql stable set search_path = ''
as $$
  select u.created_at, u.feature, u.model,
         public.ai_usage_outcome(u.status, u.fallback_used),
         u.latency_ms, u.input_chars, u.output_chars, u.http_429
    from public.ai_usage u
   where u.created_at >= p_from
     and (p_institution is null or u.institution_id = p_institution)
$$;

revoke execute on function public.ai_usage_rows(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.dev_ai_usage(p_institution uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Almaty')::date;
  v_from timestamptz := ((v_today - 13)::timestamp at time zone 'Asia/Almaty');
  v_days jsonb;
  v_last24 jsonb;
  v_features jsonb;
  v_models jsonb;
begin
  perform public.require_developer();

  with days as (
    select generate_series(v_today - 13, v_today, interval '1 day')::date as d
  ),
  u as (
    select (created_at at time zone 'Asia/Almaty')::date as d,
           count(*) as requests,
           count(*) filter (where outcome in ('error', 'refused')) as errors,
           count(*) filter (where outcome = 'refused') as overloaded,
           count(*) filter (where outcome = 'primary') as primary_answers,
           count(*) filter (where outcome = 'fallback') as fallback,
           round(avg(latency_ms)) as latency
      from public.ai_usage_rows(p_institution, v_from) group by 1
  )
  select jsonb_agg(jsonb_build_object(
           'date', days.d,
           'requests', coalesce(u.requests, 0),
           'errors', coalesce(u.errors, 0),
           'overloaded', coalesce(u.overloaded, 0),
           'primary', coalesce(u.primary_answers, 0),
           'fallback', coalesce(u.fallback, 0),
           'latency_ms', u.latency
         ) order by days.d)
    into v_days
    from days left join u on u.d = days.d;

  select jsonb_build_object(
           'requests', count(*),
           'errors', count(*) filter (where outcome in ('error', 'refused')),
           'primary_answers', count(*) filter (where outcome = 'primary'),
           'fallback_answers', count(*) filter (where outcome = 'fallback'),
           'overloaded_refusals', count(*) filter (where outcome = 'refused'),
           'http_429', coalesce(sum(http_429), 0),
           'latency_ms', round(avg(latency_ms)),
           'latency_p95_ms', percentile_disc(0.95) within group (order by latency_ms),
           'latency_primary_ms', round(avg(latency_ms) filter (where outcome = 'primary')),
           'latency_fallback_ms', round(avg(latency_ms) filter (where outcome = 'fallback')),
           'input_chars', coalesce(sum(input_chars), 0),
           'output_chars', coalesce(sum(output_chars), 0)
         )
    into v_last24
    from public.ai_usage_rows(p_institution, now() - interval '24 hours');

  select coalesce(jsonb_agg(jsonb_build_object(
           'feature', feature, 'requests', n, 'errors', e, 'latency_ms', l
         ) order by feature), '[]')
    into v_features
    from (select feature, count(*) as n,
                 count(*) filter (where outcome in ('error', 'refused')) as e,
                 round(avg(latency_ms)) as l
            from public.ai_usage_rows(p_institution, now() - interval '24 hours')
           group by feature) t;

  -- model — модель последней попытки: у ответа — та, что ответила
  select coalesce(jsonb_agg(jsonb_build_object(
           'model', model, 'requests', n, 'answers', a, 'latency_ms', l
         ) order by n desc), '[]')
    into v_models
    from (select coalesce(model, '—') as model, count(*) as n,
                 count(*) filter (where outcome in ('primary', 'fallback')) as a,
                 round(avg(latency_ms) filter (where outcome in ('primary', 'fallback'))) as l
            from public.ai_usage_rows(p_institution, now() - interval '24 hours')
           group by 1) t;

  return jsonb_build_object(
    'last24', v_last24,
    'features', v_features,
    'models', v_models,
    'days', v_days
  );
end;
$$;
