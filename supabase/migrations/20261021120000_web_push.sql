-- =============================================================================
-- Центр уведомлений, этап 2: Web Push на телефон и компьютер.
--
-- push_subscriptions — подписки браузеров (одна строка на endpoint). Видит и
-- удаляет человек только свои; сохраняет — save_push_subscription() (если на
-- этом браузере раньше был другой аккаунт, подписка переходит к новому).
--
-- Outbox — сама лента inbox:
--   push_pending    — уведомление нужно отправить (ставит триггер ниже:
--                     есть подписки; объявления — только «Важное» и «Срочное»;
--                     merge — снова, когда обновилось непрочитанное);
--   push_sent_at    — когда отправили последний раз;
--   push_claimed_at — аренда: отправитель взял строку (2 мин).
-- Отправляет Route Handler POST /api/push/dispatch (секретный ключ):
-- claim_push_batch() → web-push → finish_push_batch(). Повтор по тому же
-- ключу (merge) — не чаще раза в 30 мин; прочитанное и старше 12 ч — не
-- отправляется.
--
-- Кто будит отправителя:
--   * триггер на inbox — pg_net, один запрос на транзакцию (адрес и секрет —
--     в Supabase Vault: push_dispatch_url, push_dispatch_secret; без них или
--     без pg_net — ничего не делает);
--   * pg_cron раз в 5 мин — только если есть что отправить (отложенные merge,
--     сбои сети);
--   * клиент после своих действий и Vercel Cron раз в сутки.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Подписки
-- -----------------------------------------------------------------------------

-- Только адреса push-сервисов браузеров: отправитель ходит на endpoint
-- с сервера, произвольный адрес превратил бы его в прокси (SSRF)
create function public.push_endpoint_ok(p_endpoint text)
returns boolean
language sql immutable set search_path = ''
as $$
  select p_endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)(:443)?/'
     and length(p_endpoint) <= 1000
$$;

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (public.push_endpoint_ok(endpoint)),
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 100),
  user_agent text not null default '' check (length(user_agent) <= 500),
  created_at timestamptz not null default now(),
  last_ok_at timestamptz
);

create index on public.push_subscriptions (profile_id);

alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

create policy "self: own subscriptions" on public.push_subscriptions
  for select to authenticated
  using (profile_id = (select auth.uid()));

create policy "self: delete own subscriptions" on public.push_subscriptions
  for delete to authenticated
  using (profile_id = (select auth.uid()));

-- Сколько устройств на человека (старые вытесняются).
create function public.push_max_devices()
returns int language sql immutable set search_path = '' as $$ select 10 $$;

-- Подписать этот браузер на свои уведомления (повторно — обновить ключи)
create function public.save_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default ''
)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Войдите, чтобы включить push' using errcode = '42501';
  end if;
  if not public.push_endpoint_ok(coalesce(p_endpoint, '')) then
    raise exception 'Этот браузер не поддерживается для push' using errcode = '22023';
  end if;

  insert into public.push_subscriptions as s (profile_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(coalesce(p_user_agent, ''), 500))
  on conflict (endpoint) do update
     set profile_id = excluded.profile_id,
         p256dh = excluded.p256dh,
         auth = excluded.auth,
         user_agent = excluded.user_agent,
         -- Браузер перешёл к другому аккаунту — это новая подписка
         created_at = case when s.profile_id = excluded.profile_id then s.created_at else now() end,
         last_ok_at = case when s.profile_id = excluded.profile_id then s.last_ok_at end;

  delete from public.push_subscriptions
   where profile_id = auth.uid()
     and id not in (
       select id from public.push_subscriptions
        where profile_id = auth.uid()
        order by created_at desc
        limit public.push_max_devices()
     );
end;
$$;

-- -----------------------------------------------------------------------------
-- Outbox в ленте
-- -----------------------------------------------------------------------------
alter table public.inbox
  add column push_pending boolean not null default false,
  add column push_sent_at timestamptz,
  add column push_claimed_at timestamptz;

create index inbox_push_pending on public.inbox (created_at) where push_pending;
create index inbox_push_sent on public.inbox (profile_id, key, push_sent_at)
  where push_sent_at is not null;

-- Старше — уже не отправляем (дневной Cron не шлёт вчерашнее).
create function public.push_max_age()
returns interval language sql immutable set search_path = '' as $$ select interval '12 hours' $$;

-- Повторный push по тому же ключу (merge) — не чаще.
create function public.push_merge_pause()
returns interval language sql immutable set search_path = '' as $$ select interval '30 minutes' $$;

-- Аренда: строку, взятую отправителем, через это время может взять другой.
create function public.push_lease()
returns interval language sql immutable set search_path = '' as $$ select interval '2 minutes' $$;

-- Нужен ли push по этому уведомлению (объявления «Инфо» — только в ленте)
create function public.push_wanted(p_profile uuid, p_kind text, p_ref jsonb)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (p_kind <> 'announcement' or p_ref ->> 'level' in ('important', 'urgent'))
     and exists (select 1 from public.push_subscriptions where profile_id = p_profile)
$$;

-- Новое уведомление и обновлённое непрочитанное (merge) — в очередь;
-- прочитанное — из очереди
create function public.inbox_push_state()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.push_pending := new.read_at is null
      and public.push_wanted(new.profile_id, new.kind, new.ref);
    new.push_sent_at := null;
    new.push_claimed_at := null;
  elsif new.read_at is not null then
    new.push_pending := false;
  elsif new.created_at is distinct from old.created_at then
    -- notify(…, 'merge'): тот же ключ, новый текст. Пауза — в claim_push_batch()
    new.push_pending := public.push_wanted(new.profile_id, new.kind, new.ref);
    new.push_claimed_at := null;
  end if;
  return new;
