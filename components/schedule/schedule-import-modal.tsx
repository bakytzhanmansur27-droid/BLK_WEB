"use client";

import { GlassTable } from "@/components/glass/table";
import {
  CircleCheck,
  CircleX,
  FileSpreadsheet,
  FolderPlus,
  LoaderCircle,
  TriangleAlert,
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
  DAYS,
  pairsLabel,
  planSchedule,
  schedulePayload,
  SCHEDULE_DEFAULT_CAPACITY,
  SCHEDULE_DEFAULT_CREDITS,
  slots,
  type RawRow,
  type ScheduleMode,
  type ScheduleRow,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Filter = "all" | "problems";

const smallInput =
  "w-16 rounded-lg border border-blk-border bg-(--blk-surface-2) px-2 py-1 text-xs text-blk-text outline-none focus:border-blk-accent/60";

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-xs text-[#e4e4e9]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-[var(--color-blk-accent)]"
      />
      <span>{children}</span>
    </label>
  );
}

/** Статус строки предпросмотра: текст и цвет. */
function rowStatus(r: ScheduleRow) {
  if (r.errors.length) return { text: tr("admin.curriculum_import_modal.oshibka"), tone: "text-[#ff8fae]" };
  if (r.conflicts.length && !r.ready)
    return { text: tr("admin.schedule_import_modal.konflikt"), tone: "text-[#ff8fae]" };
  const action = r.lesson!.action;
  const base =
    action === "same"
      ? { text: tr("admin.curriculum_import_modal.bez_izmeneniy"), tone: "text-blk-muted" }
      : action === "update"
        ? { text: tr("admin.schedule_import_modal.izmenitsya"), tone: "text-amber-300" }
        : { text: tr("admin.schedule_import_modal.novaya"), tone: "text-emerald-300" };
  return r.conflicts.length
    ? { text: tr("admin.schedule_import_modal.konflikt_2", { text: base.text }), tone: "text-amber-300" }
    : base;
}

/**
 * Предпросмотр импорта (и копирования) расписания: ошибки строк,
 * конфликты (с текущими парами и внутри файла — lessonConflictDetails),
 * новые дисциплины и аудитории, режим «Добавить» / «Заменить расписание
 * групп из файла», пары, которые удалятся. Запись — api.importSchedule.
 */
