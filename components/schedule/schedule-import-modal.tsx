"use client";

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

type Filter = "all" | "problems";

const smallInput =
  "w-16 rounded-lg border border-blk-border bg-[#1f1f24] px-2 py-1 text-xs text-blk-text outline-none focus:border-blk-accent/60";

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
  if (r.errors.length) return { text: "Ошибка", tone: "text-[#ff8fae]" };
  if (r.conflicts.length && !r.ready)
    return { text: "Конфликт", tone: "text-[#ff8fae]" };
  const action = r.lesson!.action;
  const base =
    action === "same"
      ? { text: "Без изменений", tone: "text-blk-muted" }
      : action === "update"
        ? { text: "Изменится", tone: "text-amber-300" }
        : { text: "Новая", tone: "text-emerald-300" };
  return r.conflicts.length
    ? { text: `${base.text} · конфликт`, tone: "text-amber-300" }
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
        report.inserted && `добавлено ${pairsLabel(report.inserted)}`,
        report.updated && `изменено ${pairsLabel(report.updated)}`,
        report.deleted && `удалено ${pairsLabel(report.deleted)}`,
        report.subjects && `новых дисциплин: ${report.subjects}`,
        report.rooms && `новых аудиторий: ${report.rooms}`,
        skipped && `пропущено строк: ${skipped}`,
      ].filter(Boolean);
      toast.success(
        source === "copy" ? "Расписание скопировано" : "Расписание загружено",
        { description: parts.join(", ") || "Без изменений" },
      );
      onClose();
    } catch (e) {
      toastDataError(e, "Расписание не записано");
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
          <span className="text-blk-muted">· строк: {plan.rows.length}</span>
        </div>
        <div
          role="radiogroup"
          aria-label="Режим"
          className="flex rounded-xl border border-blk-border bg-[#17171b] p-1 text-xs"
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
                  ? "bg-[#26262c] text-blk-text"
                  : "text-blk-muted hover:text-blk-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="mx-6 mt-3 flex flex-wrap gap-x-5 gap-y-1 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm">
        <span className="flex items-center gap-1.5 text-emerald-300">
          <CircleCheck className="size-4" />
          Новых: {plan.insert.length}
        </span>
        {mode === "replace" && (
          <span className="text-amber-300">
            Изменится: {plan.update.length}
          </span>
        )}
        <span className="text-blk-muted">Без изменений: {plan.same}</span>
        {mode === "replace" && (
          <span
            className={plan.remove.length ? "text-[#ff8fae]" : "text-blk-muted"}
          >
            Удалится: {plan.remove.length}
          </span>
        )}
        <span
          className={`flex items-center gap-1.5 ${skipped ? "text-[#ff8fae]" : "text-blk-muted"}`}
        >
          <CircleX className="size-4" />
          Будут пропущены: {skipped}
        </span>
      </div>

      {mode === "replace" && plan.groups.length > 0 && (
        <p className="mx-6 mt-2 text-xs text-blk-muted">
          Заменяется расписание групп: {plan.groups.join(", ")}. Пары этих
          групп, которых нет в файле, удалятся; та же группа, день и пара —
          изменятся на месте (отметки посещаемости сохранятся).
        </p>
      )}

      {(plan.newSubjects.length > 0 ||
        plan.newRooms.length > 0 ||
        !createNew) && (
        <section className="mx-6 mt-3 rounded-xl border border-blk-accent/30 bg-blk-accent/[0.05] px-3.5 py-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="flex items-center gap-1.5 font-medium">
              <FolderPlus className="size-4 text-blk-accent" />
              Будут созданы: {plan.newSubjects.length + plan.newRooms.length}
            </span>
            <Check checked={createNew} onChange={setCreateNew}>
              Создать дисциплины и аудитории, которых нет в справочнике
            </Check>
          </div>
          {createNew ? (
            <div className="mt-2 space-y-1.5 text-xs">
              {plan.newSubjects.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-blk-muted">
                    Дисциплины ({plan.newSubjects.length}):
                  </span>
                  <span>{plan.newSubjects.map((s) => s.name).join(", ")}</span>
                  <label className="flex items-center gap-1.5 text-blk-muted">
                    · кредитов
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
                    Аудитории ({plan.newRooms.length}):
                  </span>
                  <span>{plan.newRooms.map((r) => r.name).join(", ")}</span>
                  <label className="flex items-center gap-1.5 text-blk-muted">
                    · мест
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
                Корпус, тип и вместимость можно поправить потом в «Аудиториях».
              </p>
            </div>
          ) : (
            <p className="mt-2 text-xs text-blk-muted">
              Строки с неизвестными дисциплинами и аудиториями будут пропущены.
            </p>
          )}
        </section>
      )}

      {(conflicted > 0 || plan.removeWithAttendance > 0) && (
        <section className="mx-6 mt-3 space-y-2 rounded-xl border border-amber-300/30 bg-amber-300/[0.05] px-3.5 py-3">
          {conflicted > 0 && (
            <Check checked={confirmConflicts} onChange={setConfirmConflicts}>
              <span className="text-amber-300">
                Конфликтов в строках: {conflicted}
              </span>{" "}
              (преподаватель, аудитория или группа заняты в это время). Без
              отметки такие строки пропускаются; с отметкой — сохраняются, как
              «Всё равно сохранить» при ручном добавлении (например, поток).
            </Check>
          )}
          {plan.removeWithAttendance > 0 && (
            <Check checked={confirmDelete} onChange={setConfirmDelete}>
              <span className="text-[#ff8fae]">
                У {pairsLabel(plan.removeWithAttendance)} из удаляемых есть
                отметки посещаемости
              </span>{" "}
              — они удалятся вместе с парами. Подтверждаю удаление.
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
        <table className="w-full min-w-[860px] text-left text-xs">
          <thead className="sticky top-0 z-10 bg-blk-card">
            <tr className="border-b border-blk-border text-blk-muted">
              {[
                "Строка",
                "Группа",
                "День",
                "Пара",
                "Дисциплина",
                "Преподаватель",
                "Аудитория",
                "Тип",
                "Статус",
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
                ...r.conflicts.map((c) => `Конфликт: ${c.text}`),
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
                          <span className="text-[#5c5c66]">—</span>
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
                  Ошибок и конфликтов нет
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="mx-6 mt-3 flex items-start gap-1.5 text-xs text-blk-muted">
        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
        Всё записывается одной операцией: если база не примет хоть что-то,
        расписание не изменится.
      </p>

      <div className="mt-4 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          Отмена
        </button>
        <button
          type="button"
          onClick={save}
          disabled={saving || changes === 0 || needsDeleteConfirm}
          title={
            needsDeleteConfirm
              ? "Подтвердите удаление пар с отметками посещаемости"
              : undefined
          }
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {saving && <LoaderCircle className="size-4 animate-spin" />}
          {saving
            ? "Записываем…"
            : changes === 0
              ? "Нечего менять"
              : "Записать расписание"}
        </button>
      </div>
    </Modal>
  );
}
