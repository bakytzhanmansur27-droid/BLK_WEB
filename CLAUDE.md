@AGENTS.md

# BLK_WEB (Blvck.App)

Платформа управления учебным процессом: админка, кабинет преподавателя, кабинет студента (веб + мобильный). Next.js 16 (App Router), React 19, Tailwind v4, TypeScript. Бэкенд — Supabase (Postgres + Auth + RLS): админка и оба кабинета работают с базой, файлы — в Supabase Storage, изменения других пользователей приходят через Realtime. Без ключей в `.env.local` всё приложение работает на локальных демо-данных (localStorage).

Next.js 16 отличается от привычного: перед кодом сверяйся с `node_modules/next/dist/docs/` (см. AGENTS.md выше).

## Структура

| Маршрут | Файлы | Что это |
|---|---|---|
| `/`, `/students`, `/teachers`, `/groups`, `/rooms`, `/curriculum`, `/schedule`, `/notifications`, `/settings` | `app/(dashboard)/*` + `components/{students,teachers,groups,rooms,curriculum,schedule,notifications,settings}`, `components/dashboard-main.tsx` | Админка. Общий layout с сайдбаром — `app/(dashboard)/layout.tsx` + `components/sidebar.tsx` |
| `/login` | `app/login`, `components/auth` | Только вход и «Забыли пароль?» (регистрации нет — аккаунты создаёт админ приглашением), выбор роли, приветственный splash → редирект по роли |
| `/auth/accept` | `app/auth/accept`, `components/auth/accept-invite.tsx` | Ссылка из письма-приглашения: задать пароль → свой кабинет |
| `/api/admin/import`, `/api/admin/invite` | `app/api/admin/*`, `lib/supabase/{admin,invite}.ts` | Route Handlers админки с секретным ключом |
| `/teacher` | `app/teacher`, `components/teacher` | Кабинет преподавателя: вкладки Обзор / Журнал / Ведомость / Тесты / Задания & Файлы (свои задания: создать, изменить, удалить; материалы; проверка сдач) / Отчеты, QR-отметка |
| `/student` | `app/student`, `components/student` | Кабинет студента (веб), 6 вкладок |
| `/m/student` | `app/m/student`, `components/student-mobile` | Мобильная версия кабинета студента. Навигация: Главная (следующая пара, тест, самый срочный дедлайн → Учёба, «Ближайшие пары» → «Всё расписание») · Оценки (`grades-screen.tsx`: GPA и статус, предметы → экран предмета `subject-screen.tsx`: кольцо итога, путь РК1 → РК2 → Экзамен → Итог, подсказка `gradeInsight()`, «Динамика», лента по неделям; → Калькулятор; бейдж — новые оценки) · QR-сканер · Учёба (`study-screen.tsx`: «Скоро сдавать», предметы с заданиями и материалами, сдача файлов; бейдж — несданные) · Профиль (билет, фото/ник, статистика → Оценки, Настройки, выход) |
| `/m/attend?t=…` | `app/m/attend`, `components/student-mobile/attend-view.tsx` | Отметка по ссылке из QR преподавателя (открывает и обычная камера телефона). Без входа proxy ведёт на `/login?next=…` и возвращает сюда |

- Группа `(dashboard)` не влияет на URL; сайдбар есть только у админки. `/login`, `/teacher`, `/student`, `/m/*` — без сайдбара.
- Корневой `app/layout.tsx`: шрифт Geist (latin + cyrillic), `lang="ru"`, `<Toaster />`. Иконки — из `public/icon-source.png` (1024×1024): `app/favicon.ico`, `app/icon.png` (192), `app/apple-icon.png` (180), `public/icons/icon-{192,512}.png` для `app/manifest.ts`. PWA: manifest (`start_url` `/m/student`, standalone) и `appleWebApp` (black-translucent, «BLK.») в корневом layout; под чёлку/полоску «домой» — `env(safe-area-inset-*)`.
- `page.tsx` — серверные компоненты: `metadata` + рендер одного клиентского `*-view`/`*-portal` компонента. Интерактив — в `components/**` с `"use client"`.

