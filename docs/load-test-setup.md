# Нагрузочный тест: подготовка staging

Пошагово, для первого раза. Итог: отдельный проект Supabase (staging) с той же схемой, что продакшен, синтетические данные, Preview-деплой Vercel на ветке `load-test` и готовые сессии тестовых пользователей. Сами прогоны (этап 2) начинаются только после этой подготовки.

## Главное правило

**Продакшен не трогаем никогда** — ни проект Supabase продакшена, ни `blk-web-iota.vercel.app`. Это обеспечивают три проверки:

1. Цель скриптов берётся **только** из файла `.env.staging.local` — переменные `STAGING_*`. Обычные `NEXT_PUBLIC_*` скрипты не читают, поэтому подхватить ключи продакшена из `.env.local` по ошибке нельзя.
2. При каждом старте любой скрипт (и Node, и k6) сверяет адрес цели с продакшеном и при совпадении сразу завершается с `STOP: …`. Адреса продакшена — `blk-web-iota.vercel.app`, `PROD_SUPABASE_URL` / `PROD_SITE_URL` (если указаны) и адреса из `.env.local`. Файл `.env.local` скрипт читает только для этого сравнения и значения не печатает. Если адрес Supabase продакшена неизвестен, сравнивать не с чем — скрипт тоже откажется работать.
3. Скрипты, которые пишут в базу, дополнительно проверяют, что у «Учреждения №1» нет студентов: в чистом staging их нет, в продакшене есть.

Ключи staging — только в `.env.staging.local` и в переменных Preview на Vercel. **Не вставляйте их в чат, письма и коммиты.** Файлы `.env*` и папка `scripts/load/.state/` (токены, пароль тестовых аккаунтов, результаты) уже в `.gitignore`.

---

## Шаг 1. Инструменты

- **Node.js** — уже есть (проект на нём работает).
- **k6** — генератор нагрузки. Windows, PowerShell:
  ```powershell
  winget install k6 --source winget
  ```
  Закройте и откройте терминал, проверьте: `k6 version`. Другие способы — <https://grafana.com/docs/k6/latest/set-up/install-k6/>.
- **Supabase CLI** ставить не нужно — запускается через `npx supabase@latest …`.

## Шаг 2. Проект Supabase для staging

1. Узнайте регион продакшена: Supabase → проект продакшена → **Project Settings → General** (строка Region).
2. **New project**: имя `blk-staging`, **тот же регион**, тариф **Free** (меряем текущий потолок — тариф не меняем). Пароль базы сохраните в менеджере паролей — он понадобится на шаге 4.
3. Дождитесь, пока проект поднимется (1–2 минуты).

## Шаг 3. Файл `.env.staging.local`

В корне проекта (рядом с `package.json`) создайте файл `.env.staging.local`:

```bash
# Staging Supabase: Project Settings → API Keys (проекта blk-staging!)
STAGING_SUPABASE_URL=https://<ref-staging>.supabase.co
STAGING_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
STAGING_SUPABASE_SECRET_KEY=sb_secret_...

# Адрес Supabase продакшена — для сверки. Можно не указывать, если в .env.local
# NEXT_PUBLIC_SUPABASE_URL — продакшен (скрипт возьмёт его оттуда сам).
PROD_SUPABASE_URL=
# Свой домен продакшена, если есть (blk-web-iota.vercel.app проверяется всегда)
PROD_SITE_URL=

# Шаг 7 (часть B): адрес Preview ветки load-test и секрет обхода защиты
STAGING_SITE_URL=
STAGING_VERCEL_BYPASS=
```

`<ref-staging>` — это часть адреса проекта staging, её видно в **Project Settings → General → Project ID**. Убедитесь, что ключи взяты из проекта **blk-staging**, а не из продакшена: имя проекта показано вверху Dashboard.

## Шаг 4. Схема: все миграции

Через CLI (рекомендуется):

```bash
npx supabase@latest login
npx supabase@latest link --project-ref <ref-staging>
npx supabase@latest projects list      # у blk-staging должна стоять отметка ● (linked)
npx supabase@latest db push            # спросит пароль базы staging (шаг 2)
```

Перед `db push` ещё раз сверьте, что связан именно `blk-staging`, а не продакшен. После прогона отвяжите CLI: `npx supabase@latest unlink`.

