-- =============================================================================
-- Вложения Blink: фото и файлы в сообщениях чата (lib/blink/attachments.ts).
--
--   * Приватный бакет blink-attachments, путь
--     {institution_id}/{uid}/<uuid>.jpg|png|webp|pdf|txt|docx, до 10 МБ,
--     только JPEG / PNG / WEBP / PDF / TXT / DOCX. Публичных ссылок нет:
--     показ — временной ссылкой (createSignedUrl), её выдаёт только политика
--     select ниже.
--   * Читает, загружает и удаляет только владелец — студент или
--     преподаватель, в свою папку своего учреждения. Чужая папка, другое
--     учреждение, админ, разработчик, anon — нет. Изменять (upsert) нельзя.
--   * Лимиты загрузки — blink_attachment_upload_ok(): не больше
--     blink_attachment_hourly_max() = 30 файлов в час и
--     blink_attachment_total_max_mb() = 100 МБ в папке пользователя.
--   * Тип файла по содержимому проверяет сервер (/api/ai/blink) перед
--     отправкой в Gemini; бакет дополнительно ограничивает Content-Type.
--   * Файлы старше 7 дней (как история чата) удаляет /api/ai/blink владельца
--     (after(), под его сессией); «Очистить чат» удаляет их сразу.
--   * В storage_used() учреждения не входят: это не материалы учреждения.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('blink-attachments', 'blink-attachments', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'text/plain',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.blink_attachment_hourly_max()
returns int language sql immutable as $$ select 30 $$;

create or replace function public.blink_attachment_total_max_mb()
returns int language sql immutable as $$ select 100 $$;

-- Можно ли вошедшему загрузить ещё одно вложение: студент или
-- преподаватель своего учреждения, в пределах лимитов
create or replace function public.blink_attachment_upload_ok()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select auth.uid() is not null
     and exists (select 1 from public.profiles p
                  where p.id = auth.uid()
                    and p.role in ('student', 'teacher')
                    and p.institution_id is not null
                    and p.institution_id = public.current_institution())
     and (select count(*) from storage.objects o
           where o.bucket_id = 'blink-attachments'
             and o.name like public.current_institution()::text || '/' || auth.uid()::text || '/%'
             and o.created_at > now() - interval '1 hour') < public.blink_attachment_hourly_max()
     and (select coalesce(sum(case when o.metadata ->> 'size' ~ '^\d+$'
                                   then (o.metadata ->> 'size')::bigint else 0 end), 0)
            from storage.objects o
           where o.bucket_id = 'blink-attachments'
             and o.name like public.current_institution()::text || '/' || auth.uid()::text || '/%')
         < public.blink_attachment_total_max_mb()::bigint * 1048576
$$;
revoke execute on function public.blink_attachment_upload_ok() from public, anon;
grant execute on function public.blink_attachment_upload_ok() to authenticated;

-- Своя папка: {institution_id}/{uid}/<файл>
create policy "blink-attachments: owner upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'blink-attachments'
    and (storage.foldername(name))[1] = (select public.current_institution())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
    and public.blink_attachment_upload_ok()
  );

create policy "blink-attachments: owner read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'blink-attachments'
    and (storage.foldername(name))[1] = (select public.current_institution())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

create policy "blink-attachments: owner delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'blink-attachments'
    and (storage.foldername(name))[1] = (select public.current_institution())::text
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );

-- Учреждение файла: первая папка — {institution_id} (как у справок и чеков)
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
  elsif p_bucket = 'avatars' then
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
                           'certificate-assets', 'payment-receipts', 'blink-attachments')
         or public.file_institution(bucket_id, name) = (select public.current_institution()))
  with check (bucket_id not in ('materials', 'submissions', 'avatars', 'branding', 'certificates',
                                'certificate-assets', 'payment-receipts', 'blink-attachments')
              or public.file_institution(bucket_id, name) = (select public.current_institution()));