### Данные — единый источник `lib/data`
- `types.ts` (схема: students, teachers, groups, rooms, subjects, curriculum, lessons, grades, attendance, notifications, activity, materials, assignments, submissions, tests, testQuestions, testKeys, testResults, deanRequests), `seed.ts` + `seed-modules.ts` (демо-данные с постоянными uuid, `DATA_VERSION`), `files.ts` (пути объектов Storage), `calendar.ts` (`DAYS`, `SLOTS`, даты), `grading.ts` (единая шкала `GRADE_SCALE`, `letter`, `finalScore`, `computeGpa`), `selectors.ts` (производные: `lessonView`, `groupRoster`, `teacherWeeklyLoad`, `groupAttendance`, `studentResults`, `findNextLesson`…), `session.ts` (демо-пользователи `CURRENT_TEACHER_ID`, `CURRENT_STUDENT_ID`).
- Связи — по id: занятие хранит `subjectId`/`teacherId`/`roomId`/`group`; названия подставляет `lessonView()`. Не дублируй имена/списки в модулях.
- Чтение в компонентах — хуки из `@/lib/data/provider` (`useDatabase`, `useStudents`, …); запись — только через `useDataApi()` (`createStudent`, `updateStudent`, `deleteStudents`, `createLesson`, `saveAttendance`, `resetDemoData`…). Мутации возвращают Promise и бросают `DataError` — ловить и показывать тостом.
- Две реализации `DataApi` с одним интерфейсом, выбираются `<DataProvider source>`:
  - `store.ts` + `api.ts` — localStorage (`blk:data`), сервер/гидратация видят seed. При несовместимом изменении seed/схемы — поднять `DATA_VERSION`.
  - `supabase.ts` — Supabase под сессией пользователя (что видно — решает RLS). Снимок в памяти; после записи перечитываются затронутые таблицы. Ошибки PostgREST → `DataError` (`toDataError`). Удаление сохраняет каскадно удаляемые строки для «Отменить». Соответствие колонок и enum (рус. ↔ англ.) — **только** в `supabase-map.ts`, его же использует `scripts/seed.ts`.