end;
$$;

create trigger inbox_push_state
  before insert or update on public.inbox
  for each row execute function public.inbox_push_state();

-- Уже существующие уведомления не рассылаем
update public.inbox set push_pending = false where push_pending;

-- -----------------------------------------------------------------------------
-- Разбудить отправителя: POST {push_dispatch_url} c x-push-secret (pg_net).
-- Один запрос на транзакцию — pg_net отправит его после commit, когда строки
-- уже видны. Нет pg_net / Vault / секретов — ничего не делает; ошибка здесь
-- никогда не ломает запись оценки или объявления.
-- -----------------------------------------------------------------------------
create function public.push_kick()
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if current_setting('blk.push_kicked', true) = '1' then
    return;
  end if;
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (
       select 1 from pg_catalog.pg_proc p
         join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'net' and p.proname = 'http_post'
     ) then
    return;
  end if;

  execute $q$
    select max(decrypted_secret) filter (where name = 'push_dispatch_url'),
           max(decrypted_secret) filter (where name = 'push_dispatch_secret')
      from vault.decrypted_secrets
     where name in ('push_dispatch_url', 'push_dispatch_secret')
  $q$ into v_url, v_secret;
  if v_url is null or v_secret is null then
    return;
  end if;

  execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := $2, timeout_milliseconds := 10000)'
    using v_url, jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret);
  perform set_config('blk.push_kicked', '1', true);
exception
  when others then
    raise notice 'push_kick: %', sqlerrm;
end;
$$;

create function public.inbox_push_kick()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from fresh where push_pending and push_claimed_at is null) then
    perform public.push_kick();
  end if;
  return null;
end;
$$;

-- Transition table — только у триггера с одним событием, поэтому два
create trigger inbox_push_kick_insert
  after insert on public.inbox
  referencing new table as fresh
  for each statement execute function public.inbox_push_kick();

create trigger inbox_push_kick_update
  after update on public.inbox
  referencing new table as fresh
  for each statement execute function public.inbox_push_kick();

-- -----------------------------------------------------------------------------
-- Отправитель (только секретный ключ / service_role)
-- -----------------------------------------------------------------------------

-- Взять пачку к отправке: аренда push_claimed_at, параллельный отправитель
-- пропускает занятые строки (skip locked) и взятые недавно (аренда)
create function public.claim_push_batch(p_limit int default 100)
returns table (
  id uuid,
  profile_id uuid,
  role text,
  kind text,
  title text,
  body text,
  level text,
  key text
)
language plpgsql security definer set search_path = ''
as $$
#variable_conflict use_column
begin
  -- Прочитанные и устаревшие — без отправки
  update public.inbox i
     set push_pending = false
   where i.push_pending
     and (i.read_at is not null or i.created_at < now() - public.push_max_age());

  return query
  with due as (
    select i.id
      from public.inbox i
     where i.push_pending
       and (i.push_claimed_at is null or i.push_claimed_at < now() - public.push_lease())
       and (i.key is null or not exists (
         select 1 from public.inbox o
          where o.profile_id = i.profile_id and o.key = i.key
            and o.push_sent_at > now() - public.push_merge_pause()
       ))
     order by i.created_at
     limit greatest(1, least(coalesce(p_limit, 100), 500))
     for update of i skip locked
  ),
  claimed as (
    update public.inbox i
       set push_claimed_at = now()
      from due
     where i.id = due.id
    returning i.id, i.profile_id, i.kind, i.title, i.body, i.ref, i.key
  )
  select c.id, c.profile_id, p.role::text, c.kind, c.title, c.body,
         c.ref ->> 'level', c.key
    from claimed c
    join public.profiles p on p.id = c.profile_id;
end;
$$;

-- Отправлено (или отправлять некуда). Если пока отправляли, текст обновился
-- (merge сбросил аренду) — строка остаётся в очереди, но с паузой от этой отправки
create function public.finish_push_batch(p_ids uuid[])
returns void
language sql security definer set search_path = ''
as $$
  update public.inbox
     set push_sent_at = now(),
         push_pending = push_pending and push_claimed_at is null,
         push_claimed_at = null
   where id = any (p_ids)
$$;

-- Есть ли что отправить (для pg_cron): без аренды и вне паузы
create function public.push_kick_due()
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (
    select 1 from public.inbox i
     where i.push_pending and i.read_at is null
       and i.created_at > now() - public.push_max_age()
       and (i.push_claimed_at is null or i.push_claimed_at < now() - public.push_lease())
       and (i.key is null or not exists (
         select 1 from public.inbox o
          where o.profile_id = i.profile_id and o.key = i.key
            and o.push_sent_at > now() - public.push_merge_pause()
       ))
  ) then
    perform public.push_kick();
  end if;
end;
$$;

revoke execute on function public.push_wanted(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.push_kick() from public, anon, authenticated;
revoke execute on function public.push_kick_due() from public, anon, authenticated;
revoke execute on function public.claim_push_batch(int) from public, anon, authenticated;
revoke execute on function public.finish_push_batch(uuid[]) from public, anon, authenticated;
revoke execute on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- pg_net (если доступен) и pg_cron: досылать отложенное раз в 5 минут
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net;
  end if;
exception
  when others then
    raise notice 'pg_net недоступен (%), push будит только клиент и Cron', sqlerrm;
end;
$$;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron with schema pg_catalog;
    perform cron.schedule('push-dispatch', '*/5 * * * *', 'select public.push_kick_due()');
  end if;
exception
  when others then
    raise notice 'pg_cron недоступен (%), отложенный push — по клиенту и Cron', sqlerrm;
end;
$$;
