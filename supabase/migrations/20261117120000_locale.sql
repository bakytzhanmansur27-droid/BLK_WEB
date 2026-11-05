-- Язык интерфейса (docs/i18n.md).
-- profiles.locale — выбор пользователя (дублируется в куке blk_locale, чтобы
-- работать до входа); пишет только set_my_locale().
-- institution_settings.locale — язык писем-приглашений учреждения.

alter table public.profiles
  add column if not exists locale text not null default 'ru'
  constraint profiles_locale_check check (locale in ('ru', 'kk', 'en'));

alter table public.institution_settings
  add column if not exists locale text not null default 'ru'
  constraint institution_settings_locale_check check (locale in ('ru', 'kk', 'en'));

grant update (locale) on public.institution_settings to authenticated;

-- Прежний скрытый выбор языка мобилки
update public.profiles set locale = 'kk'
where settings ->> 'language' = 'kk' and locale = 'ru';

create function public.set_my_locale(p_locale text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  if p_locale is null or p_locale not in ('ru', 'kk', 'en') then
    raise exception 'Неизвестный язык' using errcode = '22023';
  end if;
  update public.profiles set locale = p_locale where id = auth.uid();
end;
$$;

revoke execute on function public.set_my_locale(text) from public, anon;
grant execute on function public.set_my_locale(text) to authenticated;
