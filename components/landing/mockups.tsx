import {
  ArrowRight,
  Award,
  Bell,
  BookOpen,
  Calculator,
  CalendarDays,
  ChartNoAxesColumn,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileText,
  House,
  ScanQrCode,
  Settings,
  Sparkles,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Chip, Glass, GlassLabel, NeonRim } from "@/components/glass/glass";
import { StatusBadge } from "@/components/glass/status-badge";
import {
  academicStanding,
  computeGpa,
  finalScore,
  letter,
} from "@/lib/data/grading";
import { slots } from "@/lib/data/calendar";
import { valueKey } from "@/lib/i18n/values";
import type { LandingTr } from "./text";
import { WindowTabs } from "./window-tabs";
import s from "./landing.module.css";

/**
 * Макеты экранов: статичная разметка на компонентах стекла с тестовыми данными.
 * Итог и буква считаются теми же функциями, что в кабинетах, поэтому числа на
 * макетах совпадают с правилами платформы. Подписи разделов — ключи кабинетов.
 */

type Tr = { tr: LandingTr };

const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");

function Ava({ name }: { name: string }) {
  return <span className={s.ava}>{initials(name)}</span>;
}

/** Ведомость студента: итог, GPA, кредиты и статус — как в кабинете. */
const STUDENT_GRADES = [
  { subject: 4, credits: 5, rk1: 90, rk2: 92, exam: 91 },
  { subject: 5, credits: 3, rk1: 93, rk2: 94, exam: 95 },
  { subject: 6, credits: 4, rk1: 86, rk2: 90, exam: 88 },
  { subject: 1, credits: 5, rk1: 95, rk2: 95, exam: 100 },
  { subject: 3, credits: 3, rk1: 95, rk2: 95, exam: 95 },
  { subject: 2, credits: 5, rk1: 96, rk2: 98, exam: 100 },
  { subject: 7, credits: 5, rk1: 98, rk2: 99, exam: 99 },
];

const gradeRows = () =>
  STUDENT_GRADES.map((g) => ({ ...g, final: finalScore(g) }));

const studentGpa = () => computeGpa(gradeRows()).toFixed(2);

/**
 * Рамка телефона: пропорции одни на все макеты, высота не от содержимого.
 * app — экран приложения в родном размере (HomeApp), отступов рамки нет.
 */
export function Phone({
  children,
  app = false,
  label,
}: {
  children: ReactNode;
  app?: boolean;
  /** Подпись макета для чтения с экрана */
  label?: string;
}) {
  return (
    <div
      className={s.phone}
      {...(label ? { role: "img", "aria-label": label } : {})}
    >
      <div className={`${s.phoneScreen} ${app ? s.phoneApp : ""}`}>
        <span aria-hidden className={s.phoneNotch} />
        {children}
      </div>
    </div>
  );
}

export function WebWindow({
  children,
  blur = false,
  className = "",
  label,
}: {
  children: ReactNode;
  blur?: boolean;
  className?: string;
  /** Подпись живого окна: внутри него есть элементы управления */
  label?: string;
}) {
  return (
    <Glass
      blur={blur}
      className={`${s.window} ${className}`}
      {...(label ? { role: "group", "aria-label": label } : {})}
    >
      <div aria-hidden className={s.windowBar}>
        <i />
        <i />
        <i />
      </div>
      {children}
    </Glass>
  );
}

/** Плитка Главной: те же классы, что HomeTile в кабинете. */
function HomeTile({
  icon: Icon,
  title,
  hint,
}: {
  icon: LucideIcon;
  title: string;
  hint: string;
}) {
  return (
    <Glass className="g-tile">
      <Icon className="size-6 text-[#eceef5]" strokeWidth={1.7} />
      <span className="flex min-w-0 flex-col gap-px">
        <span className="text-base font-semibold whitespace-nowrap">
          {title}
        </span>
        <span className="text-xs whitespace-nowrap text-[#b4b6c2]">{hint}</span>
      </span>
    </Glass>
  );
}

