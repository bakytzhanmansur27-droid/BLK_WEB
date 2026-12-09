"use client";

import { Bell, CreditCard, House, ScanQrCode, Settings } from "lucide-react";
import { Island, IslandButton, IslandQr } from "@/components/glass/island";
import { ScreenHeader } from "@/components/glass/screen-header";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { ScheduleOpen } from "@/components/exams/student-schedule";
import {
  formatClock,
  type InboxItem,
  type QrMarkResult,
  type Term,
} from "@/lib/data";
import { BlinkSkeleton } from "@/components/blink/blink-entry";
import {
  closeBlink,
  openBlink,
  useBlinkOpen,
} from "@/components/blink/use-blink-open";
import type { Exam } from "@/lib/exams/exams";
import { NotificationsScreen } from "@/components/notifications-center/mobile";
import { useInbox } from "@/components/notifications-center/use-inbox";
import { useNow } from "@/components/ui/use-now";
import {
  ALL_SUBJECTS,
  countNewGrades,
  gradeEvents,
  isOverdue,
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
import { HomeHeader } from "./home-header";
import { pendingByUrgency } from "./pending";
import { MyProfileProvider, useMyProfile } from "./my-profile";
import { useKeyboardOpen } from "./use-keyboard-open";
import { useOnline } from "./use-online";
import { useSwipeNav } from "./use-swipe-nav";
import {
  backTarget,
  beginEdgeBack,
  markEntry,
  navBack,
  popToRoot,
  pushScreen,
  replaceScreen,
  useNavScreen,
  type NavDir,
} from "./screen-history";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

// Экраны, которых нет на Главной, — по требованию (components/ui/lazy-screens.ts)
const loadGrades = () => import("./grades-screen");
const loadSubject = () => import("./subject-screen");
const loadStudy = () => import("./study-screen");
const loadTranscript = () => import("./transcript-screen");
const loadReview = () => import("./test-review-screen");
const loadTests = () => import("./my-tests-screen");
const loadEdit = () => import("./profile-edit");
const loadGpa = () => import("./gpa-calculator");
const loadSettings = () => import("./settings-screen");
const loadCertificates = () =>
  import("@/components/student/certificates-panel");
const loadTuition = () => import("@/components/student/tuition-panel");
const loadMemory = () => import("@/components/blink/memory-panel");
const loadExamPrep = () => import("@/components/exams/exam-prep");
const loadSupport = () => import("@/components/support/report-problem");
const loadScanner = () => import("./qr-scanner");
const loadTest = () => import("./mobile-test");
// Blink — свой экран (#blink): код — когда карточка на Главной видна (BlinkEntry)
const loadBlink = () => import("./blink");
// Холодный старт сразу в чате (/m/student#blink, ссылка /m/student/blink):
// код чата качается параллельно с гидрацией, а не после неё
if (typeof window !== "undefined" && window.location.hash === "#blink")
  void loadBlink();
const GradesScreen = dynamic(() => loadGrades().then((m) => m.GradesScreen));
const SubjectScreen = dynamic(() => loadSubject().then((m) => m.SubjectScreen));
const StudyScreen = dynamic(() => loadStudy().then((m) => m.StudyScreen));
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
const BlinkMemoryPanel = dynamic(() =>
  loadMemory().then((m) => m.BlinkMemoryPanel),
);
const ExamPrep = dynamic(() => loadExamPrep().then((m) => m.ExamPrep));
const ReportProblemModal = dynamic(
  () => loadSupport().then((m) => m.ReportProblemModal),
  { ssr: false },
);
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
  () => import("./study-plan-screen"),
  loadTranscript,
  loadCertificates,
  loadTuition,
  loadMemory,
  loadSupport,
  loadExamPrep,
];

// Главная — карточки разделов: Blink, Расписание, Оценки, Тесты, Учёба, Профиль.
// Нижний остров: Главная · Уведомления · [QR] · Оплата · Настройки.
// Глубже: «Калькулятор GPA», экран предмета и транскрипт — из «Оценок»,
// ИУП — из «Учёбы», edit и справки — из «Профиля».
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
  | "transcript"
  | "exam"
  | ProfileSection;

