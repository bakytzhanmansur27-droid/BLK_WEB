-- =============================================================================
-- Импорт из Excel и приглашения.
--
-- * students.iin — ИИН (12 цифр), необязательный, уникальный.
-- * audit_log: действия INVITE (приглашение отправлено/повторно) и IMPORT
--   (итог импорта). Их пишет сервер (Route Handlers) от имени админа.
-- Аккаунты создаёт сервер секретным ключом (auth.admin.inviteUserByEmail),
-- привязку профиля и роль — тоже он; триггер link_person() при
-- подтверждении email ничего не меняет, если запись уже привязана.
-- =============================================================================

alter table public.students
  add column iin text unique check (iin ~ '^\d{12}$');

alter table public.audit_log drop constraint audit_log_action_check;
alter table public.audit_log
  add constraint audit_log_action_check
  check (action in ('INSERT', 'UPDATE', 'DELETE', 'EXPORT', 'INVITE', 'IMPORT'));
