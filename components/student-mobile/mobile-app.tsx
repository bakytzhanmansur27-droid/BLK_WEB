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
  type LucideIcon,
} from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { formatClock, type QrMarkResult } from "@/lib/data";
import { Avatar } from "@/components/ui/avatar";
import { GPA_PENDING } from "@/components/student/subject-progress";
import { useNow } from "@/components/ui/use-now";
import {
  countNewGrades,
  gradeEvents,
  useCurrentStudent,
  useStudentId,
} from "@/components/student/data";
import { useDatabase } from "@/lib/data/provider";
import { useAssignments } from "@/components/student/use-solution-upload";
import { useTestSession } from "@/components/student/use-test-session";
import { MobileTest } from "./mobile-test";
import { QrScanner } from "./qr-scanner";
import {
  HomeScreen,
  ProfileScreen,
  ScheduleScreen,
  type ProfileSection,
} from "./screens";
import { GpaCalculator } from "./gpa-calculator";
import { GradesScreen } from "./grades-screen";
import { SubjectScreen } from "./subject-screen";
import { pendingByUrgency, StudyScreen } from "./study-screen";
import { MyProfileProvider, useMyProfile } from "./my-profile";
import { ProfileEditScreen } from "./profile-edit";
import { SettingsScreen } from "./settings-screen";
import { useKeyboardOpen } from "./use-keyboard-open";
import { useOnline } from "./use-online";
import { useSwipeNav } from "./use-swipe-nav";

// Навигация: Главная · Оценки · [QR] · Учёба · Профиль.
// Не в навигации: «Расписание» — ссылкой «Всё расписание» с главной,
// «Калькулятор GPA» и экран предмета — из «Оценок», edit / settings — из «Профиля».
type Screen =
  | "home"
  | "grades"
  | "study"
  | "schedule"
  | "profile"
  | "gpa"
  | "subject"
  | ProfileSection;

/** Вкладки, между которыми листают свайпом (QR не участвует). */
const SWIPE_TABS: Screen[] = ["home", "grades", "study", "profile"];

const TITLES: Record<Screen, string> = {
  home: "Главная",
  grades: "Оценки",
  study: "Учёба",
  schedule: "Расписание",
  profile: "Профиль",
  gpa: "Калькулятор GPA",
  subject: "Предмет",
  edit: "Редактировать профиль",
  settings: "Настройки",
};

/** Вложенные экраны: куда ведёт «Назад» */
const PARENT: Partial<Record<Screen, Screen>> = {
  gpa: "grades",
  subject: "grades",
  edit: "profile",
  settings: "profile",
  schedule: "home",
};