/** Экраны, которые открываются ссылкой /m/student#…. */
const HASH_SCREENS: Screen[] = ["schedule", "grades", "study"];

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Прежний экран ИУП: ссылка /m/student#plan — «Расписание → ИУП». */
const PLAN_HASH = "plan";

function useHash() {
  return useSyncExternalStore(
    subscribeHash,
    () => window.location.hash.slice(1),
    () => "",
  );
}

function hashScreenOf(hash: string): Screen | null {
  if (hash === PLAN_HASH) return "schedule";
  return HASH_SCREENS.includes(hash as Screen) ? (hash as Screen) : null;
}

/**
 * Экраны, которым нужно состояние в памяти (какой предмет, тест, экзамен):
 * после перезагрузки на их записи — родитель.
 */
const NEEDS_STATE: Screen[] = ["subject", "test", "exam"];

/** Адрес записи экрана: у экранов из ссылок — #экран, иначе без hash. */
function urlFor(s: Screen) {
  const base = window.location.pathname + window.location.search;
  return HASH_SCREENS.includes(s) ? `${base}#${s}` : base;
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
  transcript: valueLabel("Транскрипт"),
  edit: tr("student.mobile_app.redaktirovat_profil"),
  settings: tr("student.screens.nastroyki"),
  certificates: valueLabel("Справки"),
  payment: valueLabel("Оплата"),
  memory: tr("common.blink_memory.title"),
  exam: tr("common.exams.prep_title"),
}));

/** Экраны острова: «Назад» ведёт туда, откуда их открыли. */
const ISLAND_SCREENS: Screen[] = ["settings", "notifications", "payment"];

