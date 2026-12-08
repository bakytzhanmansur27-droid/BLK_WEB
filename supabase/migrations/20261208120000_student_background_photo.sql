-- =============================================================================
-- Своё фото вместо готовых фонов (Настройки студента → «Фоны»,
-- lib/backgrounds.ts, lib/background-photo.ts).
--
--   * Готовая коллекция (38 картинок) удалена: у всех, у кого стоял готовый
--     фон, — «Без фона» (background_id = null). Теперь background_id — null
--     («Без фона») или 'photo' («Своё фото»).
--   * Фото — приватный бакет student-backgrounds, путь {uid}/bg.webp
--     (или {uid}/bg.jpg, если браузер не умеет WebP), до 1 МБ, только
--     image/webp и image/jpeg. Клиент сжимает до 1920 px и ~400 КБ.
--     Читает, загружает, заменяет (upsert) и удаляет только владелец —
--     студент, в свою папку; чужая папка, преподаватель, админ, разработчик,
--     anon — нет. Учреждение файла — по профилю владельца (file_institution).
--   * ui_prefs.background_photo — путь фото, background_photo_version —
--     версия (мс загрузки): по ней клиент держит фото в кеше устройства и не
--     качает заново. Пишет только set_my_background_photo() — путь своей
--     папки, файл уже загружен. null — фото удалено (и «Без фона»).
--   * set_my_background(): id — только null или 'photo' (и тогда фото уже
--     должно быть загружено); размытие 0–30, затемнение 0–75 — как раньше.
--
-- ПОРЯДОК ВЫКАТА: миграция, потом код. Старый код после миграции: выбор
-- готового фона — отказ «Неизвестный фон», у всех «Без фона». Новый код до
-- миграции: «Функция появится после обновления базы данных».
-- Проверки: раздел ui_prefs, student_backgrounds и tenants в scripts/rls-test.sql.
-- =============================================================================

-- ─── Бакет ───────────────────────────────────────────────────────────────────

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('student-backgrounds', 'student-backgrounds', false, 1048576,
        array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Путь фона вошедшего: {uid}/bg.webp | {uid}/bg.jpg
create or replace function public.student_background_path_ok(p_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
     and p_name in (auth.uid()::text || '/bg.webp', auth.uid()::text || '/bg.jpg')
     and exists (select 1 from public.profiles p
                  where p.id = auth.uid()
                    and p.role = 'student'
                    and p.institution_id is not null
                    and p.institution_id = public.current_institution())
$$;
revoke execute on function public.student_background_path_ok(text) from public, anon;
grant execute on function public.student_background_path_ok(text) to authenticated;

create policy "student-backgrounds: owner read" on storage.objects
  for select to authenticated
  using (bucket_id = 'student-backgrounds' and public.student_background_path_ok(name));

create policy "student-backgrounds: owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'student-backgrounds' and public.student_background_path_ok(name));

-- Замена тем же путём (upsert)
create policy "student-backgrounds: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'student-backgrounds' and public.student_background_path_ok(name))
  with check (bucket_id = 'student-backgrounds' and public.student_background_path_ok(name));

create policy "student-backgrounds: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'student-backgrounds' and public.student_background_path_ok(name));

-- Учреждение файла фона — по профилю (первая папка — uid), как у аватаров
create or replace function public.file_institution_any(p_bucket text, p_name text)
returns uuid
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_folders text[] := string_to_array(p_name, '/');
  v_first text := case when array_length(v_folders, 1) > 1 then v_folders[1] end;
  v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_legacy uuid := (select id from public.institutions where legacy_paths
                     order by created_at limit 1);
begin
  if p_bucket = 'submissions' then
    -- {assignment_id}/{student_id}/<файл>
    if v_first ~ v_uuid then
      return (select institution_id from public.assignments where id = v_first::uuid);
    end if;
    return null;
  elsif p_bucket in ('avatars', 'student-backgrounds') then
    -- {profile_id}/<файл>
    if v_first ~ v_uuid then
      return (select institution_id from public.profiles where id = v_first::uuid);
    end if;
    return null;
  elsif p_bucket in ('materials', 'branding') then
    -- {institution_id}/… ; до мультиарендности — без папки учреждения
    if v_first ~ v_uuid and exists (select 1 from public.institutions where id = v_first::uuid) then
      return v_first::uuid;
    end if;
    return v_legacy;
  elsif p_bucket in ('certificates', 'certificate-assets', 'payment-receipts', 'blink-attachments') then
    -- {institution_id}/<файл>
    if v_first ~ v_uuid and exists (select 1 from public.institutions where id = v_first::uuid) then
      return v_first::uuid;
    end if;
    return null;
  end if;
  return null;
end;
$$;
revoke execute on function public.file_institution_any(text, text) from public, anon, authenticated;

drop policy "institution: own files" on storage.objects;
create policy "institution: own files" on storage.objects
  as restrictive for all to authenticated
  using (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates',
                           'certificate-assets', 'payment-receipts', 'blink-attachments',
                           'student-backgrounds')
         or public.file_institution(bucket_id, name) = (select public.current_institution()))
  with check (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates',
                                'certificate-assets', 'payment-receipts', 'blink-attachments',
                                'student-backgrounds')
              or public.file_institution(bucket_id, name) = (select public.current_institution()));

