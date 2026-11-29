-- =============================================================================
-- «Telegram-дежурный»: состояние алертов и счётчики событий за окно.
--
-- Пишет и читает только сервер секретным ключом (lib/telegram-notify):
-- клиенту таблицы и функции закрыты целиком. Личных данных нет — ключи
-- алертов, числа, названия маршрутов («/api/ai/blink»).
-- =============================================================================

-- Состояние алерта / дайджеста по ключу ('ai', 'server', 'login',
-- 'firstlogin:…'): когда слали, идёт ли сейчас алерт, последнее значение.
-- version — для сравнения-и-записи (два инстанса не пошлют один алерт дважды)
create table public.telegram_alert_state (
  key text primary key check (length(key) between 1 and 200),
  last_alert_at timestamptz,
  last_value numeric,
  alerting boolean not null default false,
  counters jsonb not null default '{}'::jsonb
    check (jsonb_typeof(counters) = 'object'),
  version int not null default 0,
  updated_at timestamptz not null default now()
);

-- Счётчики по минутам: ошибки сервера по маршруту, удачные / неудачные входы
create table public.telegram_event_counts (
  kind text not null check (kind in ('server_5xx', 'login_ok', 'login_fail')),
  label text not null default '' check (length(label) <= 200),
  bucket timestamptz not null,
  n int not null default 0 check (n >= 0),
  primary key (kind, label, bucket)
);
create index telegram_event_counts_bucket on public.telegram_event_counts (kind, bucket desc);

alter table public.telegram_alert_state enable row level security;
alter table public.telegram_event_counts enable row level security;
revoke all on public.telegram_alert_state from public, anon, authenticated;
revoke all on public.telegram_event_counts from public, anon, authenticated;

create or replace function public.platform_tables()
returns text[] language sql immutable set search_path = '' as $$
  select array['profiles', 'inbox', 'push_subscriptions', 'support_tickets',
               'app_settings', 'ai_usage', 'institutions', 'ai_rate_events',
               'auth_login_attempts', 'certificate_verify_attempts',
               'telegram_alert_state', 'telegram_event_counts']
$$;

-- +n к счётчику текущей минуты. Старше 15 дней (недельная сводка сравнивает
-- две недели) — удаляются изредка, без отдельного cron
create or replace function public.telegram_bump(p_kind text, p_label text default '', p_n int default 1)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.telegram_event_counts (kind, label, bucket, n)
  values (p_kind, left(coalesce(p_label, ''), 200), date_trunc('minute', now()), greatest(p_n, 0))
  on conflict (kind, label, bucket)
  do update set n = public.telegram_event_counts.n + excluded.n;
  if random() < 0.02 then
    delete from public.telegram_event_counts where bucket < now() - interval '15 days';
  end if;
end;
$$;

revoke execute on function public.telegram_bump(text, text, int) from public, anon, authenticated;
