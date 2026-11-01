-- Индексы для входа (POST /api/auth/login). Только индексы: данные, права и
-- RLS не меняются.
--
-- profiles (email): вход ищет роль и учреждение по email секретным ключом,
-- параллельно с проверкой пароля (раньше — запрос под сессией пользователя,
-- по id). Без индекса — перебор всех профилей платформы на каждый вход.
create index if not exists profiles_email_idx
  on public.profiles (email);

-- auth_login_attempts (created_at): каждая отметка попытки в
-- login_throttle_record удаляет записи старше суток — без индекса по одному
-- created_at это перебор всей таблицы (индекс есть только по (key, created_at)).
create index if not exists auth_login_attempts_created
  on public.auth_login_attempts (created_at);