- Один корневой `DataProvider` (`app/layout.tsx`): Supabase, если заданы ключи, иначе localStorage. Разделы закрыты `components/role-gate.tsx` (`<RoleGate role="admin|teacher|student">` в layout каждого раздела): скелетон / ошибка с «Повторить» / «Войдите» / «Нет доступа». Кабинет открыт, только если к учётной записи привязана запись преподавателя/студента.
- Чей кабинет — `useSessionIds()` (в Supabase — `teachers/students.profile_id`, иначе константы `session.ts`); в компонентах — `useTeacherId()` / `useStudentId()`. Привязка — триггер `link_person()` по совпадению подтверждённого email.
- Вход — `signInWithPassword` в `auth-card.tsx`, кабинет выбирается по фактической роли из `profiles` (`ROLE_HOME` в `lib/supabase/home.ts`). После входа — `api.reload()`. Вошедший на `/login` уходит в свой кабинет: редирект в `lib/supabase/proxy.ts` + проверка при монтировании `AuthCard` (страница из кеша роутера).
- Сессия держится неделями: refresh в proxy на каждом запросе; раз в сутки proxy переписывает куки `sb-*-auth-token` из ответа сервера (`renewSessionCookies`, отметка `blk_auth_renewed`) — Safari/ITP живёт куки, записанные из JS, не дольше 7 дней. Поля входа — `name`/`autocomplete` `username` / `current-password`.
- Куда после входа: `roleHome(role, phone)` — студента с телефона (`isPhoneUserAgent`, по User-Agent: телефоны да, планшеты и ПК нет) в `/m/student`, иначе `/student`; преподаватель и админ — как в `ROLE_HOME`. `?next=` (например `/m/attend?t=…`) всегда главнее. Студенту с телефона на `/student` — плашка «Открыть мобильную версию» (`mobile-banner.tsx`), без принудительного редиректа.
- Выход — только через `useSignOut()` (`components/ui/use-sign-out.ts`): `auth.signOut({ scope: "local" })` (global выкинул бы и другие устройства, например PWA на телефоне), очистка локальных ключей `blk:*` и sessionStorage (в демо `blk:data` остаётся), затем `window.location.replace("/login")` — полная перезагрузка без снимка данных в памяти. Страницы, которые браузер вернёт по «Назад» из bfcache, перезагружает `BackForwardGuard` (корневой layout). Не делать «Выйти» ссылкой на `/login` или `router.push`.
- Файлы: `api.uploadMaterial` / `api.submitSolution` (загрузка по подписанной ссылке через XHR ради прогресса), скачивание — `api.getFileUrl` (временная ссылка с исходным именем). Ключи Storage — `{id}.{ext}`, кириллица только в таблицах.
- Материалы: `materials.assignment_id` — файл ТЗ к заданию; группу и дисциплину подставляет триггер `materials_sync_assignment` (в localStorage — так же в `api.uploadMaterial`). Что видит студент — `studentMaterials()` (как RLS). Студенту: ТЗ в карточке задания (`attached-files.tsx`), вкладка «Материалы» (`materials-tab.tsx`), в мобильной — экран «Учёба» (ТЗ — внутри задания, остальные материалы — в блоке предмета).
- **Задания преподавателя** (миграция `20261010120000_assignment_management`): «Задания & Файлы» → «Мои задания» (`assignments-list.tsx`, сводка — `assignmentViews()`: «сдали N из M», «Активно»/«Дедлайн прошёл») и форма `assignment-modal.tsx`. Группа × дисциплина — только `teacherSubjectsByGroup()` (расписание + ведущий в учебном плане, как `teaches_subject()` и RLS «teacher: own»). Проверки — `checkAssignment()` (общая для обеих реализаций): новое — срок в будущем; при сданных работах группу/дисциплину не сменить, `maxScore` не ниже выставленных оценок (в базе — триггер `assignments_protect_submitted`). `assignments.max_score` (1–100, по умолчанию 100): оценка за сдачу 0…max (`checkReview()`, триггер `submissions_check_max_score`); в текущем среднем приводится к 100. Файлы: новые грузятся `uploadMaterial` с `assignmentId`; «из загруженных» — `attachMaterial` создаёт **новую запись на тот же файл** (исходный материал не трогается), `detachMaterial` — удаляет такую копию или открепляет единственную; файл в Storage удаляется, только когда на него не ссылается ни одна запись (`sharesFile()`). `deleteAssignment`: сначала файлы сдач (политика Storage «teacher deletes own assignments» — пока задание существует), затем строка; сдачи — каскадом, материалы остаются без задания. Изменения заданий пишутся в audit_log.
- Обзор админки: группы с активными студентами без пар в ближайшие `SCHEDULE_LOOKAHEAD_DAYS` учебных дня — `groupsWithoutUpcomingLessons()`, плашка на `dashboard-main.tsx`.
- Справочники админки: группа — куратор (`curatorId`) и староста (`headmanId`, только студент этой группы — триггер `validate_group_headman`; перевод студента снимает старосту); аудитория — корпус и тип (`ROOM_TYPES`); учебный план (`curriculum`) — группа × семестр × дисциплина, часы и кредиты (1 кредит = `HOURS_PER_CREDIT` ч), ведущий преподаватель (даёт ему доступ к группе по RLS: `teaches_group`/`teaches_subject`). Проверки — `checkGroup`/`checkRoom`/`checkCurriculum` в `api.ts`, общие для обеих реализаций. Удаляются только пустые группы и незанятые аудитории. Сводка группы — `groupView()`.
- Тесты: публикация — RPC `publish_test`, сдача — `submit_test` (балл считает сервер), разбор — `test_review` (ключи только после сдачи). Студент ключей не видит.
- Время из БД показывать через `formatClock`/`formatShortDate`/`daysAgo` (`calendar.ts`, пояс Asia/Almaty) — иначе сервер и браузер разойдутся при гидратации.
- Счётчики и итоги (GPA, посещаемость, нагрузка, число получателей) **считаются** селекторами, не хардкодятся. Проценты посещаемости — `attendancePercent` (округление вниз).
- **Оценки.** Четыре источника: баллы за занятие (`attendance.score`, журнал пар), проверенные задания (`submissions.grade`), тесты (`test_results.score`) — это *текущие* баллы; ведомость `grades` (РК1, РК2, экзамен, `semester` = `CURRENT_SEMESTER`) — *итоговые*. В ведомости `null` = «не выставлено» (`Grade` — `number | null`); итог — `gradeFinal()`, только когда есть все три (в БД — generated `final`, тоже null). GPA и бейдж — только по итогам (`finalResults()`, `studentGpa()`); итогов нет — «GPA появится после первой итоговой оценки» (`GPA_PENDING`).
  - `studentResults()` отдаёт все дисциплины из расписания группы: РК, итог, `items` (`studentScoreItems()`: что, балл, дата) и `current` — текущий средний (`averageScore()`). Студенту — `components/student/subject-progress.tsx` (веб «Оценки», мобильный профиль): итог с буквой, иначе «текущий средний».
  - Формулы итога (доли `GRADING_POLICY.weights`, подпись — `finalFormulaLabel()`) и текущего среднего (`currentAverage()`) — только в `grading.ts`; «что нужно для буквы» — `minScoreForLetter()` / `gradeInsight()` (калькулятор и экран предмета). Доли в БД (generated `final`) пока те же 30/30/40 — менять вместе.
  - Ведомость преподавателя — вкладка «Ведомость» (`gradebook-section.tsx`), `api.saveGrades` (upsert изменённых, проверка — `checkGrades`; RLS — существующие политики grades). Подсказка под клеткой — средний за период колонки (`GRADE_PERIOD_WEEKS` / `gradePeriod()`: РК1 — недели 1–7, РК2 — 8–15, экзамен — весь семестр) и «Подставить»: только заполняет поле.
