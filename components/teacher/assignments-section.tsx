"use client";

import {
  ClipboardCheck,
  FolderOpen,
  Inbox,
  Trash2,
  Upload,
} from "lucide-react";
import {
  useCallback,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { toastDataError } from "@/components/ui/data-error-toast";
import { selectClass } from "@/components/ui/modal";
import {
  ACCEPTED_MATERIALS,
  ALL_GROUPS,
  fileExtension,
  formatSize,
  MATERIAL_CATEGORIES,
  materialViews,
  MAX_MATERIAL_MB,
  submissionViews,
  type MaterialCategory,
  type MaterialView,
  type SubmissionStatus,
  type SubmissionView,
} from "./assignments-data";
import { formatShortDate } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { useTeacherGroups, useTeacherId } from "./data";
import { fileIcon } from "@/components/ui/file-icon";
import { useOpenFile } from "@/components/ui/use-open-file";
import { ReviewModal, type ReviewResult } from "./review-modal";
import { AssignmentsList } from "./assignments-list";

const statusStyles: Record<SubmissionStatus, string> = {
  "На проверке": "border-amber-400/20 bg-amber-400/10 text-amber-300",
  Проверено: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  "На доработке": "border-[#ff5c8a]/20 bg-[#ff5c8a]/10 text-[#ff8fae]",
};

const statusFilters: ("all" | SubmissionStatus)[] = [
  "all",
  "На проверке",
  "Проверено",
  "На доработке",
];

export function AssignmentsSection() {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const openFile = useOpenFile();
  const groups = useTeacherGroups();
  // Загружаемые прямо сейчас — поверх материалов из базы
  const [uploads, setUploads] = useState<MaterialView[]>([]);
  const [category, setCategory] = useState<MaterialCategory>("Лекция");
  const [target, setTarget] = useState(ALL_GROUPS);
  // "" — без задания; иначе файл станет ТЗ к заданию (группа — как у задания)
  const [assignmentId, setAssignmentId] = useState("");
  const [isDragging, setIsDragging] = useState(false);
  const [filter, setFilter] = useState<"all" | SubmissionStatus>("all");
  const [reviewing, setReviewing] = useState<SubmissionView | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const closeReview = useCallback(() => setReviewing(null), []);

  const materials = [...uploads, ...materialViews(db, teacherId)];
  const myAssignments = db.assignments
    .filter((a) => a.teacherId === teacherId)
    .sort(
      (a, b) =>
        a.group.localeCompare(b.group) ||
        Date.parse(b.deadline) - Date.parse(a.deadline),
    );
  const attachTo = myAssignments.find((a) => a.id === assignmentId) ?? null;

  function changeTarget(group: string) {
    setTarget(group);
    if (attachTo && attachTo.group !== group) setAssignmentId("");
  }

  function changeAssignment(id: string) {
    setAssignmentId(id);
    const a = myAssignments.find((x) => x.id === id);
    if (a) setTarget(a.group);
  }
  const submissions = submissionViews(db, teacherId);

  async function uploadOne(file: File) {
    const tempId = crypto.randomUUID();
    const setProgress = (progress: number) =>
      setUploads((prev) =>
        prev.map((u) => (u.id === tempId ? { ...u, progress } : u)),
      );
    setUploads((prev) => [
      {
        id: tempId,
        name: file.name,
        size: file.size,
        category,
        group: target,
        date: formatShortDate(new Date().toISOString()),
        progress: 0,
        storagePath: null,
        assignment: attachTo?.title ?? null,
      },
      ...prev,
    ]);
    try {
      await api.uploadMaterial(
        {
          file,
          category,
          group: target === ALL_GROUPS ? null : target,
          assignmentId: attachTo?.id ?? null,
        },
        setProgress,
      );
      toast.success("Материал загружен", {
        description: attachTo
          ? `${file.name} · ТЗ к «${attachTo.title}» · ${attachTo.group}`
          : `${file.name} · ${category} · ${target}`,
      });
    } catch (e) {
      toastDataError(e, `Материал «${file.name}» не загружен`);
    } finally {
      setUploads((prev) => prev.filter((u) => u.id !== tempId));
    }
  }

  function uploadFiles(files: File[]) {
    for (const file of files) {
      if (!ACCEPTED_MATERIALS.includes(fileExtension(file.name))) {
        toast.error("Неподдерживаемый формат", {
          description: `«${file.name}»: допустимы PDF, Word, PowerPoint, Excel, ZIP, TXT`,
        });
        continue;
      }
      if (file.size > MAX_MATERIAL_MB * 1024 * 1024) {
        toast.error("Файл слишком большой", {
          description: `«${file.name}» больше ${MAX_MATERIAL_MB} МБ`,
        });
        continue;
      }

      void uploadOne(file);
    }
  }

  function handleInputChange(e: ChangeEvent<HTMLInputElement>) {
    uploadFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setIsDragging(false);
    uploadFiles(Array.from(e.dataTransfer.files));
  }

  function handleZoneKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      inputRef.current?.click();
    }
  }

  async function removeMaterial(view: MaterialView) {
    let removed;
    try {
      removed = await api.deleteMaterial(view.id);
    } catch (e) {
      toastDataError(e, "Материал не удален");
      return;
    }
    toast.success("Материал удален", {
      description: view.name,
      action: {
        label: "Отменить",
        onClick: () =>
          api
            .restoreMaterial(removed)
            .catch((e) => toastDataError(e, "Не удалось восстановить")),
      },
    });
  }

  async function handleReview(result: ReviewResult) {
    if (!reviewing) return;
    const s = reviewing;
    try {
      await api.reviewSubmission(s.id, result);
    } catch (e) {
      toastDataError(e, "Проверка не сохранена");
      return;
    }
    setReviewing(null);
    if (result.decision === "accept") {
      toast.success(`Работа проверена · ${result.grade}/${s.maxScore}`, {
        description: `${s.student} · ${s.assignment}`,
      });
    } else {
      toast("Работа возвращена на доработку", {
        description: `${s.student} получит комментарий: «${result.comment}»`,
      });
    }
  }

  const visible = submissions.filter(
    (s) => filter === "all" || s.status === filter,
  );
  const countOf = (f: "all" | SubmissionStatus) =>
    submissions.filter((s) => f === "all" || s.status === f).length;

  return (
    <div className="flex flex-col gap-6">
      <AssignmentsList />

      {/* Materials */}
      <section className="rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
          <div className="flex items-center gap-3">
            <FolderOpen className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">Учебные материалы</h2>
            <span className="rounded-full bg-[#1f1f24] px-2 py-0.5 text-xs text-blk-muted">
              {materials.length}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Тип материала"
              value={category}
              onChange={(e) => setCategory(e.target.value as MaterialCategory)}
              className={`${selectClass} py-2`}
            >
              {MATERIAL_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select
              aria-label="Для группы"
              value={target}
              onChange={(e) => changeTarget(e.target.value)}
              className={`${selectClass} py-2`}
            >
              <option>{ALL_GROUPS}</option>
              {groups.map((g) => (
                <option key={g.id}>{g.id}</option>
              ))}
            </select>
            <select
              aria-label="К заданию"
              value={assignmentId}
              onChange={(e) => changeAssignment(e.target.value)}
              className={`${selectClass} max-w-64 py-2`}
            >
              <option value="">Без задания</option>
              {myAssignments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.group} · {a.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid gap-5 p-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <input
            ref={inputRef}
            type="file"
            multiple
            accept={ACCEPTED_MATERIALS.join(",")}
            onChange={handleInputChange}
            className="hidden"
          />
          <div
            role="button"
            tabIndex={0}
            aria-label="Загрузить учебные материалы"
            onClick={() => inputRef.current?.click()}
            onKeyDown={handleZoneKeyDown}
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`flex min-h-[220px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center transition-all outline-none focus-visible:border-blk-accent ${
              isDragging
                ? "border-blk-accent bg-blk-accent/5 shadow-[0_0_0_4px_color-mix(in_srgb,var(--color-blk-accent)_8%,transparent),0_12px_40px_-12px_color-mix(in_srgb,var(--color-blk-accent)_35%,transparent)]"
                : "border-[#3a3a42] bg-[#141417] hover:border-blk-accent/60"
            }`}
          >
            <div className="flex size-12 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
              <Upload
                className={`size-5 transition-transform ${isDragging ? "-translate-y-0.5" : ""}`}
              />
            </div>
            <p className="mt-4 font-medium">
              {isDragging
                ? "Отпустите файлы для загрузки"
                : "Перетащите материалы сюда"}
            </p>
            <p className="mt-1 text-sm text-blk-muted">
              или нажмите, чтобы выбрать на компьютере
            </p>
            <p className="mt-3 text-xs text-[#6b6b74]">
              PDF, Word, PowerPoint, Excel, ZIP · до {MAX_MATERIAL_MB} МБ ·
              можно несколько
            </p>
            <p className="mt-3 max-w-full truncate rounded-full border border-blk-border px-3 py-1 text-xs text-[#c9c9cf]">
              Загрузится как:{" "}
              <span className="text-blk-accent">{category}</span> · {target}
              {attachTo && <> · ТЗ к «{attachTo.title}»</>}
            </p>
          </div>

          <ul className="flex flex-col gap-2">
            {materials.map((m) => {
              const Icon = fileIcon(m.name);
              const uploading = m.progress !== null;
              return (
                <li
                  key={m.id}
                  className="flex items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-3"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#1f1f24] text-blk-accent">
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    {m.storagePath ? (
                      <button
                        type="button"
                        title="Скачать"
                        onClick={() =>
                          openFile("material", m.storagePath!, m.name)
                        }
                        className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                      >
                        {m.name}
                      </button>
                    ) : (
                      <div className="truncate text-sm font-medium">
                        {m.name}
                      </div>
                    )}
                    {uploading ? (
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#26262c]">
                          <div
                            className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-150"
                            style={{ width: `${m.progress}%` }}
                          />
                        </div>
                        <span className="text-[11px] text-blk-muted tabular-nums">
                          {Math.round(m.progress ?? 0)}%
                        </span>
                      </div>
                    ) : (
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-blk-muted">
                        <span className="text-blk-accent/90">{m.category}</span>
                        ·<span>{m.group}</span>·
                        {m.assignment && (
                          <>
                            <span className="max-w-48 truncate">
                              ТЗ: {m.assignment}
                            </span>
                            ·
                          </>
                        )}
                        <span>{formatSize(m.size)}</span>·<span>{m.date}</span>
                      </div>
                    )}
                  </div>
                  {!uploading && (
                    <button
                      type="button"
                      aria-label={`Удалить ${m.name}`}
                      onClick={() => removeMaterial(m)}
                      className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </li>
              );
            })}
            {materials.length === 0 && (
              <li className="rounded-xl border border-dashed border-blk-border px-4 py-10 text-center text-sm text-blk-muted">
                Материалов пока нет
              </li>
            )}
          </ul>
        </div>
      </section>

      {/* Submissions */}
      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
          <div className="flex items-center gap-3">
            <Inbox className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">Сданные работы</h2>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {statusFilters.map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  filter === f
                    ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                    : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                }`}
              >
                {f === "all" ? "Все" : f}{" "}
                <span className="text-blk-muted tabular-nums">
                  {countOf(f)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-6 font-medium">Студент</th>
                <th className="py-3.5 pr-4 font-medium">Группа</th>
                <th className="py-3.5 pr-4 font-medium">Файл</th>
                <th className="py-3.5 pr-4 font-medium">Дата сдачи</th>
                <th className="py-3.5 pr-4 font-medium">Статус</th>
                <th className="py-3.5 pr-4 font-medium">Оценка</th>
                <th className="py-3.5 pr-6 text-right font-medium">Действие</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => {
                const Icon = fileIcon(s.file);
                const pending = s.status === "На проверке";
                return (
                  <tr
                    key={s.id}
                    className="border-b border-blk-border/70 transition-colors last:border-0 hover:bg-[#17171b]"
                  >
                    <td className="py-3 pr-4 pl-6">
                      <div className="flex items-center gap-3">
                        <Avatar seed={s.studentId} name={s.student} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">
                            {s.student}
                          </div>
                          <div className="truncate text-xs text-blk-muted">
                            {s.assignment}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-[#e4e4e9]">{s.group}</td>
                    <td className="py-3 pr-4">
                      <div className="flex items-center gap-2">
                        <Icon className="size-4 shrink-0 text-blk-accent" />
                        <div className="min-w-0">
                          <div className="max-w-[180px] truncate text-[#e4e4e9]">
                            {s.file}
                          </div>
                          <div className="text-xs text-blk-muted">
                            {formatSize(s.size)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 pr-4">
                      <div className="text-[#e4e4e9] tabular-nums">
                        {s.submittedAt}
                      </div>
                      {s.late && (
                        <div className="text-xs text-amber-300">
                          с опозданием
                        </div>
                      )}
                    </td>
                    <td className="py-3 pr-4">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${statusStyles[s.status]}`}
                      >
                        <span className="size-1.5 rounded-full bg-current" />
                        {s.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4">
                      {s.grade !== null ? (
                        <span className="font-semibold tabular-nums">
                          {s.grade}
                          <span className="text-xs font-normal text-blk-muted">
                            {" "}
                            / {s.maxScore}
                          </span>
                        </span>
                      ) : (
                        <span className="text-blk-muted">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-6 text-right">
                      <button
                        type="button"
                        onClick={() => setReviewing(s)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                          pending
                            ? "bg-blk-accent text-[#1a1014] hover:bg-(--blk-accent-hover)"
                            : "border border-blk-border text-[#c9c9cf] hover:border-blk-accent/40 hover:text-blk-accent"
                        }`}
                      >
                        <ClipboardCheck className="size-3.5" />
                        {pending ? "Проверить" : "Изменить"}
                      </button>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-12 text-center text-sm text-blk-muted"
                  >
                    Работ с таким статусом нет
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {reviewing && (
        <ReviewModal
          key={reviewing.id}
          submission={reviewing}
          onClose={closeReview}
          onSubmit={handleReview}
        />
      )}
    </div>
  );
}
