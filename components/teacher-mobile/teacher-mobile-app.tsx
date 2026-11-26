"use client";

import {
  Bell,
  House,
  Megaphone,
  NotebookPen,
  ScanQrCode,
  Settings,
  WifiOff,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import {
  usePreloadWhenIdle,
  useShownScreens,
} from "@/components/ui/lazy-screens";
import { Avatar } from "@/components/ui/avatar";
import { Modal, primaryButtonClass } from "@/components/ui/modal";
import { Island, IslandButton, IslandQr } from "@/components/glass/island";
import { ScreenHeader } from "@/components/glass/screen-header";
import { useNow } from "@/components/ui/use-now";
import { useCurrentTeacher, type TodayLesson } from "@/components/teacher/data";
import { useAttendanceJournal } from "@/components/teacher/use-attendance-journal";
import { useTeacherPhoto } from "@/components/teacher/teacher-photo";
import { MyProfileProvider } from "@/components/student-mobile/my-profile";
import { useKeyboardOpen } from "@/components/student-mobile/use-keyboard-open";
import { useOnline } from "@/components/student-mobile/use-online";
import { useSwipeNav } from "@/components/student-mobile/use-swipe-nav";
import {
  groupRoster,
  QR_OPEN_BEFORE_MIN,
  TEACHER_NOTIFY_KINDS,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { TodayScreen } from "./today-screen";
import { useTeacherDay } from "./use-teacher-day";
import { NotificationsScreen } from "@/components/notifications-center/mobile";
import { useInbox } from "@/components/notifications-center/use-inbox";
import { BlinkSkeleton } from "@/components/blink/blink-entry";
import { AfterFullLoad } from "@/components/ui/after-full-load";
import { closeBlink, useBlinkOpen } from "@/components/blink/use-blink-open";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

// Экраны, которых нет на «Сегодня», — по требованию (components/ui/lazy-screens.ts)
const loadJournal = () => import("./journal-screen");
const loadReview = () => import("./review-screen");
const loadProfile = () => import("./profile-screen");
const loadSchedule = () => import("./schedule-screen");
const loadSettings = () =>
  import("@/components/student-mobile/settings-screen");
const loadQr = () => import("@/components/teacher/attendance-qr-screen");
const loadMemory = () => import("@/components/blink/memory-panel");
const loadAnnouncement = () =>
  import("@/components/notifications-center/announcement-modal");
const JournalScreen = dynamic(() => loadJournal().then((m) => m.JournalScreen));
const ReviewScreen = dynamic(() => loadReview().then((m) => m.ReviewScreen));
const ProfileScreen = dynamic(() => loadProfile().then((m) => m.ProfileScreen));
const ScheduleScreen = dynamic(() =>
  loadSchedule().then((m) => m.ScheduleScreen),
);
const SettingsScreen = dynamic(() =>
  loadSettings().then((m) => m.SettingsScreen),
);
const BlinkMemoryPanel = dynamic(() =>
  loadMemory().then((m) => m.BlinkMemoryPanel),
);
const AttendanceQrScreen = dynamic(
  () => loadQr().then((m) => m.AttendanceQrScreen),
  { ssr: false },
);
const AnnouncementModal = dynamic(
  () => loadAnnouncement().then((m) => m.AnnouncementModal),
  { ssr: false },
);
// Blink — свой экран (#blink): код — когда карточка на «Сегодня» видна (BlinkEntry)
const loadBlink = () => import("./blink");
const TeacherBlink = dynamic(() => loadBlink().then((m) => m.TeacherBlink), {
  ssr: false,
  loading: () => <BlinkSkeleton role="teacher" />,
});
const PRELOAD = [
  loadJournal,
  loadQr,
  loadReview,
  loadProfile,
  loadSettings,
  loadSchedule,
  loadMemory,
];

// Нижний остров: Главная · Уведомления · [QR] · Журнал · Настройки. Проверка,
// Расписание и Профиль — плитки «Сегодня», Профиль — ещё по фото в шапке.
// Модули (задания, файлы, видео), тесты и ведомость РК — только в полной версии (/teacher).
type Screen =
  | "today"
  | "journal"
  | "review"
  | "profile"
  | "settings"
  | "notifications"
  | "schedule"
  | "memory";

/** Вкладки, между которыми листают свайпом (QR не участвует). */
const SWIPE_TABS: Screen[] = ["today", "journal", "review", "profile"];

const TITLES: Record<Screen, string> = lazyMap(() => ({
  today: tr("common.week_schedule.segodnya"),
  journal: tr("teacher.today_screen.zhurnal"),
  review: tr("teacher.teacher_mobile_app.proverka"),
  profile: tr("teacher.teacher_mobile_app.profil"),
  settings: tr("teacher.profile_screen.nastroyki"),
  notifications: tr("common.notification_bell.uvedomleniya"),
  schedule: tr("teacher.teacher_mobile_app.raspisanie"),
  memory: tr("common.blink_memory.title"),
}));

/** Вложенные экраны: куда ведёт «Назад» */
const PARENT: Partial<Record<Screen, Screen>> = {
  review: "today",
  profile: "today",
  schedule: "today",
  memory: "profile",
};

/** Экраны острова: «Назад» ведёт туда, откуда их открыли. */
const ISLAND_SCREENS: Screen[] = ["journal", "notifications", "settings"];

/** Что открывается ссылкой /m/teacher#…. */
type HashTarget = "journal" | "review" | "qr";
const HASH_TARGETS: HashTarget[] = ["journal", "review", "qr"];

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function useHashTarget(): HashTarget | null {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash.slice(1),
    () => "",
  ) as HashTarget;
  return HASH_TARGETS.includes(hash) ? hash : null;
}

/** Адрес без #… — после того как экран из ссылки открыт или закрыт. */
function clearHash() {
  if (window.location.hash)
    window.history.replaceState(null, "", window.location.pathname);
}

export function MobileTeacherApp() {
  return (
    <MyProfileProvider>
      <MobileShell />
    </MyProfileProvider>
  );
}

function MobileShell() {
  const now = useNow();
  const db = useDatabase();
  const { teacher, lastName, firstName } = useCurrentTeacher();
  const { path: photo } = useTeacherPhoto();
  const keyboardOpen = useKeyboardOpen();
  const online = useOnline();
  const day = useTeacherDay(now);
  const inbox = useInbox("teacher");
  const [composing, setComposing] = useState(false);
  const hashTarget = useHashTarget();
  // null — экран ещё не выбирали: из адреса (/m/teacher#journal), иначе «Сегодня»
  const [picked, setScreen] = useState<Screen | null>(null);
  const screen =
    picked ??
    (hashTarget === "journal" || hashTarget === "review"
      ? hashTarget
      : "today");
  const shown = useShownScreens(screen);
  usePreloadWhenIdle(PRELOAD);
  const [pickedLessonId, setPickedLessonId] = useState<string | null>(null);
  const [openedQr, setQrLesson] = useState<TodayLesson | null>(null);
  const [openedHint, setQrHint] = useState<string | null>(null);
  // /m/teacher#qr — QR на текущую пару (или подсказка, когда можно), пока не закрыли
  const [hashQrClosed, setHashQrClosed] = useState(false);
  const hashQr = hashTarget === "qr" && !hashQrClosed && now !== null;
  const [islandFrom, setIslandFrom] = useState<Screen>("today");
  const paneRef = useRef<HTMLElement>(null);
  const parent = ISLAND_SCREENS.includes(screen) ? islandFrom : PARENT[screen];
  // Blink — поверх кабинета, без перехода на другую страницу; смонтирован с первого открытия
  const blinkOpen = useBlinkOpen();
  const [blinkShown, setBlinkShown] = useState(false);
  if (blinkOpen && !blinkShown) setBlinkShown(true);

  // Журнал по умолчанию — на текущей/следующей паре дня (как в веб-кабинете)
  const dayLessons = day.journalDay?.lessons ?? [];
  const focusId =
    day.next && dayLessons.some((l) => l.id === day.next!.lesson.id)
      ? day.next.lesson.id
      : dayLessons[0]?.id;
  const journalLessonId =
    (pickedLessonId && dayLessons.some((l) => l.id === pickedLessonId)
      ? pickedLessonId
      : focusId) ?? null;
  const journal = useAttendanceJournal(day.journalDay, journalLessonId);
  const qrLesson = openedQr ?? (hashQr ? day.qrLesson : null);
  const qrHint =
    openedHint ?? (hashQr && !day.qrLesson ? day.qrUnavailable() : null);

  function go(next: Screen) {
    setScreen(next);
    clearHash();
    window.scrollTo({ top: 0 });
  }

  /** Экран острова; «Назад» ведёт туда, откуда его открыли. */
  function openIsland(next: Screen) {
    if (!ISLAND_SCREENS.includes(screen)) setIslandFrom(screen);
    go(next);
  }

  function openJournal(lesson?: TodayLesson) {
    if (lesson && dayLessons.some((l) => l.id === lesson.id))
      setPickedLessonId(lesson.id);
    openIsland("journal");
  }

  function openQr() {
    if (day.qrLesson) setQrLesson(day.qrLesson);
    else setQrHint(day.qrUnavailable());
  }

  const closeQr = useCallback(() => {
    setQrLesson(null);
    setHashQrClosed(true);
    clearHash();
  }, []);
  const closeHint = useCallback(() => {
    setQrHint(null);
    setHashQrClosed(true);
    clearHash();
  }, []);
  function finishQr() {
    // Итог сессии уже в базе — черновик этой пары в журнале больше не нужен
    if (qrLesson) journal?.discardDraft(qrLesson.id);
    closeQr();
  }

  // Свайп: на вкладках — к соседней, на вложенном экране вправо — «Назад»
  const tab = SWIPE_TABS.indexOf(screen);
  const prev = tab >= 0 ? SWIPE_TABS[tab - 1] : parent;
  const next = tab >= 0 ? SWIPE_TABS[tab + 1] : undefined;
  useSwipeNav(paneRef, {
    enabled: !keyboardOpen && !qrLesson,
    onPrev: prev ? () => go(prev) : null,
    onNext: next ? () => go(next) : null,
  });

  const name = teacher?.name ?? "Преподаватель";

  /** Кнопки под ответами Blink: экраны мобилки; ведомость и тесты — ссылки (blink.tsx). */
  const blinkActions = {
    journal: () => {
      closeBlink({ toTop: true });
      openIsland("journal");
    },
    review: () => {
      closeBlink({ toTop: true });
      go("review");
    },
    schedule: () => {
      closeBlink({ toTop: true });
      go("schedule");
    },
    qr: () => {
      closeBlink();
      openQr();
    },
    memory: () => {
      closeBlink({ toTop: true });
      go("memory");
    },
  };

  return (
    <>
      <div
        hidden={blinkOpen}
        className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col text-blk-text"
      >
        <header>
          {screen === "today" ? (
            <div className="flex h-[54px] items-center gap-3 px-5 pt-[max(1.75rem,env(safe-area-inset-top))] box-content">
              <h1 className="sr-only">{TITLES.today}</h1>
              <button
                type="button"
                onClick={() => go("profile")}
                aria-label={tr("teacher.teacher_mobile_app.profil")}
                className="g-pressable shrink-0 rounded-full"
              >
                <Avatar
                  seed={teacher?.id ?? ""}
                  name={name}
                  photo={photo}
                  size="md"
                  glass
                />
              </button>
              <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
                <div className="truncate text-lg font-semibold tracking-[-0.01em]">
                  {firstName
                    ? tr("teacher.teacher_mobile_app.zdravstvuyte", { firstName })
                    : lastName}
                </div>
                <div className="flex items-center gap-2 text-[13px] text-blk-muted">
                  <span className="min-w-0 truncate first-letter:uppercase">
                    {tr("common.role_gate.prepodavatel")}
                  </span>
                  <span
                    className={`flex shrink-0 items-center gap-[5px] ${online ? "text-(--g-online)" : "text-amber-300"}`}
                  >
                    {online ? (
                      <span className="g-online-dot" />
                    ) : (
                      <WifiOff className="size-3" />
                    )}
                    {valueLabel(
                      online
                        ? tr("common.blink_entry.onlayn")
                        : tr("common.blink_entry.ne_v_seti"),
                    )}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <ScreenHeader
              title={TITLES[screen]}
              onBack={parent ? () => go(parent) : undefined}
            />
          )}
          {!online && (
            <div className="mx-4 mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
              {tr("teacher.teacher_mobile_app.net_soedineniya_pokazany_poslednie_sohra")}
            </div>
          )}
        </header>

        <main
          ref={paneRef}
          className={`flex-1 px-4 pt-4 ${keyboardOpen ? "pb-6" : "pb-[calc(8.25rem+env(safe-area-inset-bottom))]"}`}
        >
          {/* Экраны остаются смонтированными: несохранённый журнал не теряется */}
          <div data-screen hidden={screen !== "today"}>
            <TodayScreen
              now={now}
              day={day}
              onQr={openQr}
              onJournal={openJournal}
              onReview={() => go("review")}
              onSchedule={() => go("schedule")}
              onProfile={() => go("profile")}
              preloadBlink={loadBlink}
            />
          </div>
          <div data-screen hidden={screen !== "journal"}>
            {shown("journal") && (
              <JournalScreen
                journal={journal}
                keyboardOpen={keyboardOpen}
                onLessonChange={setPickedLessonId}
              />
            )}
          </div>
          <div data-screen hidden={screen !== "schedule"}>
            {shown("schedule") && <ScheduleScreen now={now} />}
          </div>
          <div data-screen hidden={screen !== "review"}>
            {shown("review") && <ReviewScreen />}
          </div>
          <div data-screen hidden={screen !== "profile"}>
            {shown("profile") && (
              <ProfileScreen
                onSettings={() => openIsland("settings")}
                onMemory={() => go("memory")}
              />
            )}
          </div>
          <div data-screen hidden={screen !== "notifications"}>
            <NotificationsScreen
              inbox={inbox}
              now={now}
              onOpen={(item) => {
                if (item.target === "review") go("review");
              }}
              onShow={() => openIsland("notifications")}
            />
            <button
              type="button"
              onClick={() => setComposing(true)}
              className="g-surface g-pressable mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm text-[#eceef5]"
            >
              <Megaphone className="size-4 text-blk-accent" />
              {tr("common.announcement_modal.obyavlenie_gruppe")}
            </button>
          </div>
          <div data-screen hidden={screen !== "memory"}>
            {shown("memory") && <BlinkMemoryPanel />}
          </div>
          <div data-screen hidden={screen !== "settings"}>
            {shown("settings") && (
              <SettingsScreen
                notifyKinds={TEACHER_NOTIFY_KINDS}
                email={teacher?.email}
              />
            )}
          </div>
        </main>

        {/* Пока открыта клавиатура — навигация скрыта, чтобы не закрывать поле */}
        <Island
          label={tr("teacher.teacher_mobile_app.navigaciya")}
          hidden={keyboardOpen}
        >
          <IslandButton
            icon={House}
            data-open="home"
            label={tr("teacher.teacher_mobile_app.glavnaya")}
            active={screen === "today"}
            onClick={() => go("today")}
          />
          <IslandButton
            icon={Bell}
            data-open="notifications"
            label={tr("common.notification_bell.uvedomleniya")}
            ariaLabel={
              inbox.unread
                ? tr("common.notification_bell.uvedomleniya_novyh", {
                    unread: inbox.unread,
                  })
                : undefined
            }
            active={screen === "notifications"}
            dot={inbox.unread > 0}
            onClick={() => openIsland("notifications")}
          />
          <IslandQr
            icon={ScanQrCode}
            ariaLabel={tr("teacher.teacher_mobile_app.qr_otmetka_poseschaemosti")}
            onClick={openQr}
          />
          <IslandButton
            icon={NotebookPen}
            data-open="journal"
            label={tr("teacher.today_screen.zhurnal")}
            active={screen === "journal"}
            onClick={() => openIsland("journal")}
          />
          <IslandButton
            icon={Settings}
            data-open="settings"
            label={tr("teacher.profile_screen.nastroyki")}
            active={screen === "settings"}
            onClick={() => openIsland("settings")}
          />
        </Island>

        {qrLesson && (
          <AttendanceQrScreen
            key={qrLesson.id}
            lesson={qrLesson}
            students={groupRoster(db, qrLesson.group)}
            onClose={closeQr}
            onFinished={finishQr}
          />
        )}
        {composing && <AnnouncementModal onClose={() => setComposing(false)} />}
        {qrHint && (
          <Modal title={tr("teacher.today_screen.qr_otmetka")} onClose={closeHint} sheet>
            <div className="flex flex-col gap-4 px-6 py-5">
              <p className="text-sm leading-relaxed text-[#c9c9cf]">{qrHint}</p>
              <p className="text-sm text-blk-muted">
                {tr("teacher.teacher_mobile_app.qr_mozhno_otkryt_za_minut", { QR_OPEN_BEFORE_MIN })}
              </p>
              <button
                type="button"
                onClick={closeHint}
                className={`${primaryButtonClass} h-12 justify-center`}
              >
                {tr("teacher.teacher_mobile_app.ponyatno")}
              </button>
            </div>
          </Modal>
        )}
      </div>
      {blinkShown && (
        <div hidden={!blinkOpen}>
          {/* Контекст Blink — и тесты, и файлы модулей: после полной загрузки */}
          <AfterFullLoad fallback={<BlinkSkeleton role="teacher" />}>
            <TeacherBlink actions={blinkActions} active={blinkOpen} />
          </AfterFullLoad>
        </div>
      )}
    </>
  );
}