- Пустые данные — не ноль: без итоговых оценок GPA = `null` → «—» и «появится после первой итоговой оценки» (строки `grades` без единой оценки отбрасываются в `mapDatabase`), без отметок посещаемость — «—». Бейдж успеваемости — только `academicStanding()` (`grading.ts`): «Отличник» — все итоги ≥ 90, «Хорошист» — все ≥ 75, «Есть задолженности» — итог < 50 после экзамена, иначе бейджа нет.
- Дедлайны студента — `splitDeadlines()` / `isOverdue()` (`components/student/data.ts`): «Ближайшие» — только несданные с будущим сроком, просроченные — отдельно с красной пометкой «Просрочено» (веб-кабинет). В мобилке — `pendingByUrgency()`/`timeLeft()` (`study-screen.tsx`): просроченные первыми, затем по сроку.
- «Новые оценки» (бейдж «Оценки» в мобилке): `gradeEvents()` — `grades.updated_at`, `submissions.reviewed_at` (проверенные), баллы за занятия (`attendance.marked_at`); тесты не считаются. Новые — позже `settings.gradesSeenAt` (ставится при открытии «Оценок», хранится в `profiles.settings`); без отметки — за последние `NEW_GRADES_DAYS` дней (`countNewGrades()`).
- Конфликты расписания (в одном дне и паре: преподаватель или аудитория у другой группы, вторая пара у группы, мест меньше, чем активных студентов) — `lessonConflictDetails()` / `scheduleConflicts()` в `selectors.ts`; в базе те же правила и тексты — `public.lesson_conflicts()` и триггер `lessons_check_conflicts`. Сохранить пару с конфликтом можно только явно: `createLesson/updateLesson(…, { confirmConflicts: true })` → `lessons.conflict_ack`. Иначе — `LessonConflictError` со списком. Подсказка свободных аудиторий — `freeRooms()`. День пары с отметками посещаемости менять нельзя.
- Архив вместо удаления (студенты, преподаватели): `archivedAt` / `archived_at`; `archiveStudents`/`unarchiveStudents`, `archiveTeachers`/`unarchiveTeachers`. Оценки, посещаемость и сдачи остаются; архивные не входят в `enrolledStudents`/`groupRoster`/`workingTeachers` и в списки выбора. Преподавателя с парами в архив нельзя (`checkTeacherArchive` + триггер `protect_teacher_archive`). Массовые действия — `updateStudents`/`updateTeachers` и `components/ui/bulk-bar.tsx` (`BulkBar`, `ArchiveToggle`, `downloadXlsx`). Все изменения пишет триггер `audit` (тексты ленты — `activityText`: архив, перевод, статус, кафедра), выгрузку в Excel — RPC `log_export` (`api.logExport`, действие `EXPORT`). `.xlsx` собирает `lib/xlsx.ts` без зависимостей.
- Импорт и приглашения: колонки шаблона = колонки экспорта (`IMPORT_COLUMNS`), проверка строк — `validateImport()` в `lib/data/import.ts` (одна и та же в браузере для предпросмотра и на сервере перед записью: обязательные поля, email, ИИН с контрольной цифрой, группа, дубли в файле и в базе). Чтение .xlsx/.csv и шаблоны — `lib/xlsx.ts` (без зависимостей), UI — `components/import`. В Supabase `api.importPeople`/`api.invitePeople` ходят в Route Handlers: записи пишутся под сессией админа (audit видит, кто), аккаунты — `auth.admin.inviteUserByEmail` секретным ключом, затем привязка `profile_id` и роль; в audit_log — `INVITE` и `IMPORT`. «Добавить студента/преподавателя» тоже приглашает; в карточке — «Отправить приглашение повторно».
- **Профиль студента (мобилка)** — `lib/data/profile.ts`, миграция `20261008120000_student_profile`.
  - Фото — `students.avatar_path` (бакет `avatars`, `{auth.uid}/{uuid}.jpg`; загружать/удалять — только в своей папке, читать — всем вошедшим). Ставит/убирает RPC `set_my_avatar` (возвращает старый путь — клиент удаляет файл). Обрезка в круг и сжатие до `AVATAR_SIZE` (300×300 JPEG) — в браузере (`profile-edit.tsx`). Показ — сам `components/ui/avatar.tsx`: если `seed` — id студента с фото, рисует фото (временные ссылки `api.getAvatarUrl` пачкой, с кешем), иначе инициалы. Поэтому фото везде, где `<Avatar seed={student.id}>`. В демо — data: URL в записи студента.
  - Ник — `profiles.nickname`, только «Привет, …» в мобильной шапке; ФИО (`students.full_name`) в журналах, ведомостях и билете не меняется. Правило 2–20 символов без ссылок — `nicknameError()` и check в БД.
  - Настройки — `profiles.settings` (jsonb, `readSettings()` дополняет значения по умолчанию): уведомления (пока только сохраняются), язык. Ник и настройки меняет RPC `update_my_profile`. В мобилке — `MyProfileProvider` (`my-profile.tsx`). Пароль — `api.changePassword` (сначала проверка текущего). Темы нет — приложение только в тёмной теме (фирменный стиль); старый ключ `theme` в `settings` игнорируется.
  - Калькулятор GPA (`gpa-calculator.tsx`, открывается из «Оценок») — только расчёт через `finalScore`/`letter`/`computeGpa`; «Цель» — минимальный экзамен перебором 0–100.
