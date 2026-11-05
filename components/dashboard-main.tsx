"use client";

import {
  Bell,
  CalendarX2,
  ChartNoAxesColumn,
  CircleUserRound,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  LoaderCircle,
  Search,
  Upload,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { useNow } from "@/components/ui/use-now";
import {
  DAYS,
  daysAgo,
  enrolledStudents,
  formatClock,
  formatShortDate,
  groupsWithoutUpcomingLessons,
  parseTable,
  peopleLabel,
  SCHEDULE_LOOKAHEAD_DAYS,
  workingTeachers,
  type Database,
  type ImportKind,
  type RawRow,
} from "@/lib/data";
import { useDataApi, useDataStatus, useDatabase } from "@/lib/data/provider";
import type { SessionUser } from "@/lib/data/store";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Карточки статистики — считаются по базе. Подпись говорит, что именно
 * считается; строка ниже — из чего складывается число.
 */
// Импорт из Excel — по действию: модалка, чтение .xlsx и шаблон не входят
// в JS первого экрана админки
const ImportModal = dynamic(() =>
  import("@/components/import/import-modal").then((m) => m.ImportModal),
);

function computeStats(db: Database): {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
}[] {
  const students = enrolledStudents(db);
  const active = students.filter((s) => s.status === "Активен").length;
  const activeGroups = db.groups.filter((g) =>
    students.some((s) => s.group === g.id && s.status === "Активен"),
  );
  const teachers = workingTeachers(db);
  const onLeave = teachers.filter((t) => t.status === "В отпуске").length;
  return [
    {
      label: tr("admin.dashboard_main.gruppy_s_obuchayuschimisya"),
      value: activeGroups.length,
      hint: tr("admin.dashboard_main.est_hotya_by_odin_aktivnyy", { count: db.groups.length }),
      icon: ChartNoAxesColumn,
    },
    {
      label: tr("admin.dashboard_main.studenty_v_kontingente"),
      value: students.length,
      hint: tr("admin.dashboard_main.uchatsya_v_akadem_otpuske_bez", { active, value: students.length - active }),
      icon: Users,
    },
    {
      label: tr("admin.dashboard_main.prepodavateli_v_shtate"),
      value: teachers.length,
      hint: tr("admin.dashboard_main.rabotayut_v_otpuske_bez_neaktivnyh", { value: teachers.length - onLeave, onLeave }),
      icon: GraduationCap,
    },
  ];
}

const ACCEPTED_EXTENSIONS = [".xlsx", ".csv"];

const KIND_LABEL: Record<ImportKind, string> = lazyMap(() => ({
  students: tr("admin.students_view.studenty"),
  teachers: tr("admin.teachers_view.prepodavateli"),
}));

type PendingImport = { kind: ImportKind; fileName: string; rows: RawRow[] };

/** Сегодня — «12:45», раньше — «27 сент.». now = null на сервере. */
function activityTime(iso: string, now: Date | null) {
  return now && daysAgo(iso, now) > 0 ? formatShortDate(iso) : formatClock(iso);
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlight(text: string, query: string): ReactNode {
  if (!query) return text;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, "gi"));
  return parts.map((part, i) =>
    part.toLowerCase() === query.toLowerCase() ? (
      <mark key={i} className="rounded bg-blk-accent/25 px-0.5 text-blk-text">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

/**
 * Имя и роль в шапке — из профиля вошедшего (profiles.full_name, role);
 * имени нет — email. В демо (без Supabase) профиля нет.
 */
function useAccountLabel(): { name: string; role: string } {
  const status = useDataStatus();
  const demo = useDataApi().source === "local";
  const user = status.state === "ready" ? status.user : null;
  if (!user) return { name: tr("admin.dashboard_main.administrator"), role: demo ? tr("admin.dashboard_main.demo_rezhim") : "" };
  return {
    name: user.name.trim() || user.email || tr("admin.dashboard_main.administrator"),
    role: ROLE_LABEL[user.role],
  };
}

const ROLE_LABEL: Record<SessionUser["role"], string> = lazyMap(() => ({
  admin: tr("admin.dashboard_main.administrator"),
  teacher: "Преподаватель",
  student: tr("common.verify_view.student"),
  developer: tr("admin.dashboard_main.razrabotchik"),
}));

export function DashboardMain() {
  const db = useDatabase();
  const now = useNow();
  const router = useRouter();
  const account = useAccountLabel();
  const stats = computeStats(db);
  // Время — только в браузере (useNow), иначе разойдётся гидратация
  const scheduleGaps = now ? groupsWithoutUpcomingLessons(db, now) : [];
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  // Лента: в Supabase — audit_log (импорт, приглашения, правки)
  const activity = db.activity;
  const [kind, setKind] = useState<ImportKind>("students");
  // Файл читается — зона загрузки занята
  const [upload, setUpload] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const trimmedQuery = query.trim();
  const normalizedQuery = trimmedQuery.toLowerCase();

  const matchedStudents = normalizedQuery
    ? db.students.filter(
        (s) =>
          (!s.archivedAt && s.name.toLowerCase().includes(normalizedQuery)) ||
          s.group.toLowerCase().includes(normalizedQuery),
      )
    : [];

  const visibleActivity = normalizedQuery
    ? activity.filter((a) => a.text.toLowerCase().includes(normalizedQuery))
    : activity;

  /** Файл → таблица → строки по колонкам шаблона → предпросмотр. */
  async function startUpload(file: File) {
    if (upload) return;
    const name = file.name;
    setUpload(name);
    // Модуль чтения .xlsx — по действию; сбой его загрузки — как сбой чтения
    let SpreadsheetError:
      (typeof import("@/lib/xlsx"))["SpreadsheetError"] | null = null;
    try {
      const xlsx = await import("@/lib/xlsx");
      SpreadsheetError = xlsx.SpreadsheetError;
      const parsed = parseTable(await xlsx.readSpreadsheet(file), kind);
      if (!parsed.ok)
        toast.error(tr("admin.dashboard_main.fayl_ne_podhodit_dlya_importa"), {
          description: parsed.error,
        });
      else setPending({ kind, fileName: name, rows: parsed.rows });
    } catch (e) {
      toast.error(tr("admin.dashboard_main.ne_udalos_prochitat_fayl"), {
        description:
          SpreadsheetError && e instanceof SpreadsheetError
            ? e.message
            : tr("admin.dashboard_main.povrezhden_ili_eto_ne_tablica", { name }),
      });
    } finally {
      setUpload(null);
    }
  }

  function openFileDialog() {
    if (!upload) fileInputRef.current?.click();
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void startUpload(file);
    // Сбрасываем, чтобы повторный выбор того же файла снова вызвал onChange
    e.target.value = "";
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!upload) setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void startUpload(file);
  }

  function handleDropzoneKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openFileDialog();
    }
  }

  const showSuggestions = searchFocused && trimmedQuery.length > 0;

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      {/* Top bar */}
      <header className="flex items-start justify-between gap-6">
        <div className="relative w-full max-w-[520px]">
          <label
            className={`flex items-center gap-3 rounded-xl border bg-[#17171b] px-4 py-3 transition-colors ${
              searchFocused ? "border-blk-accent/60" : "border-blk-border"
            }`}
          >
            <Search className="size-4 text-blk-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onFocus={() => setSearchFocused(true)}
              onBlur={() => setSearchFocused(false)}
              onKeyDown={(e) => e.key === "Escape" && setQuery("")}
              placeholder={tr("admin.dashboard_main.poisk_studentov")}
              className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
            />
            {query && (
              <button
                type="button"
                aria-label={tr("admin.dashboard_main.ochistit_poisk")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setQuery("")}
                className="text-blk-muted hover:text-blk-text"
              >
                <X className="size-4" />
              </button>
            )}
          </label>

          {showSuggestions && (
            <div className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-xl border border-blk-border bg-blk-card shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)]">
              <div className="px-4 pt-3 pb-1 text-xs text-blk-muted">
                {tr("admin.dashboard_main.studenty", { count: matchedStudents.length })}
              </div>
              {matchedStudents.length > 0 ? (
                <ul className="pb-2">
                  {matchedStudents.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() =>
                          router.push(`/students#${encodeURIComponent(s.id)}`)
                        }
                        className="flex w-full items-center justify-between gap-4 px-4 py-2 text-left text-sm hover:bg-[#1c1c21]"
                      >
                        <span>{highlight(s.name, trimmedQuery)}</span>
                        <span className="text-xs text-blk-muted">
                          {highlight(s.group, trimmedQuery)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 pt-1 pb-3 text-sm text-blk-muted">
                  {tr("admin.students_view.studenty_ne_naydeny")}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center gap-5">
          <Link
            href="/notifications"
            aria-label={tr("admin.sidebar.opovescheniya")}
            title={tr("admin.sidebar.opovescheniya")}
            className="text-blk-accent"
          >
            <Bell className="size-5" />
          </Link>
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-full border border-blk-border bg-[#1a1a1e]">
              <CircleUserRound className="size-5 text-[#c9c9cf]" />
            </div>
            <div className="min-w-0 leading-tight">
              <div className="max-w-56 truncate text-sm font-medium">
                {account.name}
              </div>
              <div className="text-xs text-blk-muted">{account.role}</div>
            </div>
          </div>
        </div>
      </header>

      {/* Greeting */}
      <h1 className="mt-4 text-[44px] leading-[1.15] font-semibold tracking-tight wrap-break-word">
        {tr("admin.dashboard_main.dobro_pozhalovat")}
        <br />
        {account.name}
      </h1>

      {/* Stats */}
      <section className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
        {stats.map(({ label, value, hint, icon: Icon }) => (
          <div
            key={label}
            className="relative overflow-hidden rounded-2xl border border-[#2a2a30] bg-linear-to-b from-[#1a1a1f] to-[#121215] px-6 py-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_8px_30px_-12px_color-mix(in_srgb,var(--color-blk-accent)_25%,transparent)]"
          >
            <div className="flex items-center gap-2 text-sm text-[#d4d4da]">
              <Icon className="size-4 text-blk-accent" strokeWidth={2.25} />
              {label}
            </div>
            <div className="mt-2 text-4xl font-medium tracking-tight">
              {value}
            </div>
            <div className="mt-1 text-xs text-blk-muted">{hint}</div>
            <span className="pointer-events-none absolute inset-x-6 bottom-0 h-px bg-linear-to-r from-transparent via-blk-accent/70 to-transparent" />
          </div>
        ))}
      </section>

      {scheduleGaps.length > 0 && (
        <section
          aria-label={tr("admin.dashboard_main.gruppy_bez_raspisaniya")}
          className="mt-5 rounded-2xl border border-amber-300/25 bg-amber-300/5 px-5 py-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-sm font-medium text-amber-300">
              <CalendarX2 className="size-4" />
              {tr("admin.dashboard_main.net_raspisaniya_na_blizhayshie_uchebnyh", { SCHEDULE_LOOKAHEAD_DAYS })}
            </div>
            <Link
              href="/schedule"
              className="text-sm text-blk-accent/90 transition-colors hover:text-blk-accent hover:underline"
            >
              {tr("admin.dashboard_main.otkryt_raspisanie")}
            </Link>
          </div>
          <ul className="mt-2 space-y-1 text-sm text-[#d4d4da]">
            {scheduleGaps.map(({ group, students, next }) => (
              <li key={group}>
                {tr("admin.dashboard_main.u_gruppy")}{" "}
                <span className="font-medium text-blk-text">{group}</span>{" "}{tr("admin.dashboard_main.net_raspisaniya_na_blizhayshie_dni")}
                <span className="text-blk-muted">
                  {" · "}
                  {next
                    ? tr("admin.dashboard_main.blizhayshaya_para", { toLowerCase: DAYS[next.lesson.day].full.toLowerCase() })
                    : tr("admin.dashboard_main.v_raspisanii_net_ni_odnoy")}
                  {" · "}
                  {peopleLabel("students", students)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Data import */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label={tr("admin.dashboard_main.kogo_importiruem")}
          className="flex rounded-xl border border-blk-border bg-blk-card p-1"
        >
          {(Object.keys(KIND_LABEL) as ImportKind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
              className={`rounded-lg px-3 py-1.5 text-sm transition-colors ${
                kind === k
                  ? "bg-[#1f1f24] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                  : "text-blk-muted hover:text-blk-text"
              }`}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() =>
            void import("@/components/import/templates").then((m) =>
              m.downloadTemplate(kind, db),
            )
          }
          className="flex items-center gap-2 rounded-xl border border-blk-border bg-blk-card px-4 py-2 text-sm text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text"
        >
          <Download className="size-4 text-blk-accent" />
          {tr("admin.dashboard_main.skachat_shablon")}
        </button>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_EXTENSIONS.join(",")}
        onChange={handleFileChange}
        className="hidden"
      />
      <div
        role="button"
        tabIndex={upload ? -1 : 0}
        aria-disabled={!!upload}
        aria-label={tr("admin.dashboard_main.zagruzit_fayl_excel_ili_csv")}
        onClick={openFileDialog}
        onKeyDown={handleDropzoneKeyDown}
        onDragEnter={handleDragOver}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={`mt-3 flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-12 text-center transition-all outline-none focus-visible:border-blk-accent ${
          isDragging
            ? "border-blk-accent bg-blk-accent/5 shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-blk-accent)_8%,transparent),0_12px_40px_-12px_color-mix(in_srgb,var(--color-blk-accent)_35%,transparent)]"
            : "border-[#3a3a42] bg-[#141417]"
        } ${upload ? "cursor-default" : "cursor-pointer hover:border-blk-accent/60"}`}
      >
        <h2 className="text-2xl font-medium">{tr("admin.dashboard_main.upravlenie_dannymi")}</h2>

        {upload ? (
          <div className="mt-5 flex items-center gap-2 text-sm text-[#e4e4e9]">
            <FileSpreadsheet className="size-4 shrink-0 text-blk-accent" />
            <span className="truncate">{upload}</span>
            <LoaderCircle className="size-4 animate-spin text-blk-muted" />
            <span className="text-blk-muted">{tr("admin.dashboard_main.chitaem_fayl")}</span>
          </div>
        ) : (
          <>
            <span className="mt-3 flex items-center gap-2 text-sm text-[#e4e4e9]">
              <Upload
                className={`size-4 text-blk-accent transition-transform ${
                  isDragging ? "-translate-y-0.5" : ""
                }`}
              />
              {tr("admin.dashboard_main.massovyy_import_xlsx_csv", { toLowerCase: KIND_LABEL[kind].toLowerCase() })}
            </span>
            <p
              className={`mt-3 text-sm transition-colors ${
                isDragging ? "text-blk-accent" : "text-blk-muted"
              }`}
            >
              {valueLabel(isDragging
                ? tr("admin.dashboard_main.otpustite_fayl_dlya_zagruzki")
                : tr("admin.dashboard_main.peretaschite_fayl_po_shablonu_syuda"))}
            </p>
          </>
        )}
      </div>

      {pending && (
        <ImportModal
          kind={pending.kind}
          fileName={pending.fileName}
          rows={pending.rows}
          onClose={() => setPending(null)}
        />
      )}

      {/* Recent activity */}
      <section className="mt-8">
        <h2 className="flex items-center gap-3 text-xl font-medium">
          <FileText className="size-5 text-blk-accent" />
          {tr("admin.dashboard_main.poslednie_deystviya")}
        </h2>
        {visibleActivity.length > 0 ? (
          <ul className="mt-4 flex flex-col gap-3">
            {visibleActivity.map(({ id, text, at }) => (
              <li
                key={id}
                className="flex items-center justify-between gap-4 text-[15px]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="size-1.5 shrink-0 rounded-full bg-blk-accent" />
                  <span className="truncate">
                    {highlight(text, trimmedQuery)}
                  </span>
                </span>
                <span className="shrink-0 text-sm text-blk-muted tabular-nums">
                  {activityTime(at, now)}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-blk-muted">
            {trimmedQuery
              ? tr("admin.dashboard_main.net_deystviy_po_zaprosu", { trimmedQuery })
              : tr("admin.dashboard_main.deystviy_poka_net")}
          </p>
        )}
      </section>
    </main>
  );
}