/** Остров внутреннего экрана: подписи как в кабинете, активного пункта нет. */
function LabeledIsland({ tr }: Tr) {
  const item = (Icon: LucideIcon, label: string) => (
    <span className="g-island-item">
      <Icon className="size-5" strokeWidth={1.6} />
      <span data-island-label>{label}</span>
    </span>
  );
  return (
    <div className={`g-island ${s.island} ${s.islandLabeled}`}>
      {item(House, tr("student.mobile_app.glavnaya"))}
      {item(Bell, tr("landing.mock.nav_notifications"))}
      <span className="g-island-qr">
        <span className="g-island-qr-face">
          <NeonRim />
          <ScanQrCode className="size-6" strokeWidth={2} />
        </span>
        <span data-island-label className="g-island-qr-label">
          QR
        </span>
      </span>
      {item(CreditCard, tr("landing.mock.nav_payment"))}
      {item(Settings, tr("student.screens.nastroyki"))}
    </div>
  );
}

/**
 * Главная студента (HomeHeader, HomeScreen, Island в кабинете): те же классы и
 * размеры на экране 390 px. Рамка макета меньше, поэтому экран целиком
 * масштабирует .homeApp, отдельные элементы не сжимаются.
 */
export function HomeApp({ tr }: Tr) {
  const name = tr("landing.mock.student_name");
  const label: LandingTr = tr;
  return (
    <div className={s.homeApp}>
      <div className="flex h-[54px] items-center gap-3 px-5">
        <span className="g-surface flex size-[52px] shrink-0 items-center justify-center rounded-full text-[19px] font-semibold text-[#eceef5]">
          {initials(name)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-[3px]">
          <span className="text-lg font-semibold tracking-[-0.01em] whitespace-nowrap">
            {name}
          </span>
          <span className="flex items-center gap-2 text-[13px] whitespace-nowrap text-blk-muted">
            {tr("landing.mock.group")}
            <span aria-hidden>·</span>
            <span className="flex items-center gap-[5px] text-(--g-online)">
              <span className="g-online-dot" />
              {tr("common.blink_entry.onlayn")}
            </span>
          </span>
        </span>
        <span
          data-home-gpa
          className={`g-neon-sm ${s.homeGpa} flex h-[52px] w-[68px] shrink-0 flex-col items-center justify-center rounded-[var(--g-radius-tile)] text-(--g-accent-faint)`}
        >
          <span className="text-lg leading-[1.1] font-bold tabular-nums">
            {studentGpa()}
          </span>
          <span className="text-[10px] tracking-[0.1em] text-(--g-accent-soft)">
            GPA
          </span>
        </span>
      </div>
      <div className="flex flex-col gap-4 px-5 pt-4">
        <Glass
          neon
          className="flex min-h-[176px] flex-col gap-3 rounded-[var(--g-radius-hero)] px-[22px] pt-5 pb-[22px]"
        >
          <span className="flex items-center justify-between gap-3">
            <GlassLabel className="whitespace-nowrap">
              {tr("student.screens.sleduyuschaya_para")}
            </GlassLabel>
            <span className="shrink-0 text-xs font-medium text-(--g-accent-soft)">
              {tr("student.screens.cherez_min", { minutes: 25 })}
            </span>
          </span>
          <span className="text-[28px] leading-[1.12] font-bold tracking-[-0.025em]">
            {tr("landing.mock.subject_1")}
          </span>
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Chip>{tr("landing.mock.room", { room: 402 })}</Chip>
            <Chip>
              {tr("student.screens.para", { value: 2 })} · {slots()[1].start}
            </Chip>
            <span className="text-[13px] text-blk-muted">
              {tr("landing.mock.teacher")}
            </span>
          </span>
          <span aria-hidden className="g-bar mt-auto">
            <i style={{ width: "62%" }} />
          </span>
        </Glass>
        <div className="g-saturate grid grid-cols-2 gap-3">
          <span className="g-tile g-neon">
            <NeonRim />
            <Sparkles
              className="size-6 text-(--g-accent-faint)"
              strokeWidth={1.8}
            />
            <span className="flex min-w-0 flex-col gap-px">
              <span className="text-base font-semibold whitespace-nowrap">
                Blink AI
              </span>
              <span className="text-xs whitespace-nowrap text-[#c3c5d0]">
                {tr("common.blink_entry.vash_assistent")}
              </span>
            </span>
          </span>
          <HomeTile
            icon={CalendarDays}
            title={tr("student.mobile_app.raspisanie")}
            hint={`3 ${tr("student.screens.para_sdnya_2")}`}
          />
          <HomeTile
            icon={ChartNoAxesColumn}
            title={tr("student.mobile_app.ocenki")}
            hint={tr("student.screens.zachetka_i_itogi")}
          />
          <HomeTile
            icon={ClipboardCheck}
            title={tr("student.screens.testy")}
            hint={tr("student.screens.posledniy_test", { score: 85 })}
          />
          <HomeTile
            icon={BookOpen}
            title={tr("student.mobile_app.ucheba")}
            hint={tr("landing.mock.tile_study")}
          />
          <HomeTile
            icon={UserRound}
            title={tr("student.mobile_app.profil")}
            hint={tr("student.screens.dannye_i_spravki")}
          />
        </div>
      </div>
      <div className={s.homeIsland}>
        <div className="g-island rounded-[var(--g-radius-island)]">
          <span className="g-island-item g-island-on">
            <House className="size-[23px]" strokeWidth={1.6} />
            <span data-island-label>{tr("student.mobile_app.glavnaya")}</span>
          </span>
          <span className="g-island-item">
            <Bell className="size-[23px]" strokeWidth={1.6} />
            <span data-island-label>
              {tr("common.notification_bell.uvedomleniya")}
            </span>
          </span>
          <span className="g-island-qr">
            <span className="g-island-qr-face">
              <ScanQrCode className="size-[26px]" strokeWidth={2} />
            </span>
            <span data-island-label className="g-island-qr-label">
              QR
            </span>
          </span>
          <span className="g-island-item">
            <CreditCard className="size-[23px]" strokeWidth={1.6} />
            <span data-island-label>{label(valueKey("Оплата"))}</span>
          </span>
          <span className="g-island-item">
            <Settings className="size-[23px]" strokeWidth={1.6} />
            <span data-island-label>{tr("student.screens.nastroyki")}</span>
          </span>
        </div>
      </div>
    </div>
  );
}

/** Веб-кабинет студента: вкладки работают, данные те же, что на телефоне. */
export function StudentWeb({ tr }: Tr) {
  const lessons = [
    { slot: 0, subject: 2, room: 215 },
    { slot: 1, subject: 1, room: 402, next: true },
    { slot: 2, subject: 3, room: 118 },
  ];
  return (
    <div className={s.windowBody}>
      <WindowTabs
        label={tr("landing.hero.window_tabs")}
        tabs={[
          { id: "overview", label: tr("landing.mock.tab_overview") },
          { id: "schedule", label: tr("student.mobile_app.raspisanie") },
          { id: "grades", label: tr("student.mobile_app.ocenki") },
        ]}
      >
        {[
          <div key="overview" className={s.windowStack}>
            <div className={s.kpis}>
              <div className={s.kpi}>
                <GlassLabel className={s.kpiLabel}>GPA</GlassLabel>
                <b>{studentGpa()}</b>
                <span className={s.kpiNote}>{tr("landing.mock.semester")}</span>
              </div>
              <div className={s.kpi}>
                <GlassLabel className={s.kpiLabel}>
                  {tr("landing.mock.tab_attendance")}
                </GlassLabel>
                <b>94%</b>
                <span aria-hidden className="g-bar">
                  <i style={{ width: "94%" }} />
                </span>
              </div>
            </div>
            <div className={s.rows}>
              <GlassLabel>{tr("landing.mock.deadlines")}</GlassLabel>
              <div className={s.row}>
                <span>{tr("landing.mock.deadline_1")}</span>
                <StatusBadge tone="warning">
                  {tr("landing.mock.days_3")}
                </StatusBadge>
              </div>
              <div className={s.row}>
                <span>{tr("landing.mock.deadline_2")}</span>
                <StatusBadge tone="neutral">
                  {tr("landing.mock.days_5")}
                </StatusBadge>
              </div>
            </div>
          </div>,
          <div key="schedule" className={s.windowStack}>
            <GlassLabel>{tr("landing.mock.today")}</GlassLabel>
            <div className={s.slots}>
              {lessons.map((l) => (
                <div
                  key={l.slot}
                  data-next={l.next || undefined}
                  className={s.slot}
                >
                  <span className="tabular-nums">{slots()[l.slot].start}</span>
                  <span>{tr(`landing.mock.subject_${l.subject}`)}</span>
                  <span>{tr("landing.mock.room", { room: l.room })}</span>
                </div>
              ))}
            </div>
          </div>,
          <div key="grades" className={s.windowStack}>
            <div className={s.gpaLine}>
              <GlassLabel>GPA</GlassLabel>
              <b>{studentGpa()}</b>
            </div>
            <div className={s.rows}>
              {gradeRows()
                .filter((g) => g.subject <= 3)
                .map((g) => (
                  <div key={g.subject} className={s.row}>
                    <span>{tr(`landing.mock.subject_${g.subject}`)}</span>
                    <span className={s.gradeScore}>
                      {g.final} <b>{letter(g.final).letter}</b>
                    </span>
                  </div>
                ))}
            </div>
          </div>,
        ]}
      </WindowTabs>
    </div>
  );
}

/**
 * Экран «Оценки» (components/student-mobile/grades-screen.tsx): шапка, карточка
 * GPA со статусом и калькулятором, предметы, остров. Статус — academicStanding(),
 * его текст берётся из словаря значений, как valueLabel() в кабинете.
 */
export function StudentGrades({ tr }: Tr) {
  const rows = gradeRows();
  const standing = academicStanding(rows);
  const value: LandingTr = tr;
  return (
    <>
      <div className={s.gradesHead}>
        <span className={`g-surface ${s.backButton}`}>
          <ChevronLeft className="size-4" />
        </span>
        <span>{tr("student.mobile_app.ocenki")}</span>
      </div>
      <Glass neon className={s.gpaCard}>
        <span className={s.gpaValue}>
          <b>{studentGpa()}</b>
          <span>GPA</span>
        </span>
        <span className={s.gpaStatus}>
          {standing && (
            <span className={s.standing}>
              <Award className="size-3.5 shrink-0" />
              {value(valueKey(standing.label))}
            </span>
          )}
          <span>
            {tr("student.grades_screen.kreditov_predmetov", {
              credits: rows.reduce((sum, r) => sum + r.credits, 0),
              count: rows.length,
            })}
          </span>
        </span>
        <span className={s.calculator}>
          <Calculator className="size-4" />
          {tr("student.grades_screen.kalkulyator")}
        </span>
      </Glass>
      <div className={s.gradeList}>
        {rows.map((g) => (
          <Glass key={g.subject} className={s.gradeRow}>
            <span className="min-w-0 flex-1">
              <span className={s.gradeName}>
                {tr(`landing.mock.subject_${g.subject}`)}
              </span>
              <span className={s.gradeParts}>
                {tr("common.blink_screen.rk1_rk2_ekzamen", {
                  value: g.rk1,
                  value2: g.rk2,
                  value3: g.exam,
                })}
              </span>
            </span>
            <span className={s.gradeScore}>
              {g.final} <b>{letter(g.final).letter}</b>
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-blk-muted" />
          </Glass>
        ))}
      </div>
      <span aria-hidden className={s.phoneFade} />
      <LabeledIsland tr={tr} />
    </>
  );
}

const JOURNAL = [
  { name: 1, rk1: 88, rk2: 92, exam: 90 },
  { name: 2, rk1: 95, rk2: 96, exam: 97 },
  { name: 3, rk1: 76, rk2: 84, exam: null },
  { name: 4, rk1: 81, rk2: 79, exam: 85 },
] as const;

/** Ведомость преподавателя: у строки без экзамена — подсказка. */
export function TeacherGradebook({ tr }: Tr) {
  return (
    <div className={s.windowBody}>
      <div className={s.tableHead}>
        <span className="font-semibold">{tr("landing.mock.subject_1")}</span>
        <Chip>{tr("landing.mock.group")}</Chip>
      </div>
      <div className={s.tableScroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>{tr("landing.mock.col_student")}</th>
              <th>{tr("landing.mock.col_rk1")}</th>
              <th>{tr("landing.mock.col_rk2")}</th>
              <th>{tr("landing.mock.col_exam")}</th>
              <th>{tr("landing.mock.col_final")}</th>
              <th>{tr("landing.mock.col_letter")}</th>
            </tr>
          </thead>
          <tbody>
            {JOURNAL.map((r) => {
              const final =
                r.exam === null
                  ? null
                  : finalScore({ rk1: r.rk1, rk2: r.rk2, exam: r.exam });
              return (
                <tr key={r.name}>
                  <td>{tr(`landing.mock.student_${r.name}`)}</td>
                  <td>{r.rk1}</td>
                  <td>{r.rk2}</td>
                  <td>{r.exam ?? "—"}</td>
                  <td>{final ?? "—"}</td>
                  <td>{final === null ? "—" : letter(final).letter}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <GradeHint tr={tr} />
    </div>
  );
}

export function GradeHint({ tr }: Tr) {
  return (
    <div className={s.hint}>
      <span>{tr("landing.mock.period_avg", { score: 86 })}</span>
      <span className={s.hintApply}>{tr("landing.mock.apply")}</span>
    </div>
  );
}

/** Дисциплина по дням и парам, 0 — пары нет */
const WEEK = [
  [1, 0, 2],
  [3, 1, 0],
  [0, 2, 1],
  [2, 0, 3],
  [1, 3, 0],
];

/** Расписание админа: конфликт аудитории подсвечен. */
export function AdminSchedule({ tr }: Tr) {
  return (
    <div className={s.windowBody}>
      <div className={s.tableHead}>
        <span className="font-semibold">
          {tr("student.mobile_app.raspisanie")}
        </span>
        <Chip>{tr("landing.mock.group")}</Chip>
      </div>
      <div className={s.week}>
        {WEEK.map((day, d) => (
          <div key={d} className={s.weekDay}>
            <span>{tr(`landing.mock.day_${d + 1}`)}</span>
            {day.map((subject, slot) =>
              subject ? (
                <i
                  key={slot}
                  className={d === 2 && slot === 1 ? s.weekConflict : undefined}
                >
                  {tr(`landing.mock.subject_${subject}`)}
                </i>
              ) : (
                <i key={slot} className={s.weekEmpty} />
              ),
            )}
          </div>
        ))}
      </div>
      <StatusBadge tone="danger" className={s.conflict}>
        <TriangleAlert className="size-3.5 shrink-0" />
        <span className="truncate">{tr("landing.mock.conflict")}</span>
      </StatusBadge>
    </div>
  );
}

export function BlinkMock({ tr }: Tr) {
  return (
    <div className={s.chat}>
      <span className={s.chatMine}>{tr("landing.mock.blink_q")}</span>
      <span className={s.chatBlink}>
        <Sparkles className="size-4 shrink-0 text-(--g-accent-soft)" />
        {tr("landing.mock.blink_a")}
      </span>
    </div>
  );
}

export function AiMock({ tr }: Tr) {
  return (
    <div className={s.flow}>
      <Chip>
        <FileText className="size-3.5" />
        {tr("landing.mock.ai_file")}
      </Chip>
      <ArrowRight aria-hidden className="size-4 shrink-0 text-blk-muted" />
      <div className={s.draft}>
        <GlassLabel>{tr("landing.mock.ai_draft")}</GlassLabel>
        <span>1. {tr("landing.mock.ai_q1")}</span>
        <span>2. {tr("landing.mock.ai_q2")}</span>
        <span className={s.hintApply}>{tr("landing.mock.ai_publish")}</span>
      </div>
    </div>
  );
}

/**
 * Рисунок в духе QR, код не читается: настоящий QR на лендинге увёл бы
 * посетителя с камерой на страницу отметки.
 */
function QrArt({ className = "" }: { className?: string }) {
  const size = 21;
  const finder = (x: number, y: number) =>
    `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
  const inFinder = (x: number, y: number) =>
    (x < 8 && y < 8) || (x > 12 && y < 8) || (x < 8 && y > 12);
  let cells = "";
  let state = 0x2f5a;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      state = ((state << 1) ^ (state & 0x4000 ? 0x4599 : 0)) & 0x7fff;
      if (state & 1 && !inFinder(x, y)) cells += `M${x} ${y}h1v1h-1z`;
    }
  return (
    <svg
      aria-hidden
      viewBox={`-1 -1 ${size + 2} ${size + 2}`}
      className={`${s.qr} ${className}`}
    >
      <path
        fillRule="evenodd"
        d={`${finder(0, 0)}${finder(14, 0)}${finder(0, 14)}${cells}`}
      />
    </svg>
  );
}

export function QrMock({ tr }: Tr) {
  return (
    <div className={s.qrMock}>
      <QrArt />
      <div className={s.qrList}>
        <GlassLabel>{tr("landing.mock.qr_marked", { n: 18, m: 24 })}</GlassLabel>
        {[1, 2, 4].map((n, i) => (
          <span key={n} className={s.qrRow}>
            <Ava name={tr(`landing.mock.student_${n}`)} />
            <span className="min-w-0 flex-1 truncate">
              {tr(`landing.mock.student_${n}`)}
            </span>
            <span className="text-[13px] text-blk-muted tabular-nums">
              10:0{2 - i}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function CertMock({ tr }: Tr) {
  return (
    <div className={s.cert}>
      <span className="min-w-0">
        <span className={s.tileTitle}>{tr("landing.mock.cert_no")}</span>
        <StatusBadge tone="success" dot className="mt-2">
          {tr("landing.mock.cert_valid")}
        </StatusBadge>
      </span>
      <QrArt className={s.qrSmall} />
    </div>
  );
}

export function PayMock({ tr }: Tr) {
  return (
    <div className={s.pay}>
      <div className={s.payLine}>
        <span>
          <GlassLabel>{tr("landing.mock.pay_paid")}</GlassLabel>
          <b>400 000 ₸</b>
        </span>
        <span>
          <GlassLabel>{tr("landing.mock.pay_left")}</GlassLabel>
          <b>200 000 ₸</b>
        </span>
      </div>
      <div className={s.row}>
        <span>200 000 ₸</span>
        <StatusBadge tone="success">
          {tr("landing.mock.pay_confirmed")}
        </StatusBadge>
      </div>
      <div className={s.row}>
        <span>100 000 ₸</span>
        <StatusBadge tone="warning">
          {tr("landing.mock.pay_pending")}
        </StatusBadge>
      </div>
    </div>
  );
}