- **Секретный ключ** `SUPABASE_SECRET_KEY` — только в `lib/supabase/admin.ts` (`import "server-only"`), только в Route Handlers после `requireAdmin()` (сессия + роль admin + проверка Origin). Никогда не делать его `NEXT_PUBLIC_` и не импортировать admin.ts из клиентских модулей.
- Журнал преподавателя пишет в `attendance` за сегодня или последний прошедший учебный день — будущие пары отмечать нельзя.
- **Посещаемость.** Одна строка `attendance` на студента × пару × дату: `status` (present / late / absent / excused), `method` (qr / manual), `session_id`. `present` оставлен для совместимости и всегда = present или late (триггер `attendance_sync_status`); в коде статус — только через `attendanceStatus(r)` (у старых демо-записей его нет). Тексты, окна и метки — `lib/data/attendance.ts`, цвета — `components/ui/attendance-tone.ts`.
  - QR: преподаватель на сегодняшней паре жмёт «Отметить посещаемость» → `AttendanceQrScreen` (Modal `size="full"`): `api.openAttendanceSession` (повторно — та же открытая сессия), каждые `QR_ROTATE_SEC` = 5 с `api.getAttendanceToken`. В QR — `attendUrl(token)` = `{NEXT_PUBLIC_SITE_URL}/m/attend?t=…`; токен `<сессия>.<окно>.<подпись>`, окно = epoch/5, подпись — sha256 от секрета сессии (`attendance_sign()`; в демо — то же через WebCrypto). Принимаются текущее и предыдущее окно.
  - **Правила по времени** (миграция `20261011120000_attendance_time_rules`, пояс Asia/Almaty, проверяет база): открыть сессию — только с `QR_OPEN_BEFORE_MIN` = 10 мин до начала и до конца пары (`qrWindow()`; вне окна кнопка неактивна: рядом видимая подпись `qrButtonHint()`, в title — `QR_OPEN_ERRORS`). В конце пары сессия закрывается сама, как «Завершить» (`close_expired_attendance_sessions()`: pg_cron раз в минуту, если есть, + в начале каждой RPC отметки и при загрузке данных; `attendance_sessions.auto_closed`, автор — нет, в ленте «завершена автоматически»); экран QR закрывается по `session.endsAt`. После конца пары отметка невозможна даже по пропуску — `QR_ERRORS.ended`; ручная правка журнала остаётся. Текущее время в этих функциях — `attendance_now()` (в `db:verify-seed` подменяется). Формулы конца пары — `slot_end()` / `lessonEndsAt()` = `SLOTS`.
  - **Запасной код** (миграция `20261012120000_attendance_code`): под QR — 6 цифр того же окна (`attendance_token` отдаёт `code`; `attendance_code()` = `attendanceCode()`), в сканере студента — «Ввести код вручную» → RPC `mark_attendance_code` (ищет открытую сессию пары группы студента; общие проверки — `attendance_mark_student()`). Неверный код возвращается как `{ error }` (не исключением — иначе откатится запись попытки), 10 неверных за 10 мин — блок (`attendance_code_attempts`). Тексты — `QR_CODE_ERRORS`.
  - Студент отмечается **только** RPC `mark_attendance_qr` / `mark_attendance_code` (security definer): напрямую писать в `attendance` студенту нельзя. Проверки: подпись, срок, сессия открыта и сегодня, своя группа, активен, ещё не отмечен; позже `LATE_AFTER_MIN` = 15 мин от начала пары (`slot_start()` = `SLOTS`) — late. Тексты ошибок совпадают с `QR_ERRORS`. Сканер в приложении (`qr-scanner.tsx`): BarcodeDetector, иначе `jsqr` (динамический импорт).
  - Обычная камера без входа: токен истечёт, пока студент входит. Поэтому proxy (ещё до входа) меняет свежий токен на одноразовый пропуск `claim_attendance_token` (10 мин, таблица `attendance_claims`) в httpOnly-куке `ATTEND_CLAIM_COOKIE` (path `/m/attend`), страница передаёт его в `mark_attendance_qr(токен, пропуск)`. Свежий токен главнее пропуска; время «опоздал» — момент скана. Повторный скан уже отмеченного — не ошибка: та же отметка с `already: true` («Отмечено», «вы уже были отмечены в …»).
  - «Завершить» (`close_attendance_session`) закрывает сессию и ставит не отметившимся absent с `method = qr` (итог сессии; значок QR в журналах — только у отсканировавших). Ручные правки — `saveAttendance` (upsert только изменённых строк, `method = manual`), так отметки по QR не затираются.
  - Секрет сессии не отдаётся клиенту (нет select на колонку, в audit без него). audit_log: открытие/завершение сессии (`attendance_sessions`, пишут RPC) и ручные изменения (триггеры `audit_manual_*`); в ленте — `activityText`.
  - Где видно: преподаватель — журнал и QR-экран (Realtime), админ — вкладка «Журнал» в карточке группы (`group-journal.tsx`), студент — «Последняя отметка» и опоздания в карточке посещаемости.
