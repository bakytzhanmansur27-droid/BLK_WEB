-- =============================================================================
-- Профиль студента в мобильном приложении: аватар, ник, настройки.
--
-- * students.avatar_path — фото в бакете avatars ({auth.uid}/{uuid}.jpg).
--   Лежит на записи студента, потому что её уже видят преподаватели его
--   групп и админ (RLS students) — аватар показывается в их списках.
-- * profiles.nickname — отображаемое имя только для приветствия и шапки;
--   ФИО (students.full_name) не меняется. 2–20 символов, без ссылок
--   (то же правило — nicknameError() в lib/data/profile.ts).
-- * profiles.settings — настройки приложения (тема, уведомления, язык),
--   одинаковые на всех устройствах.
-- Менять — только через RPC ниже (проверки и только свои данные).
-- =============================================================================

alter table public.students add column avatar_path text;

alter table public.profiles
  add column nickname text
    check (
      nickname is null or (
        nickname = btrim(nickname)
        and char_length(nickname) between 2 and 20
        and nickname !~* '(://|www\.|[[:alnum:]-]+\.[a-z]{2,})'
      )
    ),
  add column settings jsonb not null default '{}'
    check (jsonb_typeof(settings) = 'object' and pg_column_size(settings) < 4096);

-- -----------------------------------------------------------------------------
-- Storage: avatars — загружать/менять/удалять только в своей папке, читать —
-- всем вошедшим (преподаватели видят фото студентов в журнале).
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 1048576, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatars: upload own" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "avatars: update own" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: delete own" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "avatars: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'avatars');

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------

-- Свой аватар: путь в своей папке или null (удалить). Возвращает прежний путь,
-- чтобы клиент удалил старый файл.
create function public.set_my_avatar(p_path text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_old text;
begin
  if p_path is not null and p_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    raise exception 'Недопустимый путь к фото';
  end if;
  select avatar_path into v_old from public.students where profile_id = auth.uid();
  if not found then
    raise exception 'Фото профиля может поставить только студент';
  end if;
  update public.students set avatar_path = p_path where profile_id = auth.uid();
  return v_old;
end;
$$;

-- Свой ник и настройки. null в параметре — не менять; пустой ник — убрать.
create function public.update_my_profile(
  p_nickname text default null,
  p_settings jsonb default null
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.profiles;
begin
  update public.profiles
     set nickname = case
           when p_nickname is null then nickname
           else nullif(btrim(p_nickname), '')
         end,
         settings = coalesce(p_settings, settings)
   where id = auth.uid()
   returning * into v_row;
  if not found then
    raise exception 'Профиль не найден — войдите снова';
  end if;
  return jsonb_build_object('nickname', v_row.nickname, 'settings', v_row.settings);
exception
  when check_violation then
    raise exception 'Ник — от 2 до 20 символов, без ссылок';
end;
$$;

revoke execute on function public.set_my_avatar(text) from public, anon;
revoke execute on function public.update_my_profile(text, jsonb) from public, anon;
grant execute on function public.set_my_avatar(text) to authenticated;
grant execute on function public.update_my_profile(text, jsonb) to authenticated;
