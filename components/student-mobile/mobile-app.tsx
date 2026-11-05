"use client";

import {
  BookOpen,
  ChevronLeft,
  GraduationCap,
  House,
  ScanQrCode,
  UserRound,
  Wifi,
  WifiOff,
} from "lucide-react";
import { NavButton, NavCenterButton } from "@/components/ui/mobile-nav";
import { useCallback, useRef, useState, useSyncExternalStore } from "react";
import {
  formatClock,
  type InboxItem,
  type QrMarkResult,
  type Term,
} from "@/lib/data";
import { BlinkSkeleton } from "@/components/blink/blink-entry";
import { closeBlink, useBlinkOpen } from "@/components/blink/use-blink-open";
import {
  MobileBellButton,
  NotificationsScreen,
} from "@/components/notifications-center/mobile";
import { useInbox } from "@/components/notifications-center/use-inbox";
import { Avatar } from "@/components/ui/avatar";
import { GPA_PENDING } from "@/components/student/subject-progress";
import { useNow } from "@/components/ui/use-now";
import {
  ALL_SUBJECTS,
  countNewGrades,
  gradeEvents,
  studentTestResults,
  useCurrentStudent,
  useStudentId,
} from "@/components/student/data";
import { useDatabase } from "@/lib/data/provider";
import { useAssignments } from "@/components/student/use-solution-upload";
import { useTestSession } from "@/components/student/use-test-session";
import dynamic from "next/dynamic";
import {
  usePreloadWhenIdle,
  useShownScreens,
} from "@/components/ui/lazy-screens";
import {
  HomeScreen,
  ProfileScreen,
  ScheduleScreen,
  type ProfileSection,
} from "./screens";
import { pendingByUrgency } from "./pending";
import { MyProfileProvider, useMyProfile } from "./my-profile";
import { useKeyboardOpen } from "./use-keyboard-open";
import { useOnline } from "./use-online";
import { useSwipeNav } from "./use-swipe-nav";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

// Экраны, которых нет на Главной, — по требованию (components/ui/lazy-screens.ts)
const loadGrades = () => import("./grades-screen");
const loadSubject = () => import("./subject-screen");
const loadStudy = () => import("./study-screen");
const loadPlan = () => import("./study-plan-screen");
const loadTranscript = () => import("./transcript-screen");
const loadReview = () => import("./test-review-screen");
const loadTests = () => import("./my-tests-screen");
const loadEdit = () => import("./profile-edit");
const loadGpa = () => import("./gpa-calculator");
const loadSettings = () => import("./settings-screen");
const loadCertificates = () =>
  import("@/components/student/certificates-panel");
const loadTuition = () => import("@/components/student/tuition-panel");
const loadScanner = () => import("./qr-scanner");
const loadTest = () => import("./mobile-test");
// Blink — свой экран (#blink): код — когда карточка на Главной видна (BlinkEntry)
const loadBlink = () => import("./blink");
const GradesScreen = dynamic(() => loadGrades().then((m) => m.GradesScreen));
const SubjectScreen = dynamic(() => loadSubject().then((m) => m.SubjectScreen));
const StudyScreen = dynamic(() => loadStudy().then((m) => m.StudyScreen));
const StudyPlanScreen = dynamic(() =>
  loadPlan().then((m) => m.StudyPlanScreen),
);
const TranscriptScreen = dynamic(() =>
  loadTranscript().then((m) => m.TranscriptScreen),
);
const TestReviewScreen = dynamic(() =>
  loadReview().then((m) => m.TestReviewScreen),
);
const MyTestsScreen = dynamic(() => loadTests().then((m) => m.MyTestsScreen));
const ProfileEditScreen = dynamic(() =>
  loadEdit().then((m) => m.ProfileEditScreen),
);
const GpaCalculator = dynamic(() => loadGpa().then((m) => m.GpaCalculator));
const SettingsScreen = dynamic(() =>
  loadSettings().then((m) => m.SettingsScreen),
);
const CertificatesPanel = dynamic(() =>
  loadCertificates().then((m) => m.CertificatesPanel),
);
const TuitionPanel = dynamic(() => loadTuition().then((m) => m.TuitionPanel));
const QrScanner = dynamic(() => loadScanner().then((m) => m.QrScanner), {
  ssr: false,
});
const MobileTest = dynamic(() => loadTest().then((m) => m.MobileTest), {
  ssr: false,
});
const StudentBlink = dynamic(() => loadBlink().then((m) => m.StudentBlink), {
  ssr: false,
  loading: () => <BlinkSkeleton role="student" />,
});
const PRELOAD = [
  loadGrades,
  loadStudy,
  loadScanner,
  loadSubject,
  loadReview,
  loadTests,
  loadTest,
  loadEdit,
  loadGpa,
  loadSettings,
  loadPlan,
  loadTranscript,
  loadCertificates,
  loadTuition,
];