- `components/*/data.ts` — только представления поверх базы (карточки тестов, сдачи с ФИО, задания студента, активный тест). Моков модулей больше нет. Имитация осталась только у импорта файлов на дашборде.

### Общие UI-модули (`components/ui`)
- `modal.tsx` — `Modal` (`size="md" | "lg"`, `closeOnBackdrop`), `Field`, `ModalActions`, классы `fieldClass`, `selectClass`, `primaryButtonClass`, `secondaryButtonClass`.
- `avatar.tsx` — `Avatar` с инициалами (стабильный цвет по `seed`).
- `pagination.tsx` — футер таблицы «1–10 из N».
- `use-now.ts` — `useNow()`: текущее время, `null` на сервере/при гидратации.

## Правила стиля

- **Цвета** — только тёмная тема (светлой нет и не делаем), токены `blk-*` из `tailwind.config.ts`: `bg #0a0a0c`, `card #131316`, `border #222226`, `accent #e2a8b8`, `text #f3f3f5`, `muted #8a8a93`. Промежуточные поверхности, уже принятые в проекте: `#17171b` (вложенные карточки/поля), `#1f1f24`, `#26262c` (треки прогресс-баров). Ошибка/опасность — `#ff5c8a`/`#ff8fae`; успех — `emerald-300`; предупреждение — `amber-300`.
- **Иконки** — только `lucide-react`. Без эмодзи. Перед использованием имени иконки проверь, что оно экспортируется (в lucide 1.x часть имён переименована).
- **Уведомления** — `toast` из `sonner` (стилизованный `<Toaster />` уже в корневом layout). Удаление — с `action: { label: "Отменить" }`, где уместно.
- **Модалки** — только через `components/ui/modal.tsx`; не писать свой оверлей.
- **Кнопки/поля** — `primaryButtonClass` / `secondaryButtonClass` / `fieldClass`. В панелях фильтров для `<select>` — `selectClass` (не `${fieldClass} w-auto`: `w-full` из `fieldClass` перебивает `w-auto`).
- Скругления: карточки `rounded-2xl`, поля/кнопки `rounded-xl`, бейджи `rounded-full`. Акцентная кнопка — розовая с тёмным текстом `#1a1014`.
- Интерфейс на русском; даты/время через `toLocaleString("ru-RU", …)`.
- Кастомные анимации (`blk-fade-in`, `blk-card-in`, `blk-rise`, `blk-progress`, `blk-scan`, классы `.blk-neon`, `.blk-glow`) — в `app/globals.css`; уважай `prefers-reduced-motion` (`motion-safe:`).

