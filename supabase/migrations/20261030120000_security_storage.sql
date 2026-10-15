-- =============================================================================
-- Безопасность Storage: размер и типы файлов в каждом бакете.
--
-- Клиент ставит тип по расширению (FILE_TYPES / FILE_MAX_MB в
-- lib/data/files.ts, LOGO_TYPES / LOGO_MAX_BYTES в lib/data/institution.ts,
-- аватар — JPEG 300×300 из profile-edit.tsx), бакет принимает только его.
-- SVG и HTML не принимаются нигде: браузер исполняет в них скрипты.
-- Логотипы-SVG, загруженные раньше, остаются в бакете — проверка и замена
-- вручную (docs/security-fixes.md).
-- Временные ссылки: скачивание — 5 мин, аватары — 1 ч (SIGNED_URL_TTL_SEC).
-- =============================================================================

update storage.buckets
set file_size_limit = 26214400, -- 25 МБ
    allowed_mime_types = array[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
      'text/plain'
    ]
where id = 'materials';

update storage.buckets
set file_size_limit = 20971520, -- 20 МБ
    allowed_mime_types = array[
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'text/x-python',
      'text/x-c++src',
      'text/x-java',
      'application/x-ipynb+json',
      'application/sql',
      'text/plain'
    ]
where id = 'submissions';

update storage.buckets
set file_size_limit = 1048576, -- 1 МБ
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp']
where id in ('avatars', 'branding');
