-- =============================================================================
-- Фон кабинета (Настройки студента → «Фоны», lib/backgrounds.ts).
--
--   * public.ui_prefs — строка на профиль: background_id (null — «Без фона»,
--     как было до этой миграции), размытие слоя 0–30 px (по умолчанию 6), затемнение 0–75 %.
--     Нижняя граница затемнения у каждого фона своя (minDim каталога) — её
--     держит клиент, база проверяет только общий диапазон.
--   * Читает только владелец: ни админ учреждения, ни преподаватель, ни
--     разработчик чужой фон не видят (отдельная таблица, а не колонка
--     profiles: профили своего учреждения админу видны целиком).
--   * Пишет только RPC set_my_background() — свой профиль, учреждение — из
--     профиля; прямых insert / update / delete у клиента нет.
--   * Одна строка на аккаунт — телефон и веб видят один выбор.
--
-- ПОРЯДОК ВЫКАТА: можно до или после кода. Код без миграции: у всех «Без
-- фона» (как сейчас), «Применить» — «Функция появится после обновления базы
-- данных». Миграция без кода: таблица пустая.
-- Проверки: раздел ui_prefs, tenants и schema в scripts/rls-test.sql.
-- =============================================================================

create table public.ui_prefs (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  institution_id uuid not null default public.default_institution()
    references public.institutions (id),
  background_id text
    constraint ui_prefs_background_format
      check (background_id is null or background_id ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  background_blur smallint not null default 6
    constraint ui_prefs_blur_range check (background_blur between 0 and 30),
  background_dim smallint not null default 35
    constraint ui_prefs_dim_range check (background_dim between 0 and 75),
  updated_at timestamptz not null default now()
);
create index ui_prefs_institution on public.ui_prefs (institution_id);

alter table public.ui_prefs enable row level security;
revoke all on public.ui_prefs from public, anon, authenticated;
grant select on public.ui_prefs to authenticated;

create policy "owner: read" on public.ui_prefs
  for select to authenticated
  using (profile_id = (select auth.uid()));

create policy "institution: own" on public.ui_prefs
  as restrictive for all to authenticated
  using (institution_id = (select public.current_institution()))
  with check (institution_id = (select public.current_institution()));

create policy "developer: no institution data" on public.ui_prefs
  as restrictive for all to authenticated
  using (not (select public.is_developer()))
  with check (not (select public.is_developer()));

-- Свой фон: null — «Без фона». Размытие и затемнение — в общих границах.
create or replace function public.set_my_background(
  p_background text,
  p_blur integer,
  p_dim integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inst uuid;
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  select institution_id into v_inst from public.profiles where id = auth.uid();
  if v_inst is null then
    raise exception 'Фон — только для аккаунта учреждения' using errcode = '42501';
  end if;
  if p_background is not null and p_background !~ '^[a-z0-9][a-z0-9-]{0,39}$' then
    raise exception 'Неизвестный фон' using errcode = '22023';
  end if;
  if p_blur is null or p_blur not between 0 and 30 then
    raise exception 'Размытие — от 0 до 30' using errcode = '22023';
  end if;
  if p_dim is null or p_dim not between 0 and 75 then
    raise exception 'Затемнение — от 0 до 75' using errcode = '22023';
  end if;
  insert into public.ui_prefs (profile_id, institution_id, background_id, background_blur, background_dim)
  values (auth.uid(), v_inst, p_background, p_blur, p_dim)
  on conflict (profile_id) do update
    set institution_id = excluded.institution_id,
        background_id = excluded.background_id,
        background_blur = excluded.background_blur,
        background_dim = excluded.background_dim,
        updated_at = now();
end;
$$;

revoke execute on function public.set_my_background(text, integer, integer) from public, anon;
grant execute on function public.set_my_background(text, integer, integer) to authenticated;