## Грабли, на которые уже наступали

- **Гидратация.** Не вычисляй время/случайные значения при рендере на сервере: используй `useNow()` (null на сервере), `useSyncExternalStore` с серверным снапшотом или генерацию внутри обработчиков/модалок, открываемых по клику.
- **`position: fixed` внутри `backdrop-blur`.** Элемент с `backdrop-filter` становится containing block — оверлей внутри карточки со стеклом растянется только на карточку. Рендерить оверлеи вне таких контейнеров.
- **Вкладки кабинетов** держат панели смонтированными через атрибут `hidden` — так не теряются несохранённые отметки, загрузки и таймер теста. Не заменять на условный рендер.
- **Скрытый `<input type="file">` не класть внутрь кликабельной drop-зоны**, которая вызывает `input.click()`: клик всплывает и открывает диалог повторно.
- **Зум в iOS Safari при вводе.** Safari приближает страницу, если у поля шрифт < 16px. Глобальное правило в `app/globals.css` (вне `@layer`, поэтому сильнее `text-xs`/`text-sm`) ставит 16px всем `input`/`textarea`/`select`/`[contenteditable]` на узких и сенсорных экранах — у новых полей ничего делать не нужно, не перебивать его `!important`. `maximum-scale`/`user-scalable=no` в viewport не использовать. В мобилке, пока открыта клавиатура, нижняя навигация с QR скрыта (`use-keyboard-open.ts`).
- **Свайпы в мобилке** — `use-swipe-nav.ts` на `<main>`: Главная ↔ Оценки ↔ Учёба ↔ Профиль, на вложенном экране вправо — «Назад». Не начинается от края (24px), при клавиатуре/сканере/тесте, внутри `position: fixed` (модалки), полей, горизонтально прокручиваемых блоков и `[data-no-swipe]` — горизонтальные ленты помечать им.
- Мобильные страницы `/m/*`: тосты подняты над нижней навигацией (`mobileOffset` в `components/toaster.tsx`); отступы под safe-area через `env(safe-area-inset-*)`. Камера (`getUserMedia`) работает только по HTTPS/localhost.