// Навигация: Главная · Оценки · [QR] · Учёба · Профиль.
// Не в навигации: «Расписание» — ссылкой «Всё расписание» с главной,
// «Калькулятор GPA», экран предмета и транскрипт — из «Оценок», ИУП — из «Учёбы»,
// edit / settings / справки — из «Профиля».
type Screen =
  | "home"
  | "grades"
  | "study"
  | "schedule"
  | "profile"
  | "gpa"
  | "subject"
  | "test"
  | "tests"
  | "notifications"
  | "plan"
  | "transcript"
  | ProfileSection;

/** Экраны, которые открываются ссылкой /m/student#…. */
const HASH_SCREENS: Screen[] = ["schedule", "grades", "study"];

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

function useHashScreen(): Screen | null {
  const hash = useSyncExternalStore(
    subscribeHash,
    () => window.location.hash.slice(1),
    () => "",
  ) as Screen;
  return HASH_SCREENS.includes(hash) ? hash : null;
}

/** Вкладки, между которыми листают свайпом (QR не участвует). */
const SWIPE_TABS: Screen[] = ["home", "grades", "study", "profile"];

const TITLES: Record<Screen, string> = lazyMap(() => ({
  home: tr("student.mobile_app.glavnaya"),
  grades: tr("student.mobile_app.ocenki"),
  study: tr("student.mobile_app.ucheba"),
  schedule: tr("student.mobile_app.raspisanie"),
  profile: tr("student.mobile_app.profil"),
  gpa: tr("student.mobile_app.kalkulyator_gpa"),
  subject: tr("student.mobile_app.predmet"),
  test: tr("student.mobile_app.razbor_testa"),
  tests: tr("student.screens.moi_testy"),
  notifications: tr("common.notification_bell.uvedomleniya"),
  plan: tr("student.mobile_app.uchebnyy_plan"),
  transcript: valueLabel("Транскрипт"),
  edit: tr("student.mobile_app.redaktirovat_profil"),
  settings: tr("student.screens.nastroyki"),
  certificates: valueLabel("Справки"),
  payment: valueLabel("Оплата"),
}));

/** Вложенные экраны: куда ведёт «Назад» */
const PARENT: Partial<Record<Screen, Screen>> = {
  gpa: "grades",
  subject: "grades",
  edit: "profile",
  settings: "profile",
  certificates: "profile",
  payment: "profile",
  schedule: "home",
  tests: "home",
  test: "home",
  notifications: "home",
  plan: "study",
  transcript: "grades",
};

export function MobileStudentApp() {
  return (
    <MyProfileProvider>
      <MobileShell />
    </MyProfileProvider>
  );
}