Расширения включать вручную не нужно: миграции сами включают `pg_cron` и `pg_net`, если они доступны; `pg_stat_statements` в Supabase включено по умолчанию.

Без CLI можно выполнить по очереди все файлы `supabase/migrations/*.sql` (по имени, от старых к новым) в **SQL Editor** проекта staging, но это долго.

Проверка:

```bash
npm run load:target
```

Ожидаемо: `Цель: staging — Supabase <ref-staging>.supabase.co (сверено с продакшеном)`, `миграции применены, учреждение №1 пустое`, `Учреждение нагрузки: не засеяно`.

## Шаг 5. Настройки Auth в staging (только staging!)

Сессии тестовых пользователей создаются заранее входом по паролю. Лимит Supabase Auth на `/token` — 150 запросов за 5 минут с одного IP ([документация](https://supabase.com/docs/guides/auth/rate-limits)), а access-токен по умолчанию живёт 1 час ([документация](https://supabase.com/docs/guides/auth/sessions)). Для 2000 пользователей:

1. **Authentication → Rate Limits** — на время подготовки поднимите лимит token refresh / sign-in (например, до 2000 за 5 минут), потом верните.
2. **Auth settings → Sessions** — Access token expiry: `86400` (сутки), чтобы токены не истекали посреди прогона. Это ослабляет безопасность — **только в staging**, в продакшене не менять.

Без этих настроек всё тоже работает, только медленнее: `sessions.ts` сам ждёт при 429, а перед долгим прогоном нужен `npm run load:sessions -- --refresh`.

## Шаг 6. Синтетические данные и сессии

```bash
npm run load:seed -- --scale 600        # 600 студентов, 25 групп, 40 преподавателей
```

Будет создано: отдельное учреждение «Нагрузочный тест (staging)», расписание на неделю (Пн–Пт, 1–3 пары, без конфликтов), посещаемость с баллами за 4 недели, РК1 по всем дисциплинам, задания, 40% сдач, активный тест у каждой группы и аккаунты `sNNNNN.load@example.com` / `tNNNN.load@example.com` — студентам целыми группами (по умолчанию до 2000), всем преподавателям. Адреса — только `@example.com`, письма не отправляются. Общий пароль аккаунтов — в `scripts/load/.state/accounts.json`.

Масштаб: `--scale 3000` или `--scale 15000`. Объёмы заранее — `--dry-run`. На Free база ограничена 500 МБ: 15 000 студентов дают ~900 тыс. отметок посещаемости и столько же строк журнала — используйте `--scale 15000 --weeks 1` (неделя посещаемости). Пересеять другим масштабом: выполнить `scripts/load/sql/reset-load.sql` в SQL Editor staging, затем снова `load:seed`.

Затем:

1. **SQL Editor staging** → выполнить `scripts/load/sql/load-stats.sql`. Это функция статистики для отчёта: размер базы, соединения, топ-10 запросов по `pg_stat_statements`. Не миграция и в продакшен не применяется; сама проверяет, что это база нагрузки.
2. Сессии:
   ```bash
   npm run load:sessions          # вход всеми аккаунтами → scripts/load/.state/sessions.json
   npm run load:target            # «load_test_stats(): есть», «Учреждение нагрузки: 600 студентов»
   ```

## Шаг 7. Preview-деплой Vercel (часть B)

1. Отправьте ветку `load-test` в репозиторий (`git push -u origin load-test`). Vercel сам соберёт Preview.
2. Vercel → Project → **Settings → Environment Variables**. Для каждой переменной выберите окружение **Preview** и в поле ветки — `load-test` (только эта ветка):

   | Переменная | Значение |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | URL **staging** |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | publishable **staging** |
   | `SUPABASE_SECRET_KEY` | secret **staging** |
   | `NEXT_PUBLIC_SITE_URL` | адрес Preview ветки (после первой сборки: `https://<проект>-git-load-test-<команда>.vercel.app`) |
   | `GEMINI_API_KEY` | пусто. Если нужны 2–3 замера Blink — отдельный ключ eval, **не** ключ продакшена |
   | `VAPID_*`, `PUSH_DISPATCH_SECRET`, `CRON_SECRET` | пусто (push на staging не рассылается) |

   Если переменная задана для всех окружений сразу, создайте для Preview / `load-test` отдельное значение — иначе Preview подключится к базе продакшена.
3. **Deployments** → последний деплой `load-test` → **Redeploy**: переменные `NEXT_PUBLIC_*` подставляются при сборке.
4. **Settings → Deployment Protection → Protection Bypass for Automation** → создать секрет ([документация](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)). В `.env.staging.local`: `STAGING_VERCEL_BYPASS=<секрет>`, `STAGING_SITE_URL=<адрес Preview>`.
5. Проверка: откройте адрес Preview, войдите как `s00001.load@example.com` с паролем из `scripts/load/.state/accounts.json` — должен открыться кабинет «Колледж нагрузочного теста». Затем `npm run load:target`: в строке «Цель» появится сайт Preview.

## Шаг 8. Как убедиться, что скрипты смотрят на staging

- `npm run load:target` печатает хост цели (без ключей) и «сверено с продакшеном». Хост должен совпадать с `<ref-staging>` из шага 2.
- Если в `.env.staging.local` по ошибке окажется адрес продакшена, любой скрипт остановится сразу с `STOP: …совпадает с Supabase продакшена` — до первого запроса.
- Если в базе есть студенты «Учреждения №1», скрипты записи (`load:seed`, `load:run`) остановятся: `STOP: … похоже на продакшен`.
- k6-сценарии повторяют сверку сами при запуске — даже если запустить k6 в обход `run.ts`.
- **Не больше 150 одновременных пользователей на ступень** (`MAX_CONCURRENT` в `scripts/load/lib/guard.js`): на Free у Supabase — 200 одновременных подключений Realtime на проект (Concurrent Peak Connections), превышение грозит ограничением проекта. Каждый вошедший в кабинет держит одно подключение, S5 — по одному на VU. Ступень больше 150 `run.ts` отклоняет до старта, k6 — при запуске напрямую. Нагрузка — только на staging, никогда на продакшен.

## Что дальше (этап 2 — после вашего «готово»)

```bash
npm run load:run -- s1        # утро: открытие кабинета 25 → 50 → 100 → 150
npm run load:run -- s2        # QR-волна по группам (Пн–Сб, днём)
npm run load:run -- s3        # тест группами
npm run load:run -- s4 --push-subs   # выставка оценок + очередь push
npm run load:run -- s5        # Realtime: одновременные подключения, до 150
npm run load:run -- s6        # сдача PDF в Storage
npm run load:run -- b         # Preview Vercel, до 150
npm run load:run -- s0        # лимиты входа (малый)
```

Ступени и длительность меняются флагами `--steps 50,100` (каждая — не больше 150) и `--duration 3m`. Ступень останавливается при ошибках > 2% или p95 > 3 с. Итоги — `scripts/load/.state/results/`.

## Уборка после теста

1. `scripts/load/sql/reset-load.sql` в SQL Editor staging, если staging ещё нужен; иначе удалите проект `blk-staging` целиком (**Project Settings → General → Delete project**).
2. Верните лимиты Auth, если staging остаётся.
3. Vercel: удалите переменные Preview ветки `load-test` и секрет обхода защиты.
4. `npx supabase@latest unlink`.

## Файлы

| Файл | Что делает |
|---|---|
| `scripts/load/lib/guard.js` | сверка цели с продакшеном (общая для Node и k6) |
| `scripts/load/config.ts`, `lib/config.js` | цель из `.env.staging.local` + сверка |
| `scripts/load/target.ts` | `npm run load:target` — куда смотрят скрипты |
| `scripts/load/synthetic.ts`, `seed-core.ts`, `sinks.ts`, `seed-staging.ts` | синтетические данные и сид |
| `scripts/load/sessions.ts` | сессии тестовых пользователей заранее |
| `scripts/load/prepare.ts` | подготовка QR-волны и тестов перед ступенью |
| `scripts/load/run.ts` | ступени, остановка, статистика базы |
| `scripts/load/s0…s6-*.js`, `b-vercel.js` | сценарии k6 |
| `scripts/load/lib/snapshot.generated.js` | запросы кабинета, сгенерированные из `lib/data/supabase.ts` (`npm run load:snapshot`) |
| `scripts/load/sql/load-stats.sql`, `reset-load.sql` | только staging: статистика и сброс |
| `npm run load:check` | сид и SQL на локальной копии схемы (PGlite), без сети |
