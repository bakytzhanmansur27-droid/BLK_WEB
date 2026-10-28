-- =============================================================================
-- Фото профиля преподавателя (как у студента — 20261008120000_student_profile).
--
-- * teachers.avatar_path — фото в бакете avatars ({auth.uid}/{uuid}.jpg).
-- * Storage ничего нового не требует: политики бакета avatars уже разрешают
--   вошедшему писать, менять и удалять только в папке со своим auth.uid(),
--   а лимит (1 МБ) и типы (JPEG / PNG / WebP) заданы самим бакетом
--   (20261030120000_security_storage) — одинаково для студента и преподавателя.
-- * Менять поле можно только RPC set_my_teacher_avatar: только своя запись и
--   только путь в своей папке. Прочие поля преподавателя не затрагиваются.
-- Клиент читает свой путь отдельным запросом (не из снимка кабинета), поэтому
-- код, выкаченный раньше этой миграции, ничего не ломает — фото просто не
-- загрузится.
-- =============================================================================

alter table public.teachers add column avatar_path text;

-- Свой аватар: путь в своей папке или null (удалить). Возвращает прежний путь,
-- чтобы клиент удалил старый файл.
create function public.set_my_teacher_avatar(p_path text)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  v_id text;
  v_old text;
begin
  if p_path is not null
     and p_path !~ ('^' || auth.uid()::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$') then
    raise exception 'Недопустимый путь к фото';
  end if;
  select id, avatar_path into v_id, v_old
    from public.teachers
   where profile_id = auth.uid()
     and institution_id = public.current_institution()
     and archived_at is null;
  if v_id is null then
    raise exception 'Фото профиля может поставить только преподаватель';
  end if;
  update public.teachers
     set avatar_path = p_path
   where institution_id = public.current_institution() and id = v_id;
  return v_old;
end;
$$;

revoke execute on function public.set_my_teacher_avatar(text) from public, anon;
grant execute on function public.set_my_teacher_avatar(text) to authenticated;
