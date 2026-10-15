-- =============================================================================
-- ИИ: устойчивость к лимитам Google (429).
--
-- requestGemini (lib/ai/server.ts) на 429 переключается на запасную модель и
-- запоминает паузу модели до сброса квоты. Здесь — что для этого нужно в базе:
--
-- 1. ai_usage.status: + fallback (ответила запасная модель), + quota_429 (не
--    ответила ни одна, последняя — 429 или обе на паузе; пользователю
--    «ИИ сейчас перегружен»). overloaded — то же при 500/503/таймауте.
--    limit — прежние строки с 429 (новые не пишутся).
-- 2. ai_usage.http_429 — сколько ответов 429 было за вызов.
-- 3. refund_ai_quota(profile, feature) — вернуть списанный take_ai_quota
--    вызов, когда ИИ не ответил. Только секретным ключом (service_role): под
--    сессией пользователь вернул бы себе любой лимит.
-- 4. dev_ai_usage(): за сутки — ответы основной / запасной модели, число 429
--    и отказов «перегружен»; ошибки — всё, кроме ok и fallback.
-- =============================================================================

alter table public.ai_usage drop constraint ai_usage_status_check;
alter table public.ai_usage add constraint ai_usage_status_check check (status in (
  'ok', 'fallback', 'quota_429', 'overloaded', 'limit', 'network', 'unavailable',
  'blocked', 'bad_response'
));

alter table public.ai_usage
  add column http_429 smallint not null default 0 check (http_429 >= 0);

create function public.refund_ai_quota(p_profile uuid, p_feature text)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.ai_rate_events
   where id = (
     select e.id from public.ai_rate_events e
      where e.profile_id = p_profile
        and e.feature = p_feature
        and e.created_at > now() - interval '5 minutes'
      order by e.created_at desc
      limit 1
   );
$$;

revoke execute on function public.refund_ai_quota(uuid, text) from public, anon, authenticated;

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

  with usage as (
    select * from public.ai_usage
     where p_institution is null or institution_id = p_institution
  ),
  days as (
    select generate_series(v_today - 13, v_today, interval '1 day')::date as d
  ),
  u as (
    select (created_at at time zone 'Asia/Almaty')::date as d,
           count(*) as requests,
           count(*) filter (where status not in ('ok', 'fallback')) as errors,
           count(*) filter (where status in ('overloaded', 'quota_429')) as overloaded,
           count(*) filter (where fallback_used) as fallback,
           round(avg(latency_ms)) as latency
      from usage where created_at >= v_from group by 1
  )
  select jsonb_agg(jsonb_build_object(
           'date', days.d,
           'requests', coalesce(u.requests, 0),
           'errors', coalesce(u.errors, 0),
           'overloaded', coalesce(u.overloaded, 0),
           'fallback', coalesce(u.fallback, 0),
           'latency_ms', u.latency
         ) order by days.d)
    into v_days
    from days left join u on u.d = days.d;

  select jsonb_build_object(
           'requests', count(*),
           'errors', count(*) filter (where status not in ('ok', 'fallback')),
           'overloaded', count(*) filter (where status = 'overloaded'),
           'limit', count(*) filter (where status = 'limit'),
           'fallback', count(*) filter (where fallback_used),
           -- Ответ получен (blocked — тоже ответ модели, заменённый на R2)
           'primary_answers', count(*) filter (
             where status = 'ok' or (status = 'blocked' and not fallback_used)),
           'fallback_answers', count(*) filter (
             where status = 'fallback' or (status = 'blocked' and fallback_used)),
           'http_429', coalesce(sum(http_429), 0),
           'overloaded_refusals', count(*) filter (where status in ('overloaded', 'quota_429')),
           'latency_ms', round(avg(latency_ms)),
           'latency_p95_ms', percentile_disc(0.95) within group (order by latency_ms),
           'input_chars', coalesce(sum(input_chars), 0),
           'output_chars', coalesce(sum(output_chars), 0)
         )
    into v_last24
    from public.ai_usage
   where created_at > now() - interval '24 hours'
     and (p_institution is null or institution_id = p_institution);

  select coalesce(jsonb_agg(jsonb_build_object(
           'feature', feature, 'requests', n, 'errors', e, 'latency_ms', l
         ) order by feature), '[]')
    into v_features
    from (select feature, count(*) as n,
                 count(*) filter (where status not in ('ok', 'fallback')) as e,
                 round(avg(latency_ms)) as l
            from public.ai_usage
           where created_at > now() - interval '24 hours'
             and (p_institution is null or institution_id = p_institution)
           group by feature) t;

  select coalesce(jsonb_agg(jsonb_build_object('model', model, 'requests', n) order by n desc), '[]')
    into v_models
    from (select coalesce(model, '—') as model, count(*) as n
            from public.ai_usage
           where created_at > now() - interval '24 hours'
             and (p_institution is null or institution_id = p_institution)
           group by 1) t;

  return jsonb_build_object(
    'last24', v_last24,
    'features', v_features,
    'models', v_models,
    'days', v_days
  );
end;
$$;