-- ─── ui_prefs ────────────────────────────────────────────────────────────────

-- Готовых фонов больше нет — «Без фона»
update public.ui_prefs set background_id = null where background_id is not null;

alter table public.ui_prefs drop constraint ui_prefs_background_format;
alter table public.ui_prefs
  add column background_photo text,
  add column background_photo_version bigint,
  add constraint ui_prefs_background_format
    check (background_id is null or background_id = 'photo'),
  add constraint ui_prefs_photo_path
    check (background_photo is null
           or background_photo = profile_id::text || '/bg.webp'
           or background_photo = profile_id::text || '/bg.jpg'),
  add constraint ui_prefs_photo_version
    check ((background_photo is null) = (background_photo_version is null)
           and (background_photo_version is null or background_photo_version > 0)),
  add constraint ui_prefs_photo_selected
    check (background_id is null or background_photo is not null);

-- Свой фон: null — «Без фона», 'photo' — загруженное фото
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
  v_photo text;
  v_version bigint;
begin
  if auth.uid() is null then
    raise exception 'Нужно войти' using errcode = '42501';
  end if;
  select institution_id into v_inst from public.profiles where id = auth.uid();
  if v_inst is null then
    raise exception 'Фон — только для аккаунта учреждения' using errcode = '42501';
  end if;
  if p_background is not null and p_background <> 'photo' then
    raise exception 'Неизвестный фон' using errcode = '22023';
  end if;
  if p_blur is null or p_blur not between 0 and 30 then
    raise exception 'Размытие — от 0 до 30' using errcode = '22023';
  end if;
  if p_dim is null or p_dim not between 0 and 75 then
    raise exception 'Затемнение — от 0 до 75' using errcode = '22023';
  end if;
  select background_photo, background_photo_version into v_photo, v_version
    from public.ui_prefs where profile_id = auth.uid();
  if p_background = 'photo' and v_photo is null then
    raise exception 'Сначала загрузите фото' using errcode = '22023';
  end if;
  -- Фото — то же, что в строке (check: 'photo' только с фото)
  insert into public.ui_prefs (profile_id, institution_id, background_id, background_blur,
                               background_dim, background_photo, background_photo_version)
  values (auth.uid(), v_inst, p_background, p_blur, p_dim, v_photo, v_version)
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

-- Фото фона: путь своей папки, файл уже в бакете; версия — мс загрузки.
-- Новое фото сразу выбирается («Своё фото»). null — фото удалено: «Без фона».
create or replace function public.set_my_background_photo(
  p_path text,
  p_version bigint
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
  select institution_id into v_inst from public.profiles
   where id = auth.uid() and role = 'student';
  if v_inst is null then
    raise exception 'Своё фото — только в кабинете студента' using errcode = '42501';
  end if;

  if p_path is null then
    update public.ui_prefs
       set background_id = null, background_photo = null,
           background_photo_version = null, updated_at = now()
     where profile_id = auth.uid();
    return;
  end if;

  if p_path not in (auth.uid()::text || '/bg.webp', auth.uid()::text || '/bg.jpg') then
    raise exception 'Фото — только в своей папке' using errcode = '42501';
  end if;
  if p_version is null or p_version <= 0 then
    raise exception 'Неверная версия фото' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects
                  where bucket_id = 'student-backgrounds' and name = p_path) then
    raise exception 'Фото не загружено' using errcode = '22023';
  end if;

  insert into public.ui_prefs (profile_id, institution_id, background_id, background_photo, background_photo_version)
  values (auth.uid(), v_inst, 'photo', p_path, p_version)
  on conflict (profile_id) do update
    set institution_id = excluded.institution_id,
        background_id = 'photo',
        background_photo = excluded.background_photo,
        background_photo_version = excluded.background_photo_version,
        updated_at = now();
end;
$$;

revoke execute on function public.set_my_background_photo(text, bigint) from public, anon;
grant execute on function public.set_my_background_photo(text, bigint) to authenticated;