function NavButton({
  icon: Icon,
  label,
  active,
  badge,
  danger = false,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active: boolean;
  badge?: number;
  /** Красный бейдж — для просроченного */
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`relative flex flex-1 flex-col items-center gap-1 py-2 text-[10px] transition-colors ${
        active ? "text-blk-accent" : "text-blk-muted"
      }`}
    >
      <Icon className="size-[22px]" strokeWidth={active ? 2.25 : 1.75} />
      {label}
      {badge ? (
        <span
          className={`absolute top-1 left-1/2 ml-2 min-w-4 rounded-full px-1 text-[9px] leading-4 font-semibold ${
            danger ? "bg-[#ff5c8a] text-white" : "bg-blk-accent text-[#1a1014]"
          }`}
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}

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
  const [screen, setScreen] = useState<Screen>("home");
  const { assignments, submit } = useAssignments();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [markedAt, setMarkedAt] = useState<string | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const paneRef = useRef<HTMLElement>(null);

  const { student, gpa, results } = useCurrentStudent();
  const subject = results.find((r) => r.subjectId === subjectId) ?? null;
  const firstName = student.name.split(" ")[0];
  const pending = assignments.filter((a) => a.status === "Не сдано").length;
  const urgent = pendingByUrgency(assignments, now)[0] ?? null;
  const newGrades = countNewGrades(
    gradeEvents(db, studentId),
    settings.gradesSeenAt,
    now,
  );
  const parent = PARENT[screen];

  function go(next: Screen) {
    setScreen(next);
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

  function openTest() {
    if (!session.test) return;
    session.start();
    setTestOpen(true);
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-blk-bg text-blk-text">
      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-blk-border/60 bg-blk-bg/85 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <Avatar seed={student.id} name={student.name} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold">
              Привет, {profile?.nickname ?? firstName}
            </div>
            <div className="flex items-center gap-1.5 text-[11px] text-blk-muted">
              {student.group} · {student.course} курс ·
              <span
                className={`flex items-center gap-1 ${online ? "text-emerald-300" : "text-amber-300"}`}
              >
                {online ? (
                  <Wifi className="size-3" />
                ) : (
                  <WifiOff className="size-3" />
                )}
                {online ? "онлайн" : "офлайн"}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => go("grades")}
            className="flex flex-col items-center rounded-2xl border border-blk-accent/30 bg-blk-accent/10 px-3 py-1.5"
            aria-label={
              gpa === null ? `GPA ${GPA_PENDING}` : `GPA ${gpa.toFixed(2)}`
            }
          >
            <span className="text-base leading-none font-bold text-blk-accent">
              {gpa === null ? "—" : gpa.toFixed(2)}
            </span>
            <span className="mt-0.5 text-[9px] text-blk-muted uppercase">
              GPA
            </span>
          </button>
        </div>
        {!online && (
          <div className="mt-2 rounded-xl bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
            Нет соединения — показаны последние сохраненные данные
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
          />
        </div>
        <div hidden={screen !== "grades"}>
          <GradesScreen
            active={screen === "grades"}
            newCount={newGrades}
            onCalculator={() => go("gpa")}
            onSubject={(id) => {
              setSubjectId(id);
              go("subject");
            }}
          />
        </div>
        <div hidden={screen !== "subject"}>
          {subject && <SubjectScreen result={subject} now={now} />}
        </div>
        <div hidden={screen !== "study"}>
          <StudyScreen assignments={assignments} now={now} onSubmit={submit} />
        </div>
        <div hidden={screen !== "schedule"}>
          <ScheduleScreen now={now} />
        </div>
        <div hidden={screen !== "profile"}>
          <ProfileScreen onOpen={go} onGrades={() => go("grades")} />
        </div>
        <div hidden={screen !== "edit"}>
          <ProfileEditScreen onDone={() => go("profile")} />
        </div>
        <div hidden={screen !== "gpa"}>
          <GpaCalculator />
        </div>
        <div hidden={screen !== "settings"}>
          <SettingsScreen />
        </div>
      </main>

      {/* Bottom navigation */}
      {/* Пока открыта клавиатура — навигация и кнопка QR скрыты, чтобы не
          закрывать поле ввода */}
      <nav
        aria-label="Навигация"
        hidden={keyboardOpen}
        className="fixed inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[480px] border-t border-blk-border/70 bg-[#0f0f12]/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
      >
        <div className="flex items-end px-2">
          <NavButton
            icon={House}
            label="Главная"
            active={screen === "home" || screen === "schedule"}
            onClick={() => go("home")}
          />
          <NavButton
            icon={GraduationCap}
            label="Оценки"
            active={
              screen === "grades" || screen === "gpa" || screen === "subject"
            }
            badge={newGrades}
            onClick={() => go("grades")}
          />
          <div className="flex flex-1 justify-center">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              aria-label="QR-сканер посещаемости"
              className="-mt-6 mb-1.5 flex size-14 items-center justify-center rounded-2xl bg-blk-accent text-[#1a1014] shadow-[0_10px_30px_-8px_color-mix(in_srgb,var(--color-blk-accent)_90%,transparent)] ring-4 ring-blk-bg active:scale-95"
            >
              <ScanQrCode className="size-7" />
            </button>
          </div>
          <NavButton
            icon={BookOpen}
            label="Учёба"
            active={screen === "study"}
            badge={pending}
            onClick={() => go("study")}
          />
          <NavButton
            icon={UserRound}
            label="Профиль"
            active={
              screen === "profile" || screen === "edit" || screen === "settings"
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
  );
}
