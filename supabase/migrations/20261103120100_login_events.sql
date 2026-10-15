-- =============================================================================
-- Журнал входов: время и устройство каждого входа по паролю — админу своего
-- учреждения (/settings → «Безопасность»).
--
-- Пишет только сервер (POST /api/auth/login, секретный ключ) после верного
-- пароля; разработчик (вне учреждения) не записывается. Устройство — кратко
-- («Chrome · Windows», deviceLabel() в lib/auth/device.ts), без IP. Старше
-- 180 дней удаляется при следующей записи того же учреждения.
-- =============================================================================

create table public.login_events (
  id bigint generated always as identity primary key,
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  device text not null default '' check (length(device) <= 200)
);
create index login_events_institution_created
  on public.login_events (institution_id, created_at desc);
create index login_events_profile on public.login_events (profile_id);

alter table public.login_events enable row level security;
revoke all on public.login_events from anon, authenticated;
grant select on public.login_events to authenticated;

create policy "admin: read" on public.login_events
  for select to authenticated using ((select public.is_admin()));

create policy "institution: own" on public.login_events
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.login_events
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));