/** Вложенные экраны: куда ведёт «Назад» */
const PARENT: Partial<Record<Screen, Screen>> = {
  grades: "home",
  study: "home",
  profile: "home",
  gpa: "grades",
  subject: "grades",
  edit: "profile",
  certificates: "profile",
  memory: "profile",
  schedule: "home",
  tests: "home",
  test: "home",
  transcript: "grades",
  exam: "schedule",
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
  const { settings } = useMyProfile();
  const db = useDatabase();
  const studentId = useStudentId();
  const keyboardOpen = useKeyboardOpen();
  const online = useOnline();
  const session = useTestSession();
  const inbox = useInbox("student");
  // Экран — из записи истории (каждый экран — своя запись: «Назад» Android,
  // свайп Safari и кнопки браузера ведут на прежний экран); запись ещё не
  // наша — из адреса (/m/student#grades), иначе главная
  const picked = useNavScreen() as Screen | null;
  const hash = useHash();
  const hashScreen = hashScreenOf(hash);
  // Старая ссылка на ИУП: вкладка «ИУП» в «Расписании»
  const [scheduleOpen, setScheduleOpen] = useState<ScheduleOpen | null>(null);
  const [lastHash, setLastHash] = useState("");
  if (hash !== lastHash) {
    setLastHash(hash);
    if (hash === PLAN_HASH)
      setScheduleOpen((o) => ({ tab: "plan", at: (o?.at ?? 0) + 1 }));
  }
  const screen = picked ?? hashScreen ?? "home";
  const { assignments, submit } = useAssignments();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [markedAt, setMarkedAt] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  // Экзамен на экране подготовки (из «Расписание → Экзамены»)
  const [prepExam, setPrepExam] = useState<Exam | null>(null);
  // «Мои тесты» и разбор: фильтр дисциплины, открытый тест, откуда пришли («Назад»)
  const [testsFilter, setTestsFilter] = useState(ALL_SUBJECTS);
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [listFrom, setListFrom] = useState<Screen>("home");
  const [reviewFrom, setReviewFrom] = useState<Screen>("home");
  const [islandFrom, setIslandFrom] = useState<Screen>("home");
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
  const pending = assignments.filter((a) => a.status === "Не сдано").length;
  const overdue = pendingByUrgency(assignments, now).filter((a) =>
    isOverdue(a, now),
  ).length;
  const newGrades = countNewGrades(
    gradeEvents(db, studentId),
    settings.gradesSeenAt,
    now,
  );
  const passed = studentTestResults(db, studentId);
  const passedCount = passed.reduce((n, g) => n + g.tests.length, 0);
  const testRunning = !!session.test && session.status === "running";
  const parent = ISLAND_SCREENS.includes(screen)
    ? islandFrom
    : screen === "tests"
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

  // Первая запись кабинета — экран из адреса; после перезагрузки на экране,
  // которому нужно состояние в памяти, — его родитель
  useEffect(() => {
    const restored = picked;
    if (restored && NEEDS_STATE.includes(restored)) {
      const up = PARENT[restored] ?? "home";
      replaceScreen(up, urlFor(up));
      return;
    }
    markEntry(
      hashScreenOf(window.location.hash.slice(1)) ?? "home",
      window.location.pathname + window.location.search + window.location.hash,
    );
    // Только при монтировании
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Перейти на экран: новая запись истории (replace — на месте). «Главная» —
   * к первой записи кабинета. dir — анимация перехода, null — без неё (свайп
   * уже анимирован).
   */
  function go(
    next: Screen,
    {
      dir = "forward",
      replace = false,
    }: { dir?: NavDir | null; replace?: boolean } = {},
  ) {
    // Уже на нём — только наверх, без записи и перехода
    if (next === screen) {
      window.scrollTo({ top: 0 });
      return;
    }
    if (next === "home")
      popToRoot("home", urlFor("home"), dir === "forward" ? "back" : dir);
    else pushScreen(next, urlFor(next), { dir, replace });
  }

  /** «Назад» шапки и свайпа: шаг по истории, без своей записи — к родителю. */
  function back(dir: NavDir | null = "back") {
    if (!parent) return;
    if (navBack({ animated: dir !== null })) return;
    go(parent, { dir, replace: true });
  }

  /** Свайп между вкладками: с Главной — вперёд, между разделами — на месте. */
  function swipeTo(target: Screen) {
    go(target, { dir: null, replace: screen !== "home" });
  }

  // Свайп: на вкладках — к соседней, на вложенном экране вправо — «Назад»;
  // от левого края (PWA iPhone) — «Назад» за пальцем
  const tab = SWIPE_TABS.indexOf(screen);
  const prev = tab >= 0 ? SWIPE_TABS[tab - 1] : parent;
  const next = tab >= 0 ? SWIPE_TABS[tab + 1] : undefined;
  useSwipeNav(paneRef, {
    enabled: !keyboardOpen && !scannerOpen && !testOpen,
    onPrev: prev ? () => (tab >= 0 ? swipeTo(prev) : back(null)) : null,
    onNext: next ? () => swipeTo(next) : null,
    edgeBack: parent
      ? {
          begin: () => beginEdgeBack(backTarget(parent)),
          back: () => back(null),
        }
      : null,
  });

  const closeScanner = useCallback(() => setScannerOpen(false), []);
  const handleMarked = useCallback((result: QrMarkResult) => {
    setMarkedAt(`${result.subject} · ${formatClock(result.markedAt)}`);
  }, []);

  /**
   * Экран острова; «Назад» ведёт туда, откуда его открыли. Между экранами
   * острова — на месте, без новой записи.
   */
  function openIsland(next: Screen, dir: NavDir = "tab") {
    const fromIsland = ISLAND_SCREENS.includes(screen);
    if (!fromIsland) setIslandFrom(screen);
    if (next !== screen) go(next, { dir, replace: fromIsland });
  }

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
  // (запись истории — после рендера: в рендере историю не трогаем)
  const [finishedAt, setFinishedAt] = useState(0);
  if (testOpen && session.status === "finished") {
    setTestOpen(false);
    setReviewId(session.test?.id ?? null);
    setReviewFrom("home");
    setFinishedAt((n) => n + 1);
  }
  // Вне фазы эффекта: переход показывает экран через flushSync
  const showFinishedTest = useEffectEvent(() =>
    queueMicrotask(() => go("test", { dir: null })),
  );
  useEffect(() => {
    if (finishedAt) showFinishedTest();
  }, [finishedAt]);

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
        openIsland("payment");
        break;
      case "exam":
        go("schedule");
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

  /**
   * Кнопка под ответом Blink: закрыть чат и открыть экран сверху — после
   * шага назад по истории, иначе запись экрана встала бы под запись чата.
   */
  function fromBlink(next: Screen) {
    closeBlink({
      toTop: true,
      then: () => {
        if (next !== screen) go(next, { dir: null });
      },
    });
  }
  const blinkActions = {
    home: () => fromBlink("home"),
    schedule: () => fromBlink("schedule"),
    grades: () => fromBlink("grades"),
    study: () => fromBlink("study"),
    memory: () => fromBlink("memory"),
    // «Мои тесты»: «Назад» ведёт на экран, под которым был чат
    tests: () => closeBlink({ toTop: true, then: () => openList() }),
    // «Продолжить тест» — как карточка теста на Главной
    test: () => {
      closeBlink();
      openTest();
    },
  };

  /** У экрана своя шапка (в слое): «Назад» — если ему есть куда вернуться. */
  const hasBack = (id: Screen) =>
    ISLAND_SCREENS.includes(id) ||
    id === "tests" ||
    id === "test" ||
    !!PARENT[id];
  const offline = !online && (
    <div className="mx-4 mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
      {tr("student.mobile_app.net_soedineniya_pokazany_poslednie_sohra")}
    </div>
  );
  const contentPad = keyboardOpen
    ? "pb-6"
    : "pb-[calc(8.25rem+env(safe-area-inset-bottom))]";

  /**
   * Слой экрана: шапка и содержимое в одном блоке — при переходе
   * (screen-history.ts) они едут вместе, заголовок и вкладки сразу на своих
   * местах. [data-screen] — рамка слоя, [data-screen-body] — содержимое.
   */
  function layer(id: Screen, content: ReactNode) {
    return (
      <div data-screen={id} hidden={screen !== id}>
        <div data-screen-body>
          {/* Над слоем фона и его верхним градиентом: текст шапки — свой слой без filter */}
          <header className="relative z-10">
            {id === "home" ? (
              <div className="pt-[max(1.75rem,env(safe-area-inset-top))]">
                <h1 className="sr-only">{TITLES.home}</h1>
                <HomeHeader
                  id={student.id}
                  name={student.name}
                  group={student.group}
                  course={student.course}
                  gpa={gpa}
                  online={online}
                  onProfile={() => go("profile")}
                  onGrades={() => go("grades")}
                />
              </div>
            ) : (
              <ScreenHeader
                title={TITLES[id]}
                onBack={hasBack(id) ? () => back() : undefined}
              />
            )}
            {offline}
          </header>
          <div
            data-screen-content
            className={`pt-4 ${id === "home" ? "px-5" : "px-4"} ${contentPad}`}
          >
            {content}
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        hidden={blinkOpen}
        className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col text-blk-text"
      >
        <main
          ref={paneRef}
          data-nav-pane
          data-nav-current={screen}
          className="relative flex-1"
        >
          {layer(
            "home",
            <>
              <HomeScreen
                now={now}
                session={session}
                markedAt={markedAt}
                overdue={overdue}
                pending={pending}
                newGrades={newGrades}
                passed={passedCount}
                onTest={openTest}
                onTests={() => openList()}
                onSchedule={() => go("schedule")}
                onGrades={() => go("grades")}
                onStudy={() => go("study")}
                onProfile={() => go("profile")}
                preloadBlink={loadBlink}
              />
            </>,
          )}
          {layer(
            "grades",
            <>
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
            </>,
          )}
          {layer(
            "subject",
            <>
              {shown("subject") && subject && (
                <SubjectScreen result={subject} now={now} onTest={openReview} />
              )}
            </>,
          )}
          {layer(
            "study",
            <>
              {shown("study") && (
                <StudyScreen
                  assignments={assignments}
                  now={now}
                  onSubmit={submit}
                />
              )}
            </>,
          )}
          {layer(
            "transcript",
            <>{shown("transcript") && <TranscriptScreen />}</>,
          )}
          {layer(
            "test",
            <>
              {shown("test") && (
                <TestReviewScreen
                  testId={testRunning ? null : reviewId}
                  filter={testsFilter}
                  onList={openList}
                />
              )}
            </>,
          )}
          {layer(
            "tests",
            <>
              {shown("tests") && (
                <MyTestsScreen
                  groups={passed}
                  filter={testsFilter}
                  running={testRunning}
                  onFilter={setTestsFilter}
                  onOpen={openReview}
                />
              )}
            </>,
          )}
          {layer(
            "notifications",
            <>
              <NotificationsScreen
                inbox={inbox}
                now={now}
                onOpen={openNotification}
                onShow={() => openIsland("notifications")}
              />
            </>,
          )}
          {layer(
            "schedule",
            <>
              <ScheduleScreen
                now={now}
                open={scheduleOpen}
                onPrepare={(exam) => {
                  setPrepExam(exam);
                  go("exam");
                }}
              />
            </>,
          )}
          {layer(
            "exam",
            <>
              {shown("exam") && prepExam && (
                <ExamPrep
                  key={prepExam.id}
                  exam={prepExam}
                  now={now}
                  studentId={student.id}
                  onBlink={(question) => openBlink(question)}
                />
              )}
            </>,
          )}
          {layer(
            "profile",
            <>
              <ProfileScreen
                onOpen={(section) =>
                  ISLAND_SCREENS.includes(section)
                    ? openIsland(section, "forward")
                    : go(section)
                }
                onGrades={() => go("grades")}
                onTests={() => openList()}
                onSupport={() => setSupportOpen(true)}
              />
            </>,
          )}
          {layer("edit", <>{shown("edit") && <ProfileEditScreen />}</>)}
          {layer("gpa", <>{shown("gpa") && <GpaCalculator />}</>)}
          {layer(
            "settings",
            <>{shown("settings") && <SettingsScreen backgrounds />}</>,
          )}
          {layer(
            "certificates",
            <>{shown("certificates") && <CertificatesPanel compact />}</>,
          )}
          {layer("memory", <>{shown("memory") && <BlinkMemoryPanel />}</>)}
          {layer(
            "payment",
            <>{shown("payment") && <TuitionPanel compact />}</>,
          )}
        </main>

        {/* Пока открыта клавиатура — остров скрыт, чтобы не закрывать поле ввода */}
        <Island
          label={tr("student.testing_tab.navigaciya")}
          hidden={keyboardOpen}
        >
          <IslandButton
            icon={House}
            data-open="home"
            label={tr("student.mobile_app.glavnaya")}
            active={navScreen === "home"}
            onClick={() => go("home", { dir: "tab" })}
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
            active={navScreen === "notifications"}
            dot={inbox.unread > 0}
            onClick={() => openIsland("notifications")}
          />
          <IslandQr
            icon={ScanQrCode}
            ariaLabel={tr("student.mobile_app.qr_skaner_poseschaemosti")}
            onClick={() => setScannerOpen(true)}
          />
          <IslandButton
            icon={CreditCard}
            data-open="payment"
            label={valueLabel("Оплата")}
            active={navScreen === "payment"}
            onClick={() => openIsland("payment")}
          />
          <IslandButton
            icon={Settings}
            data-open="settings"
            label={tr("student.screens.nastroyki")}
            active={navScreen === "settings"}
            onClick={() => openIsland("settings")}
          />
        </Island>
        {supportOpen && (
          <ReportProblemModal onClose={() => setSupportOpen(false)} />
        )}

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
