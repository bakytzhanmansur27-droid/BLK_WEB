# Письма Supabase Auth — Blvck.App

Шаблоны собирает `node supabase/email-templates/build.mjs` (правки — там, затем пересобрать).
Вставлять: Supabase → Authentication → Email Templates → шаблон → Subject + «Message body» (Source).
`preview.html` — все письма на одной странице, только для просмотра в браузере.

| Письмо (Supabase) | Subject | Файл | Ссылка |
|---|---|---|---|
| Invite user | Приглашение в Blvck.App | `invite.html` | `/auth/confirm?…&type=invite` |
| Reset Password | Сброс пароля в Blvck.App | `reset-password.html` | `…&type=recovery` |
| Confirm signup | Подтвердите email в Blvck.App | `confirm-signup.html` | `…&type=email` |
| Magic Link | Вход в Blvck.App | `magic-link.html` | `…&type=magiclink` |
| Change Email Address | Подтвердите новый email в Blvck.App | `change-email.html` | `…&type=email_change` |

- **Языки.** Каждый файл содержит русскую, казахскую и английскую версии: Supabase выбирает по `.Data.locale` (метаданные аккаунта), нет ключа — русский. Приглашение — на языке учреждения (`institution_settings.locale`, «Учреждение» → «Основное»), сброс пароля и остальные — на языке, который выбрал пользователь (`saveLocale()` пишет его в метаданные). Subject с тем же выбором — `subjects.txt`; колонка Subject в таблице — русский текст. Если Dashboard не примет условие в Subject — оставьте русский из таблицы, письмо от этого не сломается.
- Срок в тексте («1 час») = Authentication → Email → Email OTP Expiration (по умолчанию 3600 с); изменили срок — поменять `EXPIRES` в `build.mjs`.
- Confirm signup: регистрация выключена, письмо не уходит. `/auth/confirm` тип `email` пока не принимает (`EMAIL_LINK_TYPES`) — если регистрацию включат, добавить его туда.
- Reauthentication в приложении не используется — шаблона нет.
- Без HTML-комментариев: Supabase разбирает шаблон Go html/template, он их вырезает.