## Проверка

```bash
npx tsc --noEmit -p .
npx eslint app components lib scripts
npm run db:seed-sql      # supabase/seed.sql из lib/data/seed.ts
npm run db:verify-seed   # миграции + seed + маппинг + сценарии RLS/Storage/RPC в PGlite (без сети)
```

### Тестовые аккаунты (Supabase)

Пароли в репозиторий не кладём — спросить у владельца проекта.

| Email | Роль | Запись |
|---|---|---|
| `admin@blk.edu` | admin | — (открывает админку `/`) |
| `b.sarsenbaev@blk.edu` | teacher | `T-001` — Сарсенбаев Б. К. (`/teacher`) |
| `d.seitkazy@blk.edu` | student | `ST-24002` — Данияр Сейтказы, CS-2401 (`/student`, `/m/student`) |

Создаются в Dashboard → Authentication → Add user (Auto Confirm), затем `supabase/link-test-accounts.sql` в SQL Editor назначает роли и привязывает записи (повторный запуск безопасен; проверяется в `db:verify-seed`).

Supabase: схема — `supabase/migrations/`; демо-данные — `supabase/seed.sql` (пустая база), для базы со старым seed — `supabase/seed_modules.sql` (модули кабинетов) и `supabase/seed_directories.sql` (кураторы, старосты, корпуса); проверка удалённой базы — `scripts/verify-remote.sql` (SQL Editor).

Очистка тестовых данных перед пилотом — `supabase/cleanup-test-data.sql` (запускать вручную после проверки; файлы Storage из списка в конце — удалить в Dashboard). В Supabase → Authentication отключить «Allow new users to sign up»: аккаунты создаются только приглашениями.

## Деплой на Vercel

В Vercel → Project → Settings → Environment Variables задать (образец — `.env.example`):

| Переменная | Где используется |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | клиент и сервер |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | клиент и сервер (доступ ограничен RLS) |
| `SUPABASE_SECRET_KEY` | **только сервер** (`lib/supabase/admin.ts`, Route Handlers). Без префикса `NEXT_PUBLIC_` — иначе ключ попадёт в бандл браузера |
| `NEXT_PUBLIC_SITE_URL` | адрес сайта для ссылок в письмах (`SITE_URL` в `lib/supabase/env.ts`), например `https://your-app.vercel.app`. Без неё — `http://localhost:3000` |

`NEXT_PUBLIC_*` подставляются при сборке — после их изменения нужен Redeploy.

После деплоя в Supabase → Authentication → URL Configuration: **Site URL** = адрес Vercel, в **Redirect URLs** добавить `https://<адрес>/auth/accept` и `https://<адрес>/login` (для превью-деплоев можно `https://*-<team>.vercel.app/**`). Иначе ссылки из писем будут вести на localhost.

Prettier запускать **только на изменённые файлы**, не на весь `components/`. Если `tsc` ругается на `.next/types/...` после переноса страниц — это устаревшие типы старой сборки: `.next/types` можно удалить, актуальные лежат в `.next/dev/types`.
