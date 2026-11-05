# Редизайн «жидкое стекло» — кабинеты студента

Эталоны: [Glass.dc.html](design/Glass.dc.html) (мобильная главная), [Web.dc.html](design/Web.dc.html) (веб). Меняется только вид и компоновка: данные, маршруты, права и логика те же. Преподаватель и админ не затрагиваются.

## Как устроено

Стекло включается одним атрибутом `data-glass` на корне кабинета, стили — `app/glass.css`, подключаются только в layout кабинетов студента. Поэтому у лендинга, входа, преподавателя и админа этого CSS нет.

Внутри `[data-glass]` переопределены токены приложения: `--color-blk-*`, `--blk-surface*`, `--blk-track`, радиусы `--radius-*`. Для этого токены `blk-*` перенесены из `tailwind.config.ts` в `@theme` (`app/globals.css`): раньше Tailwind подставлял значения прямо в утилиты, и переопределить их было нельзя. Значения вне зоны не изменились.

| Что | Где |
|---|---|
| Токены, материал, неон, фон, облегчённый режим | `app/glass.css` |
| Базовые компоненты: `Glass`, `NeonRim`, `Aurora`, `Chip`, `GlassLabel`, `GlassSkeleton`, `EmptyState` | `components/glass/glass.tsx` |
| Облегчённый режим: условие и boot-скрипт | `lib/glass.ts`, `app/layout.tsx` |
| Акцент учреждения | `applyAccent()` → `--color-blk-accent`; производные `--g-neon`, `--g-glow`, `--g-accent-soft`, `--g-accent-faint` |

**Акцент.** Механизм прежний: `ACCENTS` (`lib/data/institution.ts`), `applyAccent()`, `accentBootScript()`. Все производные считаются из `--color-blk-accent` через `oklch(from …)`, в браузерах без него — через `color-mix`. Семантика не зависит от акцента: `--g-online`, `--g-danger`, серебристо-синие пятна фона.

**Фон.** Пятна — радиальные градиенты на одном `fixed`-слое, а не `filter: blur()` по четырём блокам, как в макете. Вид тот же, но при прокрутке нечего перерисовывать.

**Размытие.** `backdrop-filter` — только `.g-blur`: шапка, остров, главная карточка. Остальные карточки (`.g-surface`, `.bg-blk-card` в зоне) — без него: на уже размытом фоне разницы почти нет, а цена у каждого элемента своя.

**Модалка.** Плотное стекло поверх размытого оверлея, своего `backdrop-filter` нет: он сделал бы окно containing block для вложенных модалок (`position: fixed`).

**Облегчённый режим** — `html[data-glass-lite]`, ставит boot-скрипт до первой отрисовки: системное уменьшение движения или прозрачности, `deviceMemory` ≤ 4, сенсорный экран и `hardwareConcurrency` ≤ 4. Меняются только переменные `--g-*`: без blur и свечений, плотная заливка. Переключателя нет.

**Движение.** Переходы ≤ 200 мс (`--g-fast` 140, `--g-enter` 180): только прозрачность и сдвиг на 4 px, место в вёрстке не меняется. При `prefers-reduced-motion` анимаций нет.

## Экраны

Мобилка: `app/m/student` → `components/student-mobile`, оболочка `mobile-app.tsx`.

| Экран | Файл | Вход |
|---|---|---|
| Главная | `screens.tsx` (`HomeScreen`) | старт |
| Оценки, предмет, калькулятор, транскрипт | `grades-screen.tsx`, `subject-screen.tsx`, `gpa-calculator.tsx`, `transcript-screen.tsx` | карточка «Оценки» |
| Учёба, ИУП | `study-screen.tsx`, `study-plan-screen.tsx`, общие `components/student/{course-module,assignment-card,solution-form,attached-files}.tsx` | карточка «Учёба» |
| Расписание | `ScheduleScreen`, общий `components/ui/week-schedule.tsx` | карточка «Расписание» |
| Тесты, разбор, прохождение | `my-tests-screen.tsx`, `test-review-screen.tsx`, `mobile-test.tsx` | карточка «Тесты» |
| Профиль, редактирование | `ProfileScreen`, `profile-edit.tsx`, `components/student/id-card.tsx` | карточка «Профиль», фото в шапке |
| Настройки | `settings-screen.tsx` (общий с `/m/teacher`) | остров |
| Уведомления | `components/notifications-center/mobile.tsx`, `inbox-list.tsx` | остров |
| Оплата | `components/student/tuition-panel.tsx` | остров |
| Справки | `components/student/certificates-panel.tsx` | Профиль |
| Blink | `components/blink/*` (общий с преподавателем) | карточка Blink |
| Поддержка | `components/support/report-problem.tsx` | остров, модалка |
| QR-сканер, отметка | `qr-scanner.tsx`, `attend-view.tsx` | остров, `/m/attend` |

