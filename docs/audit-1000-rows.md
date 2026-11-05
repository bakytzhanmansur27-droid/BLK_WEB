# Аудит: лимит 1000 строк PostgREST

PostgREST отдаёт не больше `max_rows` строк на ответ (в Supabase — 1000). `.limit(10000)` этот потолок не поднимает: ошибки нет, список молча обрезается. Обходится только постраничным чтением (`.range()`) или расчётом на стороне базы.

Уже безопасно: снимок кабинетов (`selectAll` в `lib/data/supabase.ts`: админка, студенты, группы, посещаемость, оценки, уведомления), `cabinet_snapshot` (один jsonb), `dev_*` (jsonb), `import-context.ts`, поиск аккаунта `listUsers`.

## Высокий риск — исправлено

| Файл | Запрос | Что ломалось | Что сделано |
|---|---|---|---|
| `lib/data/payments-api.ts` → `listPlans()` | `tuition_plans` `.limit(10000)`, **без order** | Больше 1000 планов: случайная часть пропадает, у студента «План не задан», в импорте существующий план считается новым | «Планы» — `GET /api/admin/payments/plans` (RPC `tuition_plan_rows`); импорт и «Применить к группе» — `planKeys()` пакетами; `listPlans()` — пакетами |
| `lib/data/payments-api.ts` → `listPayments()` | `payments` `.limit(10000)`, новые сверху | Больше 1000 чеков: **самые старые чеки на проверке не видны**, «Оплачено» занижено, остаток и должники завышены | «На проверке» — `GET /api/admin/payments/receipts`; `listPayments()` — пакетами |
| `components/payments/payments-view.tsx` | Суммы шапки и счётчик чеков из тех же обрезанных списков | Неверные итоги «к оплате / оплачено» | RPC `tuition_year_totals`, счётчик — `pendingCount()` |
| `components/payments/debtors-panel.tsx` | Должники и «Скачать Excel» из обрезанных списков | Неполная выгрузка, неверные остатки | Все планы и чеки — пакетами по 1000 (`readAllPages`), при первом открытии вкладки |
| `lib/certificates/client.ts` → `list()` у админа | `certificates` `.limit(5000)` | Больше 1000 справок: старые не находятся поиском, счётчики и Excel неполные | `GET /api/admin/certificates`, счётчики — `journalStats()`, Excel — `exportRows()` пакетами |

## Средний риск — не трогаем, оставлено на будущее

| Файл | Запрос | Почему средний |
|---|---|---|
| `lib/data/supabase.ts` → `deleteModule()` | `submissions` по заданиям модуля, без `range` | Больше 1000 сдач на один модуль маловероятно; последствие — файлы сдач останутся в Storage (строки удалятся каскадом) |
| `lib/data/supabase.ts` → `getAnnouncementStats()` | RPC `announcement_stats()`, `returns table` | Больше 1000 объявлений у учреждения — часть без «Прочитали M из N»; функция обрезается тем же `max_rows` |
| `lib/data/supabase.ts`, `TABLES.lessons` | `selectAll` с порядком `day, slot, group_id` | Порядок не уникален: две пары группы в одном слоте (подтверждённый конфликт) на границе страницы могут поменяться местами; при больше 1000 пар |

## Низкий риск — не трогаем

| Файл | Запрос | Почему низкий |
|---|---|---|
| `lib/data/payments-api.ts` → `myTuition()` | Свои планы; чеки `.limit(500)` | Один студент; чеков не больше 10 в сутки |
| `lib/certificates/client.ts` → `list()` у студента | Свои справки (RLS) | Не больше 10 в день |
| `lib/data/payments-api.ts` → `journal()` | `audit_log` `.limit(200)` | Намеренно: последние 200 действий, ниже потолка |
| `lib/data/payments-api.ts` → `people()` | `profiles` `.in(id)` | Ограничено числом проверяющих на экране |
| `lib/data/supabase.ts`, `TABLES.inbox`, `TABLES.activity` | `limit: INBOX_LIMIT`, `limit: 30` | Намеренно: лента, ниже потолка |
| `components/settings/login-journal.tsx` | `login_events` `.limit(LIMIT)` | Намеренно: последние входы |
| `lib/data/supabase.ts` → `getMySupportTickets()` | `.limit(50)` | Намеренно |
| `lib/data/supabase.ts` → `deleteStudents()`, `deleteGroup()` | `student_private`, `curriculum` и др. по списку id | Сохранение для «Отменить»; размер ограничен выделением и одной группой |
| `lib/push/server.ts` | `push_subscriptions` `.in(profile_id)` | Пачка очереди, не больше 10 устройств на аккаунт |
| `app/api/ai/blink/route.ts` | `tests` `.limit(50)` | Активные тесты одного студента |
| RPC `test_review`, `claim_push_batch` | `returns table` | Вопросы одного теста, размер пачки задан параметром |
