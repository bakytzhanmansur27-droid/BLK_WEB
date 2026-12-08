"use client";

import { TestKindBadge } from "@/components/ui/test-kind-badge";
import {
  BookOpen,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronRight,
  ClipboardCheck,
  Pencil,
  Settings,
  CircleCheck,
  ExternalLink,
  FileBadge,
  Brain,
  Headphones,
  Wallet,
  ListChecks,
  LogOut,
  Play,
  Timer,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import {
  DAYS,
  findNextLesson,
  fundingText,
  formatRoom,
  slots,
  weekdayIndex,
} from "@/lib/data";
import {
  studentTestResults,
  useCurrentStudent,
  useStudentId,
} from "@/components/student/data";
import { useDatabase } from "@/lib/data/provider";
import { IdCard } from "@/components/student/id-card";
import { Avatar } from "@/components/ui/avatar";
import { BlinkTile } from "@/components/blink/blink-entry";
import { Chip, Glass, GlassLabel, GlassSkeleton } from "@/components/glass/glass";
import { GPA_PENDING } from "@/components/student/subject-progress";
import { useSignOut } from "@/components/ui/use-sign-out";
import { WeekScheduleDays } from "@/components/ui/week-schedule";
import {
  StudentSchedule,
  type ScheduleOpen,
} from "@/components/exams/student-schedule";
import dynamic from "next/dynamic";
import type { Exam } from "@/lib/exams/exams";
import {
  formatTimer,
  type TestSession,
} from "@/components/student/use-test-session";
import { pluralForm, tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

function dayLabel(daysAhead: number, day: number) {
  if (daysAhead === 0) return valueLabel("Сегодня");
  if (daysAhead === 1) return tr("student.screens.zavtra");
  return DAYS[day].full;
}

const clockMinutes = (clock: string) => {
  const [h, m] = clock.split(":").map(Number);
  return h * 60 + m;
};

/** Минут ожидания, за которые заполняется полоска «Следующая пара». */
const COUNTDOWN_MIN = 90;

/** Подпись справа и заполнение полоски (%): идёт пара — сколько прошло, сегодня — обратный отсчёт. */
function lessonTiming(
  next: NonNullable<ReturnType<typeof findNextLesson>>,
  now: Date,
) {
  const slot = slots()[next.lesson.slot];
  const start = clockMinutes(slot.start);
  const nowMin = now.getHours() * 60 + now.getMinutes();
  if (next.live) {
    const length = clockMinutes(slot.end) - start;
    return {
      label: tr("common.course_assignment_card.do", { deadline: slot.end }),
      progress: ((nowMin - start) / length) * 100,
    };
  }
  if (next.daysAhead > 0)
    return { label: dayLabel(next.daysAhead, next.lesson.day), progress: 0 };
  const left = start - nowMin;
  return {
    label:
      left >= 60
        ? tr("student.screens.cherez_ch", {
            hours: Math.floor(left / 60),
            minutes: left % 60,
          })
        : tr("student.screens.cherez_min", { minutes: left }),
    progress: Math.max(0, (1 - left / COUNTDOWN_MIN) * 100),
  };
}

// ─── Главная ────────────────────────────────────────────────────────────────

/** Большая карточка: следующая или идущая пара; пока время неизвестно — каркас. */
function NextLessonCard({ now }: { now: Date | null }) {
  const { lessons } = useCurrentStudent();
  const next = now ? findNextLesson(lessons, now) : null;
  const timing = now && next ? lessonTiming(next, now) : null;

  return (
    <Glass
      as="section"
      neon
      blur
      className="flex min-h-[176px] flex-col gap-3 rounded-[var(--g-radius-hero)] px-[22px] pt-5 pb-[22px]"
    >
      {!now ? (
        <>
          <GlassSkeleton className="h-4 w-2/5" />
          <GlassSkeleton className="h-16 w-4/5" />
          <GlassSkeleton className="h-8 w-3/5" />
        </>
      ) : next && timing ? (
        <>
          <div className="flex items-center justify-between gap-3">
            <GlassLabel className="min-w-0 truncate">
              {valueLabel(
                next.live
                  ? tr("student.overview_tab.seychas_idet")
                  : tr("student.screens.sleduyuschaya_para"),
              )}
            </GlassLabel>
            <span className="shrink-0 text-xs font-medium text-(--g-accent-soft)">
              {timing.label}
            </span>
          </div>
          <h2 className="line-clamp-3 text-[28px] leading-[1.12] font-bold tracking-[-0.025em] wrap-break-word">
            {next.lesson.subject}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <Chip>{formatRoom(next.lesson.room)}</Chip>
            <Chip>
              {tr("student.screens.para", { value: next.lesson.slot + 1 })} ·{" "}
              {slots()[next.lesson.slot].start}
            </Chip>
            <span className="min-w-0 truncate text-[13px] text-blk-muted">
              {next.lesson.teacher}
            </span>
          </div>
          <div className="g-bar mt-auto" aria-hidden>
            <i style={{ width: `${timing.progress}%` }} />
          </div>
        </>
      ) : (
        <>
          <GlassLabel>{tr("student.screens.sleduyuschaya_para")}</GlassLabel>
          <p className="my-auto text-lg font-semibold">
            {tr("student.screens.na_etoy_nedele_par_bolshe")}
          </p>
        </>
      )}
    </Glass>
  );
}

/** Карточка раздела в сетке Главной. */
function HomeTile({
  icon: Icon,
  title,
  hint,
  danger = false,
  open,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  /** Вторая строка; null — время ещё неизвестно: каркас того же размера */
  hint: string | null;
  danger?: boolean;
  open: string;
  onClick: () => void;
}) {
  return (
    <Glass
      as="button"
      type="button"
      danger={danger}
      data-open={open}
      onClick={onClick}
      className="g-tile g-pressable"
    >
      <Icon className="size-6 text-[#eceef5]" strokeWidth={1.7} aria-hidden />
      <span className="flex min-w-0 flex-col gap-px">
        <span className="truncate text-base font-semibold">{title}</span>
        {hint === null ? (
          <GlassSkeleton className="my-0.5 h-3 w-3/4" />
        ) : (
          <span
            className={`truncate text-xs ${danger ? "g-tile-danger" : "text-[#b4b6c2]"}`}
          >
            {hint}
          </span>
        )}
      </span>
    </Glass>
  );
}

/** Идущий или доступный тест: на Главной нельзя пропустить. */
function ActiveTestRow({
  session,
  onTest,
}: {
  session: TestSession;
  onTest: () => void;
}) {
  if (!session.test) return null;
  return (
    <Glass
      as="button"
      type="button"
      onClick={onTest}
      disabled={session.resuming}
      className="g-pressable flex w-full items-center gap-3 rounded-[var(--g-radius-tile)] px-4 py-3 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-(--g-accent-soft)">
          {valueLabel(
            session.status === "running"
              ? tr("student.screens.prodolzhit_test")
              : tr("student.screens.aktivnyy_test"),
          )}{" "}
          · {session.test.subject}
        </span>
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold">
            {session.test.title}
          </span>
          <TestKindBadge kind={session.test.kind} className="text-sm" />
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 py-2 text-sm font-semibold text-(--g-accent-soft)">
        {session.resuming ? (
          <>
            <Timer className="size-3.5" />
            <span className="h-4 w-10 animate-pulse rounded bg-blk-accent/20" />
          </>
        ) : session.status === "running" ? (
          <>
            <Timer className="size-3.5" />
            <span className="tabular-nums">
              {formatTimer(session.remainingSec)}
            </span>
          </>
        ) : (
          <>
            <Play className="size-3.5" />
            {tr("common.blink_screen.min", { minutes: session.test.minutes })}
          </>
        )}
      </span>
    </Glass>
  );
}

export function HomeScreen({
  now,
  session,
  markedAt,
  overdue,
  pending,
  newGrades,
  passed,
  onTest,
  onTests,
  onSchedule,
  onGrades,
  onStudy,
  onProfile,
  preloadBlink,
}: {
  now: Date | null;
  session: TestSession;
  markedAt: string | null;
  /** Просроченных заданий */
  overdue: number;
  /** Несданных заданий */
  pending: number;
  newGrades: number;
  /** Сданных тестов */
  passed: number;
  onTest: () => void;
  onTests: () => void;
  onSchedule: () => void;
  onGrades: () => void;
  onStudy: () => void;
  onProfile: () => void;
  /** Код экрана Blink — заранее, пока карточка на экране */
  preloadBlink: () => Promise<unknown>;
}) {
  const { lessons } = useCurrentStudent();
  const today = now
    ? lessons.filter((l) => l.day === weekdayIndex(now)).length
    : null;
  const finished = session.status === "finished";

  return (
    <div className="flex flex-col gap-4">
      <NextLessonCard now={now} />

      {/* Отметка после скана (сам сканер — в центре острова) */}
      {markedAt && (
        <div className="flex items-center gap-3 rounded-[var(--g-radius-tile)] border border-emerald-400/25 bg-emerald-400/10 px-4 py-3 text-emerald-300">
          <CircleCheck className="size-5 shrink-0" />
          <div className="text-sm">
            <span className="font-semibold">
              {tr("student.screens.vy_otmecheny_na_pare")}
            </span>
            <span className="opacity-80"> · {markedAt}</span>
          </div>
        </div>
      )}

      {/* Тест идёт или доступен; завершённый — в карточке «Тесты» */}
      {!finished && <ActiveTestRow session={session} onTest={onTest} />}

      <div className="g-saturate grid grid-cols-2 gap-3">
        <BlinkTile preload={preloadBlink} />
        <HomeTile
          icon={CalendarDays}
          open="schedule"
          title={tr("student.mobile_app.raspisanie")}
          hint={
            today === null
              ? null
              : today === 0
                ? tr("student.screens.segodnya_par_net")
                : `${today} ${pluralForm(
                    today,
                    tr("student.screens.para_sdnya_1"),
                    tr("student.screens.para_sdnya_2"),
                    tr("student.screens.para_sdnya_5"),
                  )}`
          }
          onClick={onSchedule}
        />
        <HomeTile
          icon={ChartNoAxesColumn}
          open="grades"
          title={tr("student.mobile_app.ocenki")}
          hint={
            newGrades > 0
              ? tr("student.screens.novyh_ocenok", { count: newGrades })
              : tr("student.screens.zachetka_i_itogi")
          }
          onClick={onGrades}
        />
        <HomeTile
          icon={ClipboardCheck}
          open="tests"
          title={tr("student.screens.testy")}
          hint={
            session.test && finished && session.result
              ? tr("student.screens.posledniy_test", {
                  score: session.result.score,
                })
              : session.status === "running"
                ? tr("student.screens.idet_test")
                : session.test && !finished
                  ? tr("student.screens.est_test")
                  : passed > 0
                    ? tr("student.screens.testy_sdano_n", { count: passed })
                    : tr("student.screens.testov_net")
          }
          onClick={session.test ? onTest : onTests}
        />
        <HomeTile
          icon={BookOpen}
          open="study"
          title={tr("student.mobile_app.ucheba")}
          danger={overdue > 0}
          hint={
            overdue > 0
              ? tr("student.screens.prosrocheno_n", { count: overdue })
              : pending > 0
                ? tr("student.screens.ne_sdano_n", { count: pending })
                : tr("student.screens.vse_sdano")
          }
          onClick={onStudy}
        />
        <HomeTile
          icon={UserRound}
          open="profile"
          title={tr("student.mobile_app.profil")}
          hint={tr("student.screens.dannye_i_spravki")}
          onClick={onProfile}
        />
      </div>
    </div>
  );
}

/** «Расписание»: Занятия | Экзамены | ИГА; «Подготовиться» — экран экзамена. */
// ИУП (перенесён из «Учёбы») — при первом открытии вкладки
const StudyPlanScreen = dynamic(
  () => import("./study-plan-screen").then((m) => m.StudyPlanScreen),
  { ssr: false },
);

export function ScheduleScreen({
  now,
  onPrepare,
  open,
}: {
  now: Date | null;
  onPrepare: (exam: Exam) => void;
  /** Открыть вкладку (старая ссылка #plan — ИУП) */
  open?: ScheduleOpen | null;
}) {
  const { lessons } = useCurrentStudent();
  return (
    <StudentSchedule
      idPrefix="m-schedule"
      now={now}
      onPrepare={onPrepare}
      open={open}
      plan={<StudyPlanScreen />}
      lessons={
        <WeekScheduleDays
          lessons={lessons}
          now={now}
          secondary={(l) => l.teacher}
        />
      }
    />
  );
}

// ─── Профиль ────────────────────────────────────────────────────────────────

export type ProfileSection =
  | "edit"
  | "settings"
  | "certificates"
  | "payment"
  | "memory";

export function ProfileScreen({
  onOpen,
  onGrades,
  onTests,
  onSupport,
}: {
  onOpen: (section: ProfileSection) => void;
  /** GPA и посещаемость — подробно в «Оценках» */
  onGrades: () => void;
  /** «Мои тесты» */
  onTests: () => void;
  /** Окно обращения в поддержку */
  onSupport: () => void;
}) {
  const { signOut, pending: signingOut } = useSignOut();
  const { student, groupLine, gpa, credits, attendance } = useCurrentStudent();
  const db = useDatabase();
  const studentId = useStudentId();
  const testCount = studentTestResults(db, studentId).reduce(
    (n, g) => n + g.tests.length,
    0,
  );

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        data-open="edit"
        onClick={() => onOpen("edit")}
        className="flex items-center gap-3 rounded-2xl bg-blk-card p-3.5 text-left"
      >
        <Avatar seed={student.id} name={student.name} glass />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            {student.name}
          </div>
          <div className="truncate text-sm text-blk-muted">
            {tr("common.avatar_cropper.foto_profilya")}
          </div>
        </div>
        <span className="flex items-center gap-1 text-sm text-blk-accent">
          <Pencil className="size-3.5" />
          {tr("student.screens.izmenit")}
        </span>
      </button>

      <IdCard large />

      <div className="grid grid-cols-3 gap-2">
        {[
          { label: "GPA", value: gpa === null ? "—" : gpa.toFixed(2) },
          {
            label: tr("student.screens.poseschaemost"),
            value: attendance.total ? `${attendance.percent}%` : "—",
          },
          {
            label: tr("student.screens.kreditov"),
            value: credits,
          },
        ].map((s) => (
          <button
            key={s.label}
            type="button"
            onClick={onGrades}
            className="rounded-2xl bg-blk-card px-2 py-3 text-center active:bg-(--blk-surface)"
          >
            <div className="text-lg font-semibold">{s.value}</div>
            <div className="text-sm text-blk-muted">{s.label}</div>
          </button>
        ))}
      </div>

      <button
        type="button"
        data-open="tests-list"
        onClick={onTests}
        className="flex items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left active:bg-(--blk-surface)"
      >
        <ListChecks className="size-4 shrink-0 text-blk-accent" />
        <span className="flex-1 text-sm">{tr("student.screens.moi_testy")}</span>
        <span className="text-lg font-semibold tabular-nums">{testCount}</span>
        <span className="text-sm text-blk-muted">{tr("student.screens.sdano")}</span>
        <ChevronRight className="size-4 text-blk-muted" />
      </button>

      {gpa === null && (
        <p className="-mt-2 px-1 text-center text-sm text-blk-muted">
          GPA {valueLabel(GPA_PENDING())}
        </p>
      )}

      <div className="divide-y divide-blk-border rounded-2xl bg-blk-card">
        <button
          type="button"
          data-open="certificates"
          onClick={() => onOpen("certificates")}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <FileBadge className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("common.value.1gy7cqr")}</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        <button
          type="button"
          data-open="memory"
          onClick={() => onOpen("memory")}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Brain className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("common.blink_memory.title")}</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        <button
          type="button"
          data-open="support"
          onClick={onSupport}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Headphones className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("student.mobile_app.podderzhka")}</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        {student.funding === "Платное" && (
          <button
            type="button"
            onClick={() => onOpen("payment")}
            className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
          >
            <Wallet className="size-4 text-blk-accent" />
            <span className="flex-1">{tr("student.screens.oplata_obucheniya")}</span>
            <ChevronRight className="size-4 text-blk-muted" />
          </button>
        )}
        <button
          type="button"
          onClick={() => onOpen("settings")}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Settings className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("student.screens.nastroyki")}</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
      </div>

      <div className="flex flex-col gap-2">
        <div className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
          <div className="text-[#e4e4e9]">{groupLine}</div>
          <div className="mt-0.5">
            {tr("student.screens.osnova_obucheniya")}{" "}
            <span className={student.funding ? "text-[#e4e4e9]" : ""}>
              {fundingText(student.funding)}
            </span>
          </div>
          <div data-selectable className="mt-0.5 truncate">{student.email}</div>
        </div>
        <Link
          href="/student"
          className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm"
        >
          {tr("student.screens.polnaya_versiya_kabineta")}
          <ExternalLink className="size-4 text-blk-muted" />
        </Link>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm text-[#ff8fae] disabled:opacity-80"
        >
          {tr("common.maintenance_screen.vyyti")}
          <LogOut className="size-4" />
        </button>
      </div>
    </div>
  );
}
