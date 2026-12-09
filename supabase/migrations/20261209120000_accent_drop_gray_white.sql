-- =============================================================================
-- Серый и Белый убраны из оттенков акцента (ACCENTS в lib/data/institution.ts):
-- на тёмном стекле они почти не отличались от Чёрного. Чёрный остаётся.
--
--   * profiles.accent: у кого личный Серый / Белый — null («Как в
--     учреждении»); check и set_my_accent() их больше не принимают.
--   * institution_settings.accent: Серый / Белый → 'rose' (по умолчанию,
--     DEFAULT_INSTITUTION). Отдельный check; триггер
--     institution_settings_validate() не переписываем — check строже.
--     Изменение учреждения пишет в audit_log триггер institution_settings_after.
--
-- ПОРЯДОК ВЫКАТА: код, потом миграция (TEST → PROD). Код до миграции: в
-- выборе их уже нет, сохранённый Серый / Белый показывается как «Как в
-- учреждении» / по умолчанию (toAccentId их не знает). Миграция до кода:
-- старый клиент при выборе Серого / Белого получит «Неизвестный акцент»,
-- прежний акцент остаётся.
-- Проверки: раздел accents в scripts/rls-test.sql.
-- =============================================================================

update public.profiles set accent = null where accent in ('gray', 'white');

update public.institution_settings set accent = 'rose'
 where accent in ('gray', 'white');

alter table public.profiles drop constraint profiles_accent_check;
alter table public.profiles add constraint profiles_accent_check
  check (accent is null or accent in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral',
                                      'black'));

alter table public.institution_settings
  add constraint institution_settings_accent_check
  check (accent in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral', 'black'));

create or replace function public.set_my_accent(p_accent text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  if p_accent is not null
     and p_accent not in ('rose', 'lilac', 'sky', 'mint', 'sand', 'coral', 'black') then
    raise exception 'Неизвестный акцент' using errcode = '22023';
  end if;
  update public.profiles set accent = p_accent where id = auth.uid();
end;
$$;

revoke execute on function public.set_my_accent(text) from public, anon;
grant execute on function public.set_my_accent(text) to authenticated;
