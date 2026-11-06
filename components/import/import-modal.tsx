"use client";

import { GlassTable } from "@/components/glass/table";
import {
  CircleCheck,
  CircleX,
  Download,
  FileSpreadsheet,
  FolderPlus,
  LoaderCircle,
  MailCheck,
  MailWarning,
} from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  COURSES,
  groupsToCreate,
  inviteText,
  peopleLabel,
  PREVIEW_COLUMNS,
  studentImportPlan,
  validateImport,
  type ImportKind,
  type ImportReport,
  type NewGroup,
  type NewGroupOptions,
  type RawRow,
  type ValidatedRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { downloadErrors } from "./templates";
import { pluralForm, tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Filter = "all" | "errors";

/** «1 строку», «3 строки», «25 строк». */
export function rowsLabel(n: number) {
  return `${n} ${pluralForm(n, tr("admin.import_modal.stroku"), tr("admin.import_modal.stroki"), tr("admin.import_modal.strok"))}`;
}

/**
 * Импорт из файла: предпросмотр с проверкой каждой строки → запись и
 * приглашения → отчёт (добавлено / пропущено / причины). Студенты: группы,
 * которых нет в системе, создаются вместе с ними (блок «Новые группы»).
 */
export function ImportModal({
  kind,
  fileName,
  rows,
  onClose,
}: {
  kind: ImportKind;
  fileName: string;
  rows: RawRow[];
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const [importing, setImporting] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [createGroups, setCreateGroups] = useState(true);
  const [courses, setCourses] = useState<Record<string, number>>({});
  const groupOptions: NewGroupOptions = { create: createGroups, courses };

  // Проверка по текущим данным; сервер повторит её перед записью
  const plan =
    !report && kind === "students"
      ? studentImportPlan(db, rows, groupOptions)
      : null;
  const checked = report ? [] : (plan?.rows ?? validateImport(db, kind, rows));
  const ready = checked.filter((r) => r.input).length;
  const creating = plan && createGroups ? groupsToCreate(plan) : [];
  const who = kind === "students" ? tr("common.admin_import.studentov") : tr("common.admin_import.prepodavateley");

  async function runImport() {
    setImporting(true);
    try {
      const result = await api.importPeople(
        kind,
        rows,
        kind === "students" ? groupOptions : undefined,
      );
      setReport(result);
      const groups = result.groups?.length ?? 0;
      toast.success(tr("admin.import_modal.import_zavershen"), {
        description: tr("admin.import_modal.dobavleno", { peopleLabel: peopleLabel(kind, result.added.length), value: groups ? tr("admin.import_modal.novyh_grupp", { groups }) : "", value2: result.skipped.length ? tr("admin.import_modal.propuscheno", { count: result.skipped.length }) : "" }),
      });
    } catch (e) {
      toastDataError(e, tr("admin.import_modal.import_ne_vypolnen"));
    } finally {
      setImporting(false);
    }
  }

  return (
    <Modal
      title={report ? tr("admin.import_modal.itogi_importa") : tr("admin.import_modal.import", { who: valueLabel(who) })}
      size="lg"
      closeOnBackdrop={false}
      onClose={importing ? () => {} : onClose}
    >
      {report ? (
        <ImportResult report={report} onClose={onClose} />
      ) : (
        <>
          <RowsPreview
            fileName={fileName}
            checked={checked}
            columns={PREVIEW_COLUMNS[kind]}
          >
            {plan && plan.newGroups.length > 0 && (
              <NewGroupsBlock
                groups={plan.newGroups}
                creating={creating.length}
                enabled={createGroups}
                onEnabledChange={setCreateGroups}
                courses={courses}
                onCourseChange={(key, course) =>
                  setCourses((c) => {
                    const next = { ...c };
                    if (course === null) delete next[key];
                    else next[key] = course;
                    return next;
                  })
                }
              />
            )}
          </RowsPreview>

          <p className="mx-6 mt-3 text-xs text-blk-muted">
            {tr("admin.import_modal.kazhdomu_dobavlennomu_pridet_pismo_prigl")}
          </p>

          <div className="mt-5 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={importing}
              className={`${secondaryButtonClass} disabled:opacity-50`}
            >
              {tr("common.modal.otmena")}
            </button>
            <button
              type="button"
              onClick={runImport}
              disabled={importing || ready === 0}
              className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {importing && <LoaderCircle className="size-4 animate-spin" />}
              {importing
                ? tr("admin.import_modal.import_i_rassylka_priglasheniy")
                : creating.length
                  ? tr("admin.import_modal.sozdat_i_importirovat", { peopleLabel: peopleLabel("groups", creating.length), rowsLabel: rowsLabel(ready) })
                  : tr("admin.import_modal.importirovat", { rowsLabel: rowsLabel(ready) })}
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

/**
 * Группы из файла, которых нет в системе: код, курс (из колонки «Курс»
 * или выбор здесь), сколько студентов попадёт. Выключено — строки с ними
 * пропускаются.
 */
function NewGroupsBlock({
  groups,
  creating,
  enabled,
  onEnabledChange,
  courses,
  onCourseChange,
}: {
  groups: NewGroup[];
  creating: number;
  enabled: boolean;
  onEnabledChange: (v: boolean) => void;
  courses: Record<string, number>;
  onCourseChange: (key: string, course: number | null) => void;
}) {
  const needCourse = groups.filter(
    (g) => !g.fromFile && g.fileCourses.length === 0,
  );
  const missing = needCourse.filter((g) => courses[g.key] === undefined);
  const smallSelect =
    "rounded-lg border border-blk-border bg-(--blk-surface-2) px-2 py-1 text-xs text-blk-text outline-none focus:border-blk-accent/60 disabled:opacity-50";

  return (
    <section className="mx-6 mt-3 rounded-xl border border-blk-accent/30 bg-blk-accent/[0.05] px-3.5 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <span className="flex items-center gap-1.5 font-medium text-blk-text">
          <FolderPlus className="size-4 text-blk-accent" />
          {tr("admin.import_modal.budut_sozdany_novye_gruppy", { creating })}
        </span>
        <label className="flex cursor-pointer items-center gap-2 text-xs text-[#e4e4e9]">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onEnabledChange(e.target.checked)}
            className="size-4 accent-[var(--color-blk-accent)]"
          />
          {tr("admin.import_modal.sozdat_gruppy_kotoryh_net_v")}
        </label>
      </div>

      {enabled ? (
        <>
          <ul className="mt-2.5 flex max-h-40 flex-wrap gap-2 overflow-auto">
            {groups.map((g) => (
              <li
                key={g.key}
                className={`flex items-center gap-2 rounded-lg border bg-(--blk-surface) px-2.5 py-1.5 text-xs ${
                  g.fileCourses.length > 1
                    ? "border-[#ff5c8a]/40"
                    : "border-blk-border"
                }`}
              >
                <span className="font-medium text-blk-text">{g.id}</span>
                {g.fileCourses.length > 1 ? (
                  <span className="text-[#ff8fae]">
                    {tr("admin.import_modal.raznye_kursy", { join: g.fileCourses.join(", ") })}
                  </span>
                ) : g.fromFile ? (
                  <span className="text-blk-muted">{tr("admin.import_modal.kurs", { course: g.course })}</span>
                ) : (
                  <select
                    aria-label={tr("admin.import_modal.kurs_gruppy", { id: g.id })}
                    value={courses[g.key] ?? ""}
                    onChange={(e) =>
                      onCourseChange(
                        g.key,
                        e.target.value ? Number(e.target.value) : null,
                      )
                    }
                    className={smallSelect}
                  >
                    <option value="">{tr("admin.import_modal.kurs_2")}</option>
                    {COURSES.map((c) => (
                      <option key={c} value={c}>
                        {tr("admin.student_modal.kurs", { c })}
                      </option>
                    ))}
                  </select>
                )}
                <span className="text-blk-muted">
                  · {peopleLabel("students", g.students)}
                </span>
              </li>
            ))}
          </ul>
          {needCourse.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
              <span
                className={missing.length ? "text-amber-300" : "text-blk-muted"}
              >
                {missing.length
                  ? tr("admin.import_modal.v_fayle_ne_ukazan_kurs", { peopleLabel: peopleLabel("groups", missing.length) })
                  : tr("admin.import_modal.kurs_vybran_dlya_vseh_grupp")}
              </span>
              <select
                aria-label={tr("admin.import_modal.kurs_dlya_vseh_grupp_bez")}
                value=""
                onChange={(e) => {
                  const course = Number(e.target.value);
                  if (course)
                    for (const g of needCourse) onCourseChange(g.key, course);
                }}
                className={smallSelect}
              >
                <option value="">{tr("admin.import_modal.vsem_bez_kursa")}</option>
                {COURSES.map((c) => (
                  <option key={c} value={c}>
                    {tr("admin.student_modal.kurs", { c })}
                  </option>
                ))}
              </select>
            </div>
          )}
        </>
      ) : (
        <p className="mt-2 text-xs text-blk-muted">
          {tr("admin.import_modal.net_v_sisteme_stroki_s", { join: groups.map((g) => g.id).join(", ") })}
        </p>
      )}
    </section>
  );
}

/**
 * Предпросмотр строк файла: фильтр «Все / С ошибками», сводка, таблица с
 * причинами под строкой. `children` — блок между сводкой и таблицей.
 */
export function RowsPreview({
  fileName,
  checked,
  columns,
  children,
}: {
  fileName: string;
  checked: ValidatedRow<unknown>[];
  columns: string[];
  children?: ReactNode;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const ready = checked.filter((r) => r.input).length;
  const withErrors = checked.length - ready;
  const visible =
    filter === "errors" ? checked.filter((r) => r.errors.length) : checked;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <FileSpreadsheet className="size-4 shrink-0 text-blk-accent" />
          <span className="truncate">{fileName}</span>
          <span className="text-blk-muted">{tr("admin.import_modal.strok_2", { count: checked.length })}</span>
        </div>
        <div className="flex gap-1.5 text-xs">
          {(
            [
              ["all", `Все ${checked.length}`],
              ["errors", `С ошибками ${withErrors}`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-full border px-3 py-1.5 transition-colors ${
                filter === id
                  ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                  : "border-blk-border text-[#c9c9cf] hover:text-blk-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-6 mt-3 flex flex-wrap gap-x-5 gap-y-1 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm">
        <span className="flex items-center gap-1.5 text-emerald-300">
          <CircleCheck className="size-4" />
          {tr("admin.import_modal.gotovy_k_importu", { ready })}
        </span>
        <span
          className={`flex items-center gap-1.5 ${withErrors ? "text-[#ff8fae]" : "text-blk-muted"}`}
        >
          <CircleX className="size-4" />{tr("admin.import_modal.s_oshibkami_budut_propuscheny", { withErrors })}
        </span>
      </div>

      {children}

      <div className="mx-6 mt-3 max-h-[46vh] overflow-auto rounded-xl border border-blk-border">
        <GlassTable scroll={false} className="w-full min-w-[760px] text-left text-xs">
          <thead className="sticky top-0 z-10 bg-blk-card">
            <tr className="border-b border-blk-border text-blk-muted">
              <th className="py-2.5 pr-3 pl-3.5 font-medium">{tr("admin.import_modal.stroka")}</th>
              {columns.map((c) => (
                <th key={c} className="py-2.5 pr-3 font-medium">
                  {c}
                </th>
              ))}
              <th className="py-2.5 pr-3.5 font-medium">{tr("admin.import_modal.proverka")}</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const bad = r.errors.length > 0;
              return (
                <Fragment key={r.row}>
                  <tr
                    className={`align-top ${
                      bad
                        ? "bg-[#ff5c8a]/[0.06]"
                        : "border-b border-blk-border/70 last:border-0"
                    }`}
                  >
                    <td className="py-2 pr-3 pl-3.5 text-blk-muted tabular-nums">
                      {r.row}
                    </td>
                    {columns.map((c) => (
                      <td
                        key={c}
                        className="max-w-[180px] truncate py-2 pr-3 text-[#e4e4e9]"
                        title={r.values[c]}
                      >
                        {r.values[c] || (
                          <span className="text-[#5c5c66]">—</span>
                        )}
                      </td>
                    ))}
                    <td className="py-2 pr-3.5 whitespace-nowrap">
                      {bad ? (
                        <span className="flex items-center gap-1 text-[#ff8fae]">
                          <CircleX className="size-3.5" />
                          {tr("admin.import_modal.oshibok", { count: r.errors.length })}
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-emerald-300">
                          <CircleCheck className="size-3.5" />
                          OK
                        </span>
                      )}
                    </td>
                  </tr>
                  {bad && (
                    // Причины — на всю ширину под строкой, чтобы не прятались за прокруткой
                    <tr className="border-b border-blk-border/70 bg-[#ff5c8a]/[0.06] last:border-0">
                      <td />
                      <td
                        colSpan={columns.length + 1}
                        className="pt-0 pr-3.5 pb-2.5 text-[#ff8fae]"
                      >
                        {r.errors.join(" · ")}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td
                  colSpan={columns.length + 2}
                  className="py-10 text-center text-blk-muted"
                >
                  {tr("admin.import_modal.oshibok_net_vse_stroki_gotovy")}
                </td>
              </tr>
            )}
          </tbody>
        </GlassTable>
      </div>
    </>
  );
}

function ImportResult({
  report,
  onClose,
}: {
  report: ImportReport;
  onClose: () => void;
}) {
  const failedInvites = report.added.filter((a) => a.invite.status === "error");
  const hasErrors = report.skipped.length > 0 || failedInvites.length > 0;
  const groups = report.groups ?? [];

  return (
    <>
      <div className="grid gap-3 px-6 pt-5 sm:grid-cols-3">
        <Stat
          label={tr("admin.import_modal.dobavleno_2")}
          value={report.added.length}
          tone="text-emerald-300"
        />
        <Stat
          label={tr("admin.import_modal.priglasheniya_otpravleny")}
          value={
            report.added.filter(
              (a) => a.invite.status !== "error" && a.invite.status !== "demo",
            ).length
          }
          tone="text-blk-accent"
        />
        <Stat
          label={tr("admin.templates.propuscheno")}
          value={report.skipped.length}
          tone={report.skipped.length ? "text-[#ff8fae]" : "text-blk-muted"}
        />
      </div>

      {groups.length > 0 && (
        <div className="mx-6 mt-3 flex items-start gap-2 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm">
          <FolderPlus className="mt-0.5 size-4 shrink-0 text-blk-accent" />
          <span>
            {tr("admin.import_modal.sozdany_gruppy", { count: groups.length })}{" "}
            <span className="text-blk-muted">{groups.join(", ")}</span>
          </span>
        </div>
      )}

      <div className="mx-6 mt-4 flex max-h-[44vh] flex-col gap-4 overflow-auto">
        {report.added.length > 0 && (
          <section>
            <h3 className="mb-2 text-xs font-medium text-blk-muted">
              {tr("admin.import_modal.dobavleny")}
            </h3>
            <ul className="flex flex-col gap-1.5">
              {report.added.map((a) => {
                const failed = a.invite.status === "error";
                const demo = a.invite.status === "demo";
                const Icon = failed ? MailWarning : MailCheck;
                return (
                  <li
                    key={a.id}
                    className="flex items-start gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm"
                  >
                    <Icon
                      className={`mt-0.5 size-4 shrink-0 ${failed ? "text-amber-300" : demo ? "text-blk-muted" : "text-emerald-300"}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">
                        {a.name}{" "}
                        <span className="font-mono text-xs text-blk-muted">
                          {a.id}
                        </span>
                      </div>
                      <div
                        className={`text-xs ${failed ? "text-amber-300" : "text-blk-muted"}`}
                      >
                        {inviteText(a.invite)}
                        {a.note && ` · ${a.note}`}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {report.skipped.length > 0 && (
          <SkippedList
            items={report.skipped.map((s) => ({
              row: s.row,
              title: s.name || s.email || tr("admin.import_modal.bez_imeni"),
              reasons: s.reasons,
            }))}
          />
        )}
      </div>

      <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-blk-border px-6 py-4">
        {hasErrors && (
          <button
            type="button"
            onClick={() => downloadErrors(report)}
            className={secondaryButtonClass}
          >
            <Download className="size-4 text-blk-accent" />
            {tr("admin.import_modal.skachat_oshibki_xlsx")}
          </button>
        )}
        <button type="button" onClick={onClose} className={primaryButtonClass}>
          {tr("common.value.1e0jmys")}
        </button>
      </div>
    </>
  );
}

/** Пропущенные строки отчёта: номер строки файла, кто/что и причины. */
export function SkippedList({
  items,
}: {
  items: { row: number; title: string; reasons: string[] }[];
}) {
  return (
    <section>
      <h3 className="mb-2 text-xs font-medium text-blk-muted">{tr("admin.import_modal.propuscheny")}</h3>
      <ul className="flex flex-col gap-1.5">
        {items.map((s) => (
          <li
            key={s.row}
            className="rounded-xl border border-[#ff5c8a]/25 bg-[#ff5c8a]/[0.06] px-3.5 py-2.5 text-sm"
          >
            <div className="truncate">
              <span className="text-blk-muted tabular-nums">
                {tr("admin.import_modal.stroka_2", { row: s.row })}
              </span>{" "}
              {s.title}
            </div>
            <div className="text-xs text-[#ff8fae]">
              {s.reasons.join(" · ")}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="rounded-xl border border-blk-border bg-(--blk-surface) px-4 py-3">
      <div className="text-xs text-blk-muted">{label}</div>
      <div className={`mt-1 text-2xl font-medium tabular-nums ${tone}`}>
        {value}
      </div>
    </div>
  );
}