function MobileShell() {
  const now = useNow();
  const { profile, settings } = useMyProfile();
  const db = useDatabase();
  const studentId = useStudentId();
  const keyboardOpen = useKeyboardOpen();
  const online = useOnline();
  const session = useTestSession();
  const inbox = useInbox("student");
  // null — экран ещё не выбирали: из адреса (/m/student#grades), иначе главная
  const [picked, setScreen] = useState<Screen | null>(null);
  const hashScreen = useHashScreen();
  const screen = picked ?? hashScreen ?? "home";
  const { assignments, submit } = useAssignments();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [markedAt, setMarkedAt] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  // «Мои тесты» и разбор: фильтр дисциплины, открытый тест, откуда пришли («Назад»)
  const [testsFilter, setTestsFilter] = useState(ALL_SUBJECTS);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [listFrom, setListFrom] = useState<Screen>("home");
  const [reviewFrom, setReviewFrom] = useState<Screen>("home");
  // Семестр «Оценок» и экрана предмета; undefined — текущий
  const [gradesTerm, setGradesTerm] = useState<Term | undefined>();
  const paneRef = useRef<HTMLElement>(null);
  // Blink — поверх кабинета, без перехода на другую страницу; смонтирован с первого открытия
  const blinkOpen = useBlinkOpen();
  const [blinkShown, setBlinkShown] = useState(false);
  if (blinkOpen && !blinkShown) setBlinkShown(true);

  const { student, gpa, results } = useCurrentStudent();
  const { results: termResults } = useCurrentStudent(gradesTerm);
  const subject = termResults.find((r) => r.subjectId === subjectId) ?? null;
  const firstName = student.name.split(" ")[0];
  const pending = assignments.filter((a) => a.status === "Не сдано").length;
  const urgent = pendingByUrgency(assignments, now)[0] ?? null;
  const newGrades = countNewGrades(
    gradeEvents(db, studentId),
    settings.gradesSeenAt,
    now,
  );
  const passed = studentTestResults(db, studentId);
  const testRunning = !!session.test && session.status === "running";
  const parent =
    screen === "tests"
      ? listFrom
      : screen === "test"
        ? reviewFrom
        : PARENT[screen];
  // Вкладка навигации, к которой относятся «Мои тесты» и разбор
  const navScreen =
    screen === "tests" || screen === "test"
      ? screen === "test" && reviewFrom === "tests"
        ? listFrom
        : parent!
      : screen;
  const shown = useShownScreens(screen);
  usePreloadWhenIdle(PRELOAD);

  function go(next: Screen) {
    setScreen(next);
    // Экран из адреса (#grades) больше не нужен — без hash и перезагрузка ведёт на главную
    if (window.location.hash)
      window.history.replaceState(null, "", window.location.pathname);
    window.scrollTo({ top: 0 });
  }

  // Свайп: на вкладках — к соседней, на вложенном экране вправо — «Назад»
  const tab = SWIPE_TABS.indexOf(screen);
  const prev = tab >= 0 ? SWIPE_TABS[tab - 1] : parent;
  const next = tab >= 0 ? SWIPE_TABS[tab + 1] : undefined;
  useSwipeNav(paneRef, {
    enabled: !keyboardOpen && !scannerOpen && !testOpen,
    onPrev: prev ? () => go(prev) : null,
    onNext: next ? () => go(next) : null,
  });

  const closeScanner = useCallback(() => setScannerOpen(false), []);
  const handleMarked = useCallback((result: QrMarkResult) => {
    setMarkedAt(`${result.subject} · ${formatClock(result.markedAt)}`);
  }, []);

  /** Список «Мои тесты»; «Назад» ведёт туда, откуда его открыли. */
  function openList(filter = testsFilter) {
    if (screen === "test") {
      if (reviewFrom !== "tests") setListFrom(reviewFrom);
    } else if (screen !== "tests") setListFrom(screen);
    setTestsFilter(filter);
    go("tests");
  }

  /** Разбор теста по id; «Назад» — на экран, с которого его открыли. */
  function openReview(testId: string) {
    setReviewId(testId);
    if (screen === "tests") setReviewFrom("tests");
    else if (screen !== "test") setReviewFrom(screen);
    go("test");
  }

  // Тест сдан (кнопкой или по таймеру) — из полноэкранного теста сразу в разбор, «Назад» — на Главную
  if (testOpen && session.status === "finished") {
    setTestOpen(false);
    setReviewId(session.test?.id ?? null);
    setReviewFrom("home");
    setScreen("test");
  }

  /** Уведомление → раздел: оценки предмета, учёба, тест, разбор, профиль. */
  function openNotification(item: InboxItem) {
    switch (item.target) {
      case "grades": {
        const result = results.find((r) => r.subjectId === item.ref.subjectId);
        setGradesTerm(undefined);
        if (result) {
          setSubjectId(result.subjectId);
          go("subject");
        } else go("grades");
        break;
      }
      case "assignments":
        go("study");
        break;
      case "test-review":
        // Свой разбор по ref.testId; нет результата — список «Мои тесты»
        if (
          passed.some((g) => g.tests.some((t) => t.testId === item.ref.testId))
        )
          openReview(item.ref.testId!);
        else openList();
        break;
      case "attendance":
        go("profile");
        break;
      case "payment":
        go("payment");
        break;
      default:
        go("home");
    }
  }

  function openTest() {
    if (!session.test) return;
    if (session.status === "finished") {
      openReview(session.test.id);
      return;
    }
    session.start();
    setTestOpen(true);
  }

  /** Кнопка под ответом Blink: закрыть чат и открыть экран сверху. */
  function fromBlink(next: Screen) {
    closeBlink({ toTop: true });
    go(next);
  }
  const blinkActions = {
    home: () => fromBlink("home"),
    schedule: () => fromBlink("schedule"),
    grades: () => fromBlink("grades"),
    study: () => fromBlink("study"),
    // «Мои тесты»: «Назад» ведёт на экран, под которым был чат
    tests: () => {
      closeBlink({ toTop: true });
      openList();
    },
    // «Продолжить тест» — как карточка теста на Главной
    test: () => {
      closeBlink();
      openTest();
    },
  };

  return (
    <>
      <div
        hidden={blinkOpen}
        className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-blk-bg text-blk-text"
      >
        {/* Header */}
        <header className="sticky top-0 z-30 border-b border-blk-border/60 bg-blk-bg/85 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl">
          <div className="flex items-center gap-3">
            <Avatar seed={student.id} name={student.name} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-base font-semibold">
                {tr("student.mobile_app.privet", { value: profile?.nickname ?? firstName })}
              </div>
              <div className="flex items-center gap-1.5 text-sm text-blk-muted">
                <span className="min-w-0 truncate">
                  {tr("student.mobile_app.kurs", { group: student.group, course: student.course })}
                </span>
                <span
                  className={`flex shrink-0 items-center gap-1 ${online ? "text-emerald-300" : "text-amber-300"}`}
                >
                  {online ? (
                    <Wifi className="size-3" />
                  ) : (
                    <WifiOff className="size-3" />
                  )}
                  {valueLabel(online ? tr("common.blink_entry.onlayn") : tr("common.blink_entry.ne_v_seti"))}
                </span>
              </div>
            </div>
            <MobileBellButton
              unread={inbox.unread}
              onClick={() => go("notifications")}
            />
            <button
              type="button"
              onClick={() => go("grades")}
              className="flex flex-col items-center rounded-2xl border border-blk-accent/30 bg-blk-accent/10 px-3 py-1.5"
              aria-label={
                gpa === null ? `GPA ${valueLabel(GPA_PENDING())}` : `GPA ${gpa.toFixed(2)}`
              }
            >
              <span className="text-base leading-none font-bold text-blk-accent">
                {gpa === null ? "—" : gpa.toFixed(2)}
              </span>
              <span className="mt-0.5 text-sm text-blk-muted uppercase">
                GPA
              </span>
            </button>
          </div>
          {!online && (
            <div className="mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
              {tr("student.mobile_app.net_soedineniya_pokazany_poslednie_sohra")}
            </div>
          )}
        </header>

        <main
          ref={paneRef}
          className={`flex-1 px-4 pt-4 ${keyboardOpen ? "pb-6" : "pb-[calc(7rem+env(safe-area-inset-bottom))]"}`}
        >
          <h1 className="sr-only">{TITLES[screen]}</h1>
          {parent && (
            <button
              type="button"
              onClick={() => go(parent)}
              className="mb-1 flex items-center gap-1 px-1 text-sm text-blk-accent"
            >
              <ChevronLeft className="size-4" />
              {TITLES[parent]}
            </button>
          )}
          {screen !== "home" && screen !== "subject" && (
            <div className="mb-3 px-1 text-2xl font-semibold tracking-tight">
              {TITLES[screen]}
            </div>
          )}
          <div hidden={screen !== "home"}>
            <HomeScreen
              now={now}
              session={session}
              markedAt={markedAt}
              urgent={urgent}
              onTest={openTest}
              onSchedule={() => go("schedule")}
              onStudy={() => go("study")}
              preloadBlink={loadBlink}
            />
          </div>
          <div hidden={screen !== "grades"}>
            {shown("grades") && (
              <GradesScreen
                active={screen === "grades"}
                newCount={newGrades}
                term={gradesTerm}
                onTerm={setGradesTerm}
                onCalculator={() => go("gpa")}
                onTests={() => openList()}
                onTranscript={() => go("transcript")}
                onSubject={(id) => {
                  setSubjectId(id);
                  go("subject");
                }}
              />
            )}
          </div>
          <div hidden={screen !== "subject"}>
            {shown("subject") && subject && (
              <SubjectScreen result={subject} now={now} onTest={openReview} />
            )}
          </div>
          <div hidden={screen !== "study"}>
            {shown("study") && (
              <StudyScreen
                assignments={assignments}
                now={now}
                onSubmit={submit}
                onPlan={() => go("plan")}
              />
            )}
          </div>
          <div hidden={screen !== "transcript"}>
            {shown("transcript") && <TranscriptScreen />}
          </div>
          <div hidden={screen !== "plan"}>
            {shown("plan") && <StudyPlanScreen />}
          </div>
          <div hidden={screen !== "test"}>
            {shown("test") && (
              <TestReviewScreen
                testId={testRunning ? null : reviewId}
                filter={testsFilter}
                onList={openList}
              />
            )}
          </div>
          <div hidden={screen !== "tests"}>
            {shown("tests") && (
              <MyTestsScreen
                groups={passed}
                filter={testsFilter}
                running={testRunning}
                onFilter={setTestsFilter}
                onOpen={openReview}
              />
            )}
          </div>
          <div hidden={screen !== "notifications"}>
            <NotificationsScreen
              inbox={inbox}
              now={now}
              onOpen={openNotification}
              onShow={() => go("notifications")}
            />
          </div>
          <div hidden={screen !== "schedule"}>
            <ScheduleScreen now={now} />
          </div>
          <div hidden={screen !== "profile"}>
            <ProfileScreen
              onOpen={go}
              onGrades={() => go("grades")}
              onTests={() => openList()}
            />
          </div>
          <div hidden={screen !== "edit"}>
            {shown("edit") && (
              <ProfileEditScreen onDone={() => go("profile")} />
            )}
          </div>
          <div hidden={screen !== "gpa"}>
            {shown("gpa") && <GpaCalculator />}
          </div>
          <div hidden={screen !== "settings"}>
            {shown("settings") && <SettingsScreen />}
          </div>
          <div hidden={screen !== "certificates"}>
            {shown("certificates") && <CertificatesPanel compact />}
          </div>
          <div hidden={screen !== "payment"}>
            {shown("payment") && <TuitionPanel compact />}
          </div>
        </main>

        {/* Bottom navigation */}
        {/* Пока открыта клавиатура — навигация и кнопка QR скрыты, чтобы не
          закрывать поле ввода */}
        <nav
          aria-label={tr("student.testing_tab.navigaciya")}
          hidden={keyboardOpen}
          className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[480px] border-t border-blk-border/70 bg-[#0f0f12]/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
        >
          <div className="flex items-end px-2">
            <NavButton
              icon={House}
              label={tr("student.mobile_app.glavnaya")}
              active={navScreen === "home" || navScreen === "schedule"}
              onClick={() => go("home")}
            />
            <NavButton
              icon={GraduationCap}
              label={tr("student.mobile_app.ocenki")}
              active={
                navScreen === "grades" ||
                navScreen === "gpa" ||
                navScreen === "subject" ||
                navScreen === "transcript"
              }
              badge={newGrades}
              onClick={() => go("grades")}
            />
            <NavCenterButton
              icon={ScanQrCode}
              label={tr("student.mobile_app.qr_skaner_poseschaemosti")}
              onClick={() => setScannerOpen(true)}
            />
            <NavButton
              icon={BookOpen}
              label={tr("student.mobile_app.ucheba")}
              active={navScreen === "study" || navScreen === "plan"}
              badge={pending}
              onClick={() => go("study")}
            />
            <NavButton
              icon={UserRound}
              label={tr("student.mobile_app.profil")}
              active={
                navScreen === "profile" ||
                navScreen === "edit" ||
                navScreen === "settings" ||
                navScreen === "certificates" ||
                navScreen === "payment"
              }
              onClick={() => go("profile")}
            />
          </div>
        </nav>

        {scannerOpen && (
          <QrScanner
            onClose={closeScanner}
            onMarked={handleMarked}
            onHome={() => {
              setScannerOpen(false);
              go("home");
            }}
          />
        )}
        {testOpen && (
          <MobileTest session={session} onClose={() => setTestOpen(false)} />
        )}
      </div>
      {blinkShown && (
        <div hidden={!blinkOpen}>
          <StudentBlink actions={blinkActions} active={blinkOpen} />
        </div>
      )}
    </>
  );
}