Веб: `app/student` → `components/student`, оболочка `student-portal.tsx`, шапка `student-header.tsx`. Вкладки: Обзор · Расписание · ИУП · Оценки · Транскрипт · Модули · Тестирование · Справки · Оплата · Настройки (`components/settings/cabinet-settings.tsx`).

## Что переиспользуется

- `Modal`, `fieldClass`, `primaryButtonClass` — без правок вида в разметке: стекло приходит из токенов зоны. `primaryButtonClass` получил метку `g-primary`.
- `useShownScreens`, `usePreloadWhenIdle`, `hidden` на экранах — без изменений.
- `useTestSession`, `useCurrentStudent`, `pendingByUrgency`, `useInbox` — источники данных Главной и шапки.

## Риски

- **Навигация мобилки меняется.** В острове больше нет «Главная / Оценки / Учёба / Профиль», они — карточки Главной; у вкладок появился «Назад». Свайпы и экраны те же. E2E, опиравшиеся на прежнюю нижнюю панель, обновляются вместе с ней.
- **Бейджи.** Новые оценки и несданные задания были на кнопках панели — теперь в подписях карточек, информация не теряется.
- **Активный тест** на Главной остаётся отдельной строкой: без неё студент не увидит идущий тест. Завершённый — подпись карточки «Тесты», как в макете.
- **«Оплата» в острове** видна всем: для гранта `TuitionPanel` показывает «оплата не требуется». На вебе вкладка, как и раньше, только на платной основе.
- **Мелкий текст.** Правило «в мобилке не меньше 14px» (нет зума) не выполняется для подписей макета: 10px в острове, 12–13px в карточках Главной. Решение принято дизайном; остальные экраны — по-прежнему ≥ 14px.
- **`backdrop-filter` и `position: fixed`.** Внутри `.g-blur` нельзя рендерить `Modal` и другие фиксированные слои.
- **Шрифт.** В макетах Inter, в проекте Geist. Оставлен Geist: новый шрифт — лишний вес первой загрузки.
- **Общий код с преподавателем.** `settings-screen`, Blink, `week-schedule`, `notify-switches`, `Modal`: вид меняется только токенами зоны, логика общая. Проверять `/m/teacher` при любых правках этих файлов.

## Замеры

Lighthouse mobile, демо-сборка, медленный 4G, CPU ×4, медиана из 3 (`docs/perf/lighthouse-glass-*.json`).

| Страница | Score | LCP | TBT | CLS | JS до load |
|---|---|---|---|---|---|
| `/m/student`, до | 62 | 5,55 с | 225 мс | 0,206 | 444 КБ |
| `/m/student`, после | 72 | 5,61 с | 197 мс | 0 | 445 КБ |
| `/m/student` без заставки, до | 61 | 5,57 с | 222 мс | 0,206 | 444 КБ |
| `/m/student` без заставки, после | 73 | 5,56 с | 189 мс | 0 | 445 КБ |
| `/login`, до | 96 | 2,20 с | 99 мс | 0,036 | 329 КБ |
| `/login`, после | 97 | 2,08 с | 63 мс | 0,036 | 329 КБ |

CSS: общий файл 115,0 → 118,4 КБ (токены и утилиты, меньше 1 КБ gzip), `glass.css` — 11,1 КБ (2,8 КБ gzip), только в кабинетах студента. JS `/m/student` — 334 КБ gzip при бюджете 370, `/student` — 325 при 404.

Вариант без заставки идёт с `prefers-reduced-motion`, то есть в облегчённом режиме. Lighthouse не показывает плавность прокрутки с `backdrop-filter`: её нужно смотреть на настоящем телефоне. `/student` в демо-профиле Lighthouse не замеряется.