export function ScheduleImportModal({
  title,
  fileName,
  rows,
  source = "import",
  defaultMode = "add",
  onClose,
}: {
  title: string;
  fileName: string;
  rows: RawRow[];
  source?: "import" | "copy";
  defaultMode?: ScheduleMode;
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const [mode, setMode] = useState<ScheduleMode>(defaultMode);
  const [createNew, setCreateNew] = useState(true);
  const [credits, setCredits] = useState(SCHEDULE_DEFAULT_CREDITS);
  const [capacity, setCapacity] = useState(SCHEDULE_DEFAULT_CAPACITY);
  const [confirmConflicts, setConfirmConflicts] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [saving, setSaving] = useState(false);

  const plan = planSchedule(db, rows, {
    mode,
    createSubjects: createNew,
    createRooms: createNew,
    subjectCredits: credits,
    roomCapacity: capacity,
    confirmConflicts,
  });
  const errors = plan.rows.filter((r) => r.errors.length).length;
  const conflicted = plan.rows.filter((r) => r.conflicts.length).length;
  const skipped = plan.rows.filter((r) => !r.ready).length;
  const changes =
    plan.insert.length +
    plan.update.length +
    plan.remove.length +
    plan.newSubjects.length +
    plan.newRooms.length;
  const needsDeleteConfirm = plan.removeWithAttendance > 0 && !confirmDelete;
  const visible =
    filter === "problems"
      ? plan.rows.filter((r) => r.errors.length || r.conflicts.length)
      : plan.rows;

  async function save() {
    setSaving(true);
    try {
      const report = await api.importSchedule(schedulePayload(plan, source));
      const parts = [
        report.inserted && tr("admin.schedule_import_modal.dobavleno", { pairsLabel: pairsLabel(report.inserted) }),
        report.updated && tr("admin.schedule_import_modal.izmeneno", { pairsLabel: pairsLabel(report.updated) }),
        report.deleted && tr("admin.schedule_import_modal.udaleno", { pairsLabel: pairsLabel(report.deleted) }),
        report.subjects && tr("admin.schedule_import_modal.novyh_disciplin", { subjects: report.subjects }),
        report.rooms && tr("admin.schedule_import_modal.novyh_auditoriy", { rooms: report.rooms }),
        skipped && tr("admin.schedule_import_modal.propuscheno_strok", { skipped }),
      ].filter(Boolean);
      toast.success(
        source === "copy" ? tr("admin.schedule_import_modal.raspisanie_skopirovano") : tr("admin.schedule_import_modal.raspisanie_zagruzheno"),
        { description: parts.join(", ") || tr("admin.curriculum_import_modal.bez_izmeneniy") },
      );
      onClose();
    } catch (e) {
      toastDataError(e, tr("admin.schedule_import_modal.raspisanie_ne_zapisano"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={title}
      size="lg"
      closeOnBackdrop={false}
      onClose={saving ? () => {} : onClose}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5">
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <FileSpreadsheet className="size-4 shrink-0 text-blk-accent" />
          <span className="truncate">{fileName}</span>
          <span className="text-blk-muted">{tr("admin.import_modal.strok_2", { count: plan.rows.length })}</span>
        </div>
        <div
          role="radiogroup"
          aria-label={tr("admin.schedule_import_modal.rezhim")}
          className="flex rounded-xl border border-blk-border bg-(--blk-surface) p-1 text-xs"
        >
          {(
            [
              ["add", "Добавить к текущему"],
              ["replace", "Заменить расписание групп из файла"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={mode === id}
              onClick={() => {
                setMode(id);
                setConfirmDelete(false);
              }}
              className={`rounded-lg px-3 py-1.5 transition-colors ${
                mode === id
                  ? "bg-(--blk-track) text-blk-text"
                  : "text-blk-muted hover:text-blk-text"
              }`}
            >
              {valueLabel(label)}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-6 mt-3 flex flex-wrap gap-x-5 gap-y-1 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-sm">
        <span className="flex items-center gap-1.5 text-emerald-300">
          <CircleCheck className="size-4" />
          {tr("admin.schedule_import_modal.novyh", { count: plan.insert.length })}
        </span>
        {mode === "replace" && (
          <span className="text-amber-300">
            {tr("admin.schedule_import_modal.izmenitsya_2", { count: plan.update.length })}
          </span>
        )}
        <span className="text-blk-muted">{tr("admin.curriculum_import_modal.bez_izmeneniy_2", { same: plan.same })}</span>
        {mode === "replace" && (
          <span
            className={plan.remove.length ? "text-[#ff8fae]" : "text-blk-muted"}
          >
            {tr("admin.schedule_import_modal.udalitsya", { count: plan.remove.length })}
          </span>
        )}
        <span
          className={`flex items-center gap-1.5 ${skipped ? "text-[#ff8fae]" : "text-blk-muted"}`}
        >
          <CircleX className="size-4" />
          {tr("admin.schedule_import_modal.budut_propuscheny", { skipped })}
        </span>
      </div>

      {mode === "replace" && plan.groups.length > 0 && (
        <p className="mx-6 mt-2 text-xs text-blk-muted">
          {tr("admin.schedule_import_modal.zamenyaetsya_raspisanie_grupp_pary_etih", { join: plan.groups.join(", ") })}
        </p>
      )}

      {(plan.newSubjects.length > 0 ||
        plan.newRooms.length > 0 ||
        !createNew) && (
        <section className="mx-6 mt-3 rounded-xl border border-blk-accent/30 bg-blk-accent/[0.05] px-3.5 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="flex items-center gap-1.5 font-medium">
              <FolderPlus className="size-4 text-blk-accent" />
              {tr("admin.schedule_import_modal.budut_sozdany", { value: plan.newSubjects.length + plan.newRooms.length })}
            </span>
            <Check checked={createNew} onChange={setCreateNew}>
              {tr("admin.schedule_import_modal.sozdat_discipliny_i_auditorii_kotoryh")}
            </Check>
          </div>
          {createNew ? (
            <div className="mt-2 space-y-1.5 text-xs">
              {plan.newSubjects.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-blk-muted">
                    {tr("admin.schedule_import_modal.discipliny", { count: plan.newSubjects.length })}
                  </span>
                  <span>{plan.newSubjects.map((s) => s.name).join(", ")}</span>
                  <label className="flex items-center gap-1.5 text-blk-muted">
                    {tr("admin.schedule_import_modal.kreditov")}
                    <input
                      type="number"
                      min={1}
                      max={15}
                      value={credits}
                      onChange={(e) =>
                        setCredits(
                          Math.min(
                            15,
                            Math.max(1, Number(e.target.value) || 1),
                          ),
                        )
                      }
                      className={smallInput}
                    />
                  </label>
                </div>
              )}
              {plan.newRooms.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-blk-muted">
                    {tr("admin.schedule_import_modal.auditorii", { count: plan.newRooms.length })}
                  </span>
                  <span>{plan.newRooms.map((r) => r.name).join(", ")}</span>
                  <label className="flex items-center gap-1.5 text-blk-muted">
                    {tr("admin.schedule_import_modal.mest")}
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={capacity}
                      onChange={(e) =>
                        setCapacity(
                          Math.min(
                            999,
                            Math.max(1, Number(e.target.value) || 1),
                          ),
                        )
                      }
                      className={smallInput}
                    />
                  </label>
                </div>
              )}
              <p className="text-blk-muted">
                {tr("admin.schedule_import_modal.korpus_tip_i_vmestimost_mozhno")}
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-blk-muted">
              {tr("admin.schedule_import_modal.stroki_s_neizvestnymi_disciplinami_i")}
            </p>
          )}
        </section>
      )}

      {(conflicted > 0 || plan.removeWithAttendance > 0) && (
        <section className="mx-6 mt-3 space-y-2 rounded-xl border border-amber-300/30 bg-amber-300/[0.05] px-3.5 py-3">
          {conflicted > 0 && (
            <Check checked={confirmConflicts} onChange={setConfirmConflicts}>
              <span className="text-amber-300">
                {tr("admin.schedule_import_modal.konfliktov_v_strokah", { conflicted })}
              </span>{" "}{tr("admin.schedule_import_modal.prepodavatel_auditoriya_ili_gruppa_zanya")}
            </Check>
          )}
          {plan.removeWithAttendance > 0 && (
            <Check checked={confirmDelete} onChange={setConfirmDelete}>
              <span className="text-[#ff8fae]">
                {tr("admin.schedule_import_modal.u_iz_udalyaemyh_est_otmetki", { pairsLabel: pairsLabel(plan.removeWithAttendance) })}
              </span>{" "}{tr("admin.schedule_import_modal.oni_udalyatsya_vmeste_s_parami")}
            </Check>
          )}
        </section>
      )}

      <div className="mx-6 mt-3 flex items-center gap-1.5 text-xs">
        {(
          [
            ["all", `Все ${plan.rows.length}`],
            ["problems", `Ошибки и конфликты ${errors + conflicted}`],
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

      <div className="mx-6 mt-2 max-h-[40vh] overflow-auto rounded-xl border border-blk-border">
        <GlassTable scroll={false} className="w-full min-w-[860px] text-left text-xs">
          <thead className="sticky top-0 z-10 bg-blk-card">
            <tr className="border-b border-blk-border text-blk-muted">
              {[
                tr("admin.import_modal.stroka"),
                valueLabel("Группа"),
                valueLabel("День"),
                tr("admin.schedule_import_modal.para"),
                valueLabel("Дисциплина"),
                valueLabel("Преподаватель"),
                valueLabel("Аудитория"),
                tr("common.announcement_modal.tip"),
                valueLabel("Статус"),
              ].map((h) => (
                <th key={h} className="py-2.5 pr-3 font-medium first:pl-3.5">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => {
              const status = rowStatus(r);
              const notes = [
                ...r.errors,
                ...r.conflicts.map((c) => tr("admin.schedule_import_modal.konflikt_3", { text: c.text })),
              ];
              const l = r.lesson?.input;
              const bad = !r.ready;
              return (
                <Fragment key={r.row}>
                  <tr
                    className={`align-top ${bad ? "bg-[#ff5c8a]/[0.06]" : notes.length ? "bg-amber-300/[0.04]" : "border-b border-blk-border/70 last:border-0"}`}
                  >
                    <td className="py-2 pr-3 pl-3.5 text-blk-muted tabular-nums">
                      {r.row}
                    </td>
                    <td className="py-2 pr-3">{r.values["Группа"] || "—"}</td>
                    <td className="py-2 pr-3">
                      {l ? DAYS[l.day].short : r.values["День недели"] || "—"}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                      {l
                        ? `${l.slot + 1} · ${slots()[l.slot].start}`
                        : r.values["Пара №"] || r.values["Начало"] || "—"}
                    </td>
                    {(
                      [
                        "Дисциплина",
                        "Преподаватель",
                        "Аудитория",
                        "Тип занятия",
                      ] as const
                    ).map((c) => (
                      <td
                        key={c}
                        className="max-w-[170px] truncate py-2 pr-3 text-[#e4e4e9]"
                        title={r.values[c]}
                      >
                        {r.values[c] || (
                          <span className="text-blk-muted">—</span>
                        )}
                      </td>
                    ))}
                    <td
                      className={`py-2 pr-3.5 whitespace-nowrap ${status.tone}`}
                    >
                      {status.text}
                    </td>
                  </tr>
                  {notes.length > 0 && (
                    <tr
                      className={`border-b border-blk-border/70 last:border-0 ${bad ? "bg-[#ff5c8a]/[0.06]" : "bg-amber-300/[0.04]"}`}
                    >
                      <td />
                      <td
                        colSpan={8}
                        className={`pt-0 pr-3.5 pb-2.5 ${bad ? "text-[#ff8fae]" : "text-amber-300"}`}
                      >
                        {notes.join(" · ")}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={9} className="py-10 text-center text-blk-muted">
                  {tr("admin.schedule_import_modal.oshibok_i_konfliktov_net")}
                </td>
              </tr>
            )}
          </tbody>
        </GlassTable>
      </div>

      <p className="mx-6 mt-3 flex items-start gap-1.5 text-xs text-blk-muted">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
        {tr("admin.schedule_import_modal.vse_zapisyvaetsya_odnoy_operaciey_esli")}
      </p>

      <div className="mt-4 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving || changes === 0 || needsDeleteConfirm}
          title={
            needsDeleteConfirm
              ? tr("admin.schedule_import_modal.podtverdite_udalenie_par_s_otmetkami")
              : undefined
          }
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {saving && <LoaderCircle className="size-4 animate-spin" />}
          {valueLabel(saving
            ? tr("admin.schedule_import_modal.zapisyvaem")
            : changes === 0
              ? tr("admin.curriculum_import_modal.nechego_menyat")
              : tr("admin.schedule_import_modal.zapisat_raspisanie"))}
        </button>
      </div>
    </Modal>
  );
}
