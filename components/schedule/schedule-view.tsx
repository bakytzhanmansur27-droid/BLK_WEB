"use client";

import {
  Clock,
  Coffee,
  Columns3,
  Copy,
  Download,
  Eraser,
  FileDown,
  LoaderCircle,
  MapPin,
  Pencil,
  Plus,
  Rows3,
  Trash2,
  TriangleAlert,
  Upload,
  User,
} from "lucide-react";
import {
  Fragment,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
} from "react";
import { toast } from "sonner";
import {
  downloadSchedule,
  downloadScheduleTemplate,
} from "@/components/import/templates";
import { primaryButtonClass, selectClass } from "@/components/ui/modal";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx";
import {
  copyGroupRows,
  DataError,
  DAYS,
  formatRoom,
  LESSON_TYPES,
  lessonView,
  lunchAfterSlot,
  parseTable,
  scheduleConflicts,
  slots,
  type Lesson,
  type LessonConflict,
  type LessonInput,
  type LessonSaveOptions,
  type LessonType,
  type LessonView,
  type RawRow,
  type ScheduleMode,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { toastDataError } from "@/components/ui/data-error-toast";
import { LessonModal } from "./lesson-modal";
import { ScheduleImportModal } from "./schedule-import-modal";
import { ClearScheduleModal, CopyScheduleModal } from "./schedule-tools";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type PendingImport = {
  title: string;
  fileName: string;
  rows: RawRow[];
  source: "import" | "copy";
  defaultMode: ScheduleMode;
};

const toolClass =
  "flex items-center gap-1.5 rounded-xl border border-blk-border bg-blk-card px-3 py-2 text-xs text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text disabled:opacity-60";

type View = "week" | "day";
type ModalState =
  | { mode: "create"; initial: Pick<LessonInput, "day" | "slot" | "group"> }
  | { mode: "edit"; lesson: Lesson };

const typeStyles: Record<LessonType, { badge: string; stripe: string }> = {
  Лекция: {
    badge: "bg-blk-accent/10 text-blk-accent",
    stripe: "bg-blk-accent",
  },
  Практика: {
    badge: "bg-[#c9c9cf]/10 text-[#c9c9cf]",
    stripe: "bg-[#c9c9cf]",
  },
  Лабораторная: { badge: "bg-sky-400/10 text-sky-300", stripe: "bg-sky-300" },
};

const noopSubscribe = () => () => {};

/** Индекс сегодняшнего дня в DAYS (0 = Пн), -1 для воскресенья и на сервере. */
function useTodayIndex() {
  return useSyncExternalStore(
    noopSubscribe,
    () => {
      const day = new Date().getDay();
      return day === 0 ? -1 : day - 1;
    },
    () => -1,
  );
}

function LessonCard({
  lesson,
  showGroup,
  conflicts = [],
  onEdit,
  onDelete,
}: {
  lesson: LessonView;
  showGroup: boolean;
  /** Конфликты пары — красная рамка и значок с перечнем */
  conflicts?: LessonConflict[];
  onEdit: () => void;
  onDelete: () => void;
}) {
  const style = typeStyles[lesson.type];
  const slot = slots()[lesson.slot];
  const conflictText = conflicts.map((c) => c.text).join("\n");

  return (
    <div
      onClick={onEdit}
      className={`group/card relative cursor-pointer overflow-hidden rounded-xl border bg-[#17171b] py-2.5 pr-2.5 pl-3.5 transition-colors hover:bg-[#1a1a1f] ${
        conflicts.length
          ? "border-[#ff5c8a]/60 shadow-[0_0_0_1px_rgba(255,92,138,0.15)] hover:border-[#ff5c8a]"
          : "border-blk-border hover:border-[#34343b]"
      }`}
    >
      <span
        className={`absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full ${style.stripe}`}
      />
      <div className="flex items-center gap-1.5">
        <span
          className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${style.badge}`}
        >
          {valueLabel(lesson.type)}
        </span>
        {showGroup && (
          <span className="rounded-md border border-blk-border px-1.5 py-0.5 text-[11px] text-[#c9c9cf]">
            {lesson.group}
          </span>
        )}
        {conflicts.length > 0 && (
          <span
            title={conflictText}
            aria-label={tr("admin.schedule_view.konflikt", { conflictText })}
            className="flex items-center gap-1 rounded-md bg-[#ff5c8a]/10 px-1.5 py-0.5 text-[11px] font-medium text-[#ff8fae] transition-opacity group-hover/card:opacity-0"
          >
            <TriangleAlert className="size-3" />
            {conflicts.length > 1 ? conflicts.length : tr("admin.schedule_import_modal.konflikt")}
          </span>
        )}
      </div>
      <div className="mt-1.5 text-[13px] leading-snug font-medium [overflow-wrap:anywhere]">
        {lesson.subject}
      </div>
      <div className="mt-2 flex flex-col gap-1 text-[11px] text-blk-muted">
        <span className="flex items-center gap-1.5">
          <User className="size-3 shrink-0" />
          <span className="truncate">{lesson.teacher}</span>
        </span>
        <span className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <MapPin className="size-3 shrink-0" />
            {formatRoom(lesson.room)}
          </span>
          <span className="flex items-center gap-1.5 tabular-nums">
            <Clock className="size-3 shrink-0" />
            {slot.start}–{slot.end}
          </span>
        </span>
      </div>
      <div className="absolute top-2 right-2 flex gap-0.5 opacity-0 transition group-hover/card:opacity-100 focus-within:opacity-100">
        <button
          type="button"
          aria-label={tr("admin.schedule_view.redaktirovat_zanyatie", { subject: lesson.subject })}
          onClick={(e) => {
            e.stopPropagation();
            onEdit();
          }}
          className="rounded-md p-1 text-blk-muted transition hover:bg-[#1f1f24] hover:text-blk-accent"
        >
          <Pencil className="size-3.5" />
        </button>
        <button
          type="button"
          aria-label={tr("admin.schedule_view.udalit_zanyatie", { subject: lesson.subject })}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="rounded-md p-1 text-blk-muted transition hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

function AddSlotButton({
  onClick,
  label,
  className = "",
}: {
  onClick: () => void;
  label: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className={`flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-transparent text-xs text-blk-muted transition hover:border-blk-accent/40 hover:bg-blk-accent/5 hover:text-blk-accent focus-visible:border-blk-accent/40 focus-visible:outline-none ${className}`}
    >
      <Plus className="size-3.5" />
      <span>{tr("admin.students_view.dobavit")}</span>
    </button>
  );
}

function LunchBreak({ className = "" }: { className?: string }) {
  const from = slots()[lunchAfterSlot()].end;
  const to = slots()[lunchAfterSlot() + 1].start;
  return (
    <div
      className={`flex items-center justify-center gap-2 border-b border-blk-border bg-[#101013] py-2 text-xs text-blk-muted ${className}`}
    >
      <Coffee className="size-3.5 text-blk-accent/70" />
      {tr("admin.schedule_view.bolshoy_pereryv", { from, to })}
    </div>
  );
}

export function ScheduleView() {
  const db = useDatabase();
  const api = useDataApi();
  const lessons = db.lessons.map((l) => lessonView(db, l));
  const [view, setView] = useState<View>("week");
  // По умолчанию — первая группа; выбранной больше нет (удалили,
  // переименовали) — тоже первая
  const [picked, setGroup] = useState<string | null>(null);
  const group =
    picked === "all" || db.groups.some((g) => g.id === picked)
      ? picked!
      : (db.groups[0]?.id ?? "all");
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [modal, setModal] = useState<ModalState | null>(null);
  // Конфликты считаются по всему расписанию: у преподавателя они бывают с
  // группой, которая сейчас не показана
  const conflicts = scheduleConflicts(db);

  const today = useTodayIndex();
  const activeDay = selectedDay ?? Math.max(today, 0);
  const showGroup = group === "all";

  const closeModal = useCallback(() => setModal(null), []);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(
    null,
  );
  const [copyFrom, setCopyFrom] = useState<string | null>(null);
  const [clearGroup, setClearGroup] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /** Файл расписания → строки по колонкам шаблона → предпросмотр. */
  async function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    // Сбрасываем, чтобы повторный выбор того же файла снова вызвал onChange
    e.target.value = "";
    if (!file || reading) return;
    setReading(true);
    try {
      const parsed = parseTable(await readSpreadsheet(file), "schedule");
      if (!parsed.ok)
        toast.error(tr("admin.dashboard_main.fayl_ne_podhodit_dlya_importa"), {
          description: parsed.error,
        });
      else
        setPendingImport({
          title: tr("admin.schedule_view.import_raspisaniya"),
          fileName: file.name,
          rows: parsed.rows,
          source: "import",
          defaultMode: "add",
        });
    } catch (err) {
      toast.error(tr("admin.dashboard_main.ne_udalos_prochitat_fayl"), {
        description:
          err instanceof SpreadsheetError
            ? err.message
            : tr("admin.dashboard_main.povrezhden_ili_eto_ne_tablica", { name: file.name }),
      });
    } finally {
      setReading(false);
    }
  }

  const visible = lessons.filter((l) => showGroup || l.group === group);
  const lessonsAt = (day: number, slot: number) =>
    visible.filter((l) => l.day === day && l.slot === slot);
  const countForDay = (day: number) =>
    visible.filter((l) => l.day === day).length;

  function openModal(day: number, slot: number) {
    setModal({
      mode: "create",
      initial: {
        day,
        slot,
        group: showGroup ? (db.groups[0]?.id ?? "") : group,
      },
    });
  }

  async function handleSave(values: LessonInput, options: LessonSaveOptions) {
    const editing = modal?.mode === "edit" ? modal.lesson : null;
    try {
      if (editing) await api.updateLesson(editing.id, values, options);
      else await api.createLesson(values, options);
    } catch (e) {
      // Конфликт, появившийся уже после открытия формы, покажет сама модалка
      if (e instanceof DataError)
        toast.error(
          editing ? tr("admin.schedule_view.izmeneniya_ne_sohraneny") : tr("admin.schedule_view.zanyatie_ne_dobavleno"),
          {
            description: e.message,
          },
        );
      else throw e;
      return;
    }
    // Показываем добавленное занятие, даже если оно вне текущего фильтра
    if (!showGroup && values.group !== group) setGroup(values.group);
    if (view === "day") setSelectedDay(values.day);
    setModal(null);

    const slot = slots()[values.slot];
    const description = `${lessonView(db, { ...values, id: "" }).subject} · ${values.group} · ${DAYS[values.day].short}, ${slot.start}–${slot.end}`;
    if (options.confirmConflicts)
      toast.warning(
        editing ? tr("admin.schedule_view.sohraneno_s_konfliktom") : tr("admin.schedule_view.zanyatie_dobavleno_s_konfliktom"),
        { description },
      );
    else
      toast.success(editing ? tr("admin.students_view.izmeneniya_sohraneny") : tr("admin.schedule_view.zanyatie_dobavleno"), {
        description,
      });
  }

  async function handleDelete(lesson: LessonView) {
    let removed: Lesson;
    try {
      removed = await api.deleteLesson(lesson.id);
    } catch (e) {
      toastDataError(e, tr("admin.schedule_view.zanyatie_ne_udaleno"));
      return;
    }
    toast.success(tr("admin.schedule_view.zanyatie_udaleno"), {
      description: `${lesson.subject} · ${lesson.group}`,
      action: {
        label: tr("admin.students_view.otmenit"),
        onClick: () =>
          api
            .restoreLesson(removed)
            .catch((e) => toastDataError(e, tr("admin.students_view.ne_udalos_vosstanovit"))),
      },
    });
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("admin.schedule_view.raspisanie_zanyatiy")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {showGroup ? tr("admin.students_view.vse_gruppy") : tr("admin.schedule_view.gruppa", { group })}{" "}{tr("admin.schedule_view.zanyatiy_v_nedelyu", { count: visible.length })}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="tablist"
            aria-label={tr("admin.schedule_view.vid_raspisaniya")}
            className="flex rounded-xl border border-blk-border bg-blk-card p-1"
          >
            {(
              [
                { id: "week", label: "Неделя", icon: Columns3 },
                { id: "day", label: "День", icon: Rows3 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                onClick={() => setView(id)}
                className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                  view === id
                    ? "bg-[#1f1f24] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                    : "text-blk-muted hover:text-blk-text"
                }`}
              >
                <Icon
                  className={`size-4 ${view === id ? "text-blk-accent" : ""}`}
                />
                {valueLabel(label)}
              </button>
            ))}
          </div>

          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            aria-label={valueLabel("Группа")}
            className={`${selectClass} min-w-[150px]`}
          >
            <option value="all">{tr("admin.students_view.vse_gruppy")}</option>
            {db.groups.map((g) => (
              <option key={g.id}>{g.id}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => openModal(activeDay, 0)}
            className={primaryButtonClass}
          >
            <Plus className="size-4" strokeWidth={2.5} />
            {tr("admin.lesson_modal.dobavit_zanyatie")}
          </button>
        </div>
      </header>

      {/* Импорт, выгрузка, копирование и очистка */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={reading}
          className={toolClass}
        >
          {reading ? (
            <LoaderCircle className="size-3.5 animate-spin" />
          ) : (
            <Upload className="size-3.5 text-blk-accent" />
          )}
          {tr("admin.curriculum_view.import_iz_excel")}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.csv"
          onChange={handleImportFile}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => downloadSchedule(db, showGroup ? undefined : [group])}
          className={toolClass}
          title={tr("admin.schedule_view.tot_zhe_format_chto_u")}
        >
          <FileDown className="size-3.5 text-blk-accent" />
          {showGroup ? tr("admin.schedule_view.skachat_raspisanie") : tr("admin.schedule_view.skachat", { group })}
        </button>
        <button
          type="button"
          onClick={() => downloadScheduleTemplate(db)}
          className={toolClass}
        >
          <Download className="size-3.5 text-blk-accent" />
          {tr("admin.groups_view.shablon")}
        </button>
        {!showGroup && (
          <>
            <button
              type="button"
              onClick={() => setCopyFrom(group)}
              disabled={visible.length === 0 || db.groups.length < 2}
              className={toolClass}
            >
              <Copy className="size-3.5 text-blk-accent" />
              {tr("admin.schedule_view.kopirovat_v_druguyu_gruppu")}
            </button>
            <button
              type="button"
              onClick={() => setClearGroup(group)}
              disabled={visible.length === 0}
              className={toolClass}
            >
              <Eraser className="size-3.5 text-[#ff8fae]" />
              {tr("admin.schedule_view.ochistit_raspisanie", { group })}
            </button>
          </>
        )}
      </div>

      {/* Legend + conflicts */}
      <div className="mt-5 flex flex-wrap items-center gap-4 text-xs text-blk-muted">
        <span
          className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${
            conflicts.count
              ? "border-[#ff5c8a]/30 bg-[#ff5c8a]/10 text-[#ff8fae]"
              : "border-blk-border text-blk-muted"
          }`}
        >
          <TriangleAlert className="size-3.5" />
          {tr("admin.schedule_view.konfliktov", { count: conflicts.count })}
        </span>
        {LESSON_TYPES.map((t) => (
          <span key={t} className="flex items-center gap-2">
            <span
              className={`h-3 w-[3px] rounded-full ${typeStyles[t].stripe}`}
            />
            {valueLabel(t)}
          </span>
        ))}
      </div>

      {view === "week" ? (
        /* Week grid */
        <section className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
          <div className="overflow-x-auto">
            <div className="grid min-w-[1080px] grid-cols-[104px_repeat(6,minmax(0,1fr))]">
              <div className="border-b border-blk-border" />
              {DAYS.map((d, i) => (
                <div
                  key={d.full}
                  className={`border-b border-l border-blk-border px-3 py-3 ${
                    i === today ? "bg-blk-accent/5" : ""
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-medium">
                    {d.full}
                    {i === today && (
                      <span className="rounded-full bg-blk-accent/15 px-1.5 py-0.5 text-[10px] font-medium text-blk-accent">
                        {tr("common.week_schedule.segodnya")}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-blk-muted">
                    {tr("admin.schedule_view.zanyatiy", { countForDay: countForDay(i) })}
                  </div>
                </div>
              ))}

              {slots().map((slot, slotIdx) => (
                <Fragment key={slot.start}>
                  <div className="border-b border-blk-border px-3 py-3">
                    <div className="text-xs font-medium text-[#c9c9cf]">
                      {tr("admin.institution_view.para", { value: slotIdx + 1 })}
                    </div>
                    <div className="mt-1 text-xs text-blk-muted tabular-nums">
                      {slot.start}
                      <br />
                      {slot.end}
                    </div>
                  </div>
                  {DAYS.map((d, dayIdx) => {
                    const items = lessonsAt(dayIdx, slotIdx);
                    return (
                      <div
                        key={d.full}
                        className={`group/cell flex min-h-[132px] flex-col gap-1.5 border-b border-l border-blk-border p-1.5 ${
                          dayIdx === today ? "bg-blk-accent/[0.03]" : ""
                        }`}
                      >
                        {items.map((l) => (
                          <LessonCard
                            key={l.id}
                            lesson={l}
                            showGroup={showGroup}
                            conflicts={conflicts.byLesson.get(l.id)}
                            onEdit={() => setModal({ mode: "edit", lesson: l })}
                            onDelete={() => handleDelete(l)}
                          />
                        ))}
                        {items.length === 0 && (
                          <AddSlotButton
                            onClick={() => openModal(dayIdx, slotIdx)}
                            label={tr("admin.schedule_view.dobavit_zanyatie_para", { full: d.full, value: slotIdx + 1 })}
                            className="flex-1 opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100"
                          />
                        )}
                      </div>
                    );
                  })}
                  {slotIdx === lunchAfterSlot() && (
                    <LunchBreak className="col-span-7" />
                  )}
                </Fragment>
              ))}
            </div>
          </div>
        </section>
      ) : (
        /* Day view */
        <section className="mt-4">
          <div className="flex gap-2 overflow-x-auto pb-1">
            {DAYS.map((d, i) => {
              const active = i === activeDay;
              return (
                <button
                  key={d.full}
                  type="button"
                  onClick={() => setSelectedDay(i)}
                  aria-pressed={active}
                  className={`flex min-w-[120px] flex-1 flex-col items-start rounded-xl border px-4 py-2.5 text-left transition-colors ${
                    active
                      ? "border-blk-accent/50 bg-blk-accent/10"
                      : "border-blk-border bg-blk-card hover:border-[#34343b]"
                  }`}
                >
                  <span className="flex items-center gap-2 text-sm font-medium">
                    {d.full}
                    {i === today && (
                      <span className="size-1.5 rounded-full bg-blk-accent" />
                    )}
                  </span>
                  <span className="text-xs text-blk-muted">
                    {tr("admin.schedule_view.zanyatiy", { countForDay: countForDay(i) })}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
            {slots().map((slot, slotIdx) => {
              const items = lessonsAt(activeDay, slotIdx);
              return (
                <Fragment key={slot.start}>
                  <div className="grid grid-cols-[140px_1fr] border-b border-blk-border last:border-0">
                    <div className="border-r border-blk-border px-5 py-4">
                      <div className="text-sm font-medium">
                        {tr("admin.institution_view.para", { value: slotIdx + 1 })}
                      </div>
                      <div className="mt-0.5 text-xs text-blk-muted tabular-nums">
                        {slot.start}–{slot.end}
                      </div>
                    </div>
                    <div className="p-2.5">
                      {items.length > 0 ? (
                        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                          {items.map((l) => (
                            <LessonCard
                              key={l.id}
                              lesson={l}
                              showGroup={showGroup}
                              conflicts={conflicts.byLesson.get(l.id)}
                              onEdit={() =>
                                setModal({ mode: "edit", lesson: l })
                              }
                              onDelete={() => handleDelete(l)}
                            />
                          ))}
                        </div>
                      ) : (
                        <div className="flex h-full min-h-[72px] items-center justify-between gap-4 rounded-xl px-3">
                          <span className="text-sm text-blk-muted">
                            {tr("common.week_schedule.net_zanyatiy")}
                          </span>
                          <AddSlotButton
                            onClick={() => openModal(activeDay, slotIdx)}
                            label={tr("admin.schedule_view.dobavit_zanyatie_para", { full: DAYS[activeDay].full, value: slotIdx + 1 })}
                            className="px-3 py-2"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  {slotIdx === lunchAfterSlot() && <LunchBreak />}
                </Fragment>
              );
            })}
          </div>
        </section>
      )}

      {modal && (
        <LessonModal
          key={modal.mode === "edit" ? modal.lesson.id : "create"}
          initial={
            modal.mode === "edit"
              ? {
                  day: modal.lesson.day,
                  slot: modal.lesson.slot,
                  group: modal.lesson.group,
                  subjectId: modal.lesson.subjectId,
                  type: modal.lesson.type,
                  teacherId: modal.lesson.teacherId,
                  roomId: modal.lesson.roomId,
                }
              : modal.initial
          }
          editId={modal.mode === "edit" ? modal.lesson.id : undefined}
          onClose={closeModal}
          onSubmit={handleSave}
        />
      )}

      {pendingImport && (
        <ScheduleImportModal
          {...pendingImport}
          onClose={() => setPendingImport(null)}
        />
      )}
      {copyFrom && (
        <CopyScheduleModal
          from={copyFrom}
          onClose={() => setCopyFrom(null)}
          onPick={(to) => {
            setCopyFrom(null);
            setPendingImport({
              title: tr("admin.schedule_view.kopirovanie_raspisaniya", { copyFrom, to }),
              fileName: tr("admin.schedule_view.raspisanie", { copyFrom }),
              rows: copyGroupRows(db, copyFrom, to),
              source: "copy",
              defaultMode: "replace",
            });
            setGroup(to);
          }}
        />
      )}
      {clearGroup && (
        <ClearScheduleModal
          group={clearGroup}
          onClose={() => setClearGroup(null)}
        />
      )}
    </main>
  );
}
