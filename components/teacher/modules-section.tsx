"use client";

import {
  ArrowDown,
  ArrowUp,
  CalendarClock,
  CirclePlay,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  Layers,
  Monitor,
  Paperclip,
  Pencil,
  PencilRuler,
  Plus,
  ScanEye,
  Smartphone,
  Trash2,
  TriangleAlert,
  Upload,
  Users,
} from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useRef, useState, type ChangeEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { fileIcon } from "@/components/ui/file-icon";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { useOpenFile } from "@/components/ui/use-open-file";
import { YoutubePlayer } from "@/components/ui/youtube-player";
import {
  formatShortDate,
  subjectName,
  type Assignment,
  type Material,
  type Module,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { AssignmentModal } from "./assignment-modal";
import { AssignmentRosterModal } from "./assignment-roster-modal";
import {
  ACCEPTED_MATERIALS,
  fileExtension,
  formatSize,
  MAX_MATERIAL_MB,
  submissionViews,
  type SubmissionView,
} from "./assignments-data";
import { useTeacherId } from "./data";
import { ModuleCopyModal } from "./module-copy-modal";
import { ModuleModal } from "./module-modal";
import { ModuleVideoModal } from "./module-video-modal";
import {
  commonMaterials,
  moduleScopes,
  moduleViews,
  scopeKey,
  type ModuleAssignmentView,
  type ModuleView,
} from "./modules-data";
import { ReviewModal, type ReviewResult } from "./review-modal";
import { ReviewQueue } from "./review-queue";
import { useReviewSubmission } from "./use-review";
import { modulePreview } from "./module-preview-data";
import type { PreviewWidth } from "./module-preview";

/** «Как видит студент» — компоненты кабинета студента, грузятся по нажатию. */
const ModulePreview = dynamic(
  () => import("./module-preview").then((m) => m.ModulePreview),
  { ssr: false },
);

/** Ширина предпросмотра по умолчанию: на узком экране — телефон. */
const defaultWidth = (): PreviewWidth =>
  typeof window !== "undefined" &&
  window.matchMedia("(min-width: 768px)").matches
    ? "desktop"
    : "phone";

/** Сегмент переключателя: выбран — акцент. */
const segment = (on: boolean) =>
  `flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-sm transition-colors ${
    on
      ? "bg-blk-accent/15 text-blk-accent"
      : "text-blk-muted hover:text-blk-text"
  }`;
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Куда загружается файл: модуль или «Общее» дисциплины. */
type UploadTarget = { moduleId: string } | { common: true };
type Upload = { id: string; target: string; name: string; progress: number };

const COMMON = "common";
const targetKey = (t: UploadTarget) => ("moduleId" in t ? t.moduleId : COMMON);

const iconButton =
  "rounded-lg p-2 text-blk-muted transition-colors hover:bg-(--blk-surface-2) hover:text-blk-accent disabled:pointer-events-none disabled:opacity-30";
const dangerIconButton =
  "rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]";
const addButton = `${secondaryButtonClass} px-3 py-1.5`;

/**
 * «Модули»: преподаватель выбирает свою группу × дисциплину и ведёт модули
 * (порядок ↑↓, скрыть, копировать в другую группу, удалить), внутри — файлы,
 * видео YouTube и задания со списком группы; «Общее» — материалы для всех
 * групп; ниже — общая очередь «На проверке».
 */
export function ModulesSection() {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const scopes = moduleScopes(db, teacherId);
  const [picked, setPicked] = useState("");
  const scope = scopes.find((s) => s.key === picked) ?? scopes[0] ?? null;

  const [editing, setEditing] = useState<Module | "new" | null>(null);
  const [copying, setCopying] = useState<Module | null>(null);
  const [removing, setRemoving] = useState<ModuleView | null>(null);
  const [addingVideo, setAddingVideo] = useState<Module | null>(null);
  const [assignmentFor, setAssignmentFor] = useState<{
    module: Module;
    assignment?: Assignment;
  } | null>(null);
  const [removingAssignment, setRemovingAssignment] =
    useState<ModuleAssignmentView | null>(null);
  const [rosterFor, setRosterFor] = useState<Assignment | null>(null);
  const [reviewing, setReviewing] = useState<SubmissionView | null>(null);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const uploadTarget = useRef<UploadTarget | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const review = useReviewSubmission();
  const closeReview = useCallback(() => setReviewing(null), []);
  // «Редактор» / «Как видит студент» (только чтение, ничего не пишет)
  const [studentView, setStudentView] = useState(false);
  const [previewWidth, setPreviewWidth] = useState<PreviewWidth>("desktop");
  const [previewFocus, setPreviewFocus] = useState<string | null>(null);
  function openPreview(moduleId: string | null) {
    setPreviewWidth(defaultWidth());
    setPreviewFocus(moduleId);
    setStudentView(true);
  }

  const views = scope
    ? moduleViews(db, teacherId, scope.group, scope.subjectId)
    : [];
  const common = scope ? commonMaterials(db, teacherId, scope.subjectId) : [];

  function pickFiles(target: UploadTarget) {
    uploadTarget.current = target;
    inputRef.current?.click();
  }

  async function uploadOne(file: File, target: UploadTarget) {
    if (!scope) return;
    const id = crypto.randomUUID();
    const key = targetKey(target);
    setUploads((prev) => [
      ...prev,
      { id, target: key, name: file.name, progress: 0 },
    ]);
    try {
      await api.uploadMaterial(
        "moduleId" in target
          ? {
              file,
              category: "Лекция",
              group: scope.group,
              moduleId: target.moduleId,
            }
          : {
              file,
              category: "Лекция",
              group: null,
              subjectId: scope.subjectId,
            },
        (progress) =>
          setUploads((prev) =>
            prev.map((u) => (u.id === id ? { ...u, progress } : u)),
          ),
      );
      toast.success(tr("teacher.modules_section.fayl_zagruzhen"), { description: file.name });
    } catch (e) {
      toastDataError(e, tr("teacher.modules_section.fayl_ne_zagruzhen", { name: file.name }));
    } finally {
      setUploads((prev) => prev.filter((u) => u.id !== id));
    }
  }

  function handleFiles(e: ChangeEvent<HTMLInputElement>) {
    const target = uploadTarget.current;
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (!target) return;
    for (const file of files) {
      if (!ACCEPTED_MATERIALS.includes(fileExtension(file.name))) {
        toast.error(tr("teacher.assignment_modal.nepodderzhivaemyy_format"), {
          description: tr("teacher.assignment_modal.dopustimy_pdf_word_powerpoint_excel", { name: file.name }),
        });
        continue;
      }
      if (file.size > MAX_MATERIAL_MB * 1024 * 1024) {
        toast.error(tr("teacher.assignment_modal.fayl_slishkom_bolshoy"), {
          description: tr("teacher.assignment_modal.bolshe_mb", { name: file.name, MAX_MATERIAL_MB }),
        });
        continue;
      }
      void uploadOne(file, target);
    }
  }

  async function removeMaterial(m: Material) {
    let removed: Material;
    try {
      removed = await api.deleteMaterial(m.id);
    } catch (e) {
      toastDataError(e, tr("teacher.modules_section.fayl_ne_udalen"));
      return;
    }
    toast.success(tr("teacher.modules_section.fayl_udalen"), {
      description: m.name,
      action: {
        label: tr("teacher.modules_section.otmenit"),
        onClick: () =>
          api
            .restoreMaterial(removed)
            .catch((e) => toastDataError(e, tr("teacher.modules_section.ne_udalos_vosstanovit"))),
      },
    });
  }

  async function removeVideo(id: string, title: string) {
    try {
      await api.deleteModuleVideo(id);
      toast.success(tr("teacher.modules_section.video_udaleno"), { description: title });
    } catch (e) {
      toastDataError(e, tr("teacher.modules_section.video_ne_udaleno"));
    }
  }

  async function move(m: Module, delta: -1 | 1) {
    try {
      await api.moveModule(m.id, delta);
    } catch (e) {
      toastDataError(e, tr("teacher.modules_section.poryadok_ne_izmenen"));
    }
  }

  async function toggleHidden(m: Module) {
    try {
      await api.setModuleHidden(m.id, !m.hidden);
      toast.success(m.hidden ? tr("teacher.modules_section.modul_otkryt_studentam") : tr("teacher.modules_section.modul_skryt"), {
        description: m.hidden
          ? tr("teacher.modules_section.studenty_ego_vidyat", { title: m.title, group: m.group })
          : tr("teacher.modules_section.studenty_ego_ne_vidyat", { title: m.title }),
      });
    } catch (e) {
      toastDataError(e, tr("teacher.modules_section.modul_ne_izmenen"));
    }
  }

  function openReview(submissionId: string) {
    const view = submissionViews(db, teacherId).find(
      (s) => s.id === submissionId,
    );
    if (view) setReviewing(view);
  }

  async function handleReview(result: ReviewResult) {
    if (reviewing && (await review(reviewing, result))) setReviewing(null);
  }

  const uploadsOf = (key: string) => uploads.filter((u) => u.target === key);

  return (
    <div className="flex flex-col gap-6">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPTED_MATERIALS.join(",")}
        onChange={handleFiles}
        aria-label={tr("teacher.modules_section.vybrat_fayly")}
        className="hidden"
      />

      <section className="rounded-2xl border border-blk-border bg-blk-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
          <div className="flex items-center gap-3">
            <Layers className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">{tr("teacher.modules_section.moduli")}</h2>
            <span className="rounded-full bg-(--blk-surface-2) px-2 py-0.5 text-xs text-blk-muted">
              {views.length}
            </span>
          </div>
          {scope && (
            <div className="flex min-w-0 max-w-full flex-wrap gap-2">
              <select
                aria-label={tr("teacher.gradebook_section.gruppa_i_disciplina")}
                value={scope.key}
                onChange={(e) => setPicked(e.target.value)}
                className={`${selectClass} max-w-full py-2`}
              >
                {scopes.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <div
                role="group"
                aria-label={tr("teacher.module_preview.mode")}
                className="hidden items-center gap-1 rounded-xl border border-blk-border p-1 md:flex"
              >
                <button
                  type="button"
                  aria-pressed={!studentView}
                  onClick={() => setStudentView(false)}
                  className={segment(!studentView)}
                >
                  <PencilRuler className="size-4" />
                  {tr("teacher.module_preview.editor")}
                </button>
                <button
                  type="button"
                  aria-pressed={studentView}
                  onClick={() => (studentView ? undefined : openPreview(null))}
                  className={segment(studentView)}
                >
                  <ScanEye className="size-4" />
                  {tr("teacher.module_preview.student_view")}
                </button>
              </div>
              {studentView ? (
                <div
                  role="group"
                  aria-label={tr("teacher.module_preview.width")}
                  className="hidden items-center gap-1 rounded-xl border border-blk-border p-1 md:flex"
                >
                  <button
                    type="button"
                    aria-pressed={previewWidth === "phone"}
                    onClick={() => setPreviewWidth("phone")}
                    className={segment(previewWidth === "phone")}
                  >
                    <Smartphone className="size-4" />
                    {tr("teacher.module_preview.phone")}
                  </button>
                  <button
                    type="button"
                    aria-pressed={previewWidth === "desktop"}
                    onClick={() => setPreviewWidth("desktop")}
                    className={segment(previewWidth === "desktop")}
                  >
                    <Monitor className="size-4" />
                    {tr("teacher.module_preview.desktop")}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing("new")}
                  className={primaryButtonClass}
                >
                  <Plus className="size-4" />
                  {tr("teacher.assignment_modal.modul")}
                </button>
              )}
            </div>
          )}
        </div>

        {studentView && scope ? (
          <div className="p-5">
            <ModulePreview
              data={modulePreview(db, teacherId, scope.group, scope.subjectId)}
              width={previewWidth}
              focus={previewFocus}
              onBack={() => setStudentView(false)}
            />
          </div>
        ) : (
        <div className="flex flex-col gap-4 p-5">
          {!scope && (
            <p className="rounded-xl border border-dashed border-blk-border px-4 py-10 text-center text-sm text-blk-muted">
              {tr("teacher.modules_section.u_vas_poka_net_grupp")}
            </p>
          )}
          {scope && views.length === 0 && (
            <p className="rounded-xl border border-dashed border-blk-border px-4 py-10 text-center text-sm text-blk-muted">
              {tr("teacher.modules_section.u_po_etoy_discipline_moduley", { group: scope.group })}
            </p>
          )}
          {views.map((view, i) => (
            <ModuleCard
              key={view.module.id}
              view={view}
              first={i === 0}
              last={i === views.length - 1}
              uploads={uploadsOf(view.module.id)}
              onMove={(delta) => move(view.module, delta)}
              onToggleHidden={() => toggleHidden(view.module)}
              onEdit={() => setEditing(view.module)}
              onCopy={() => setCopying(view.module)}
              onPreview={() => openPreview(view.module.id)}
              onDelete={() => setRemoving(view)}
              onAddFile={() => pickFiles({ moduleId: view.module.id })}
              onAddVideo={() => setAddingVideo(view.module)}
              onAddAssignment={() => setAssignmentFor({ module: view.module })}
              onRemoveFile={removeMaterial}
              onRemoveVideo={removeVideo}
              onEditAssignment={(assignment) =>
                setAssignmentFor({ module: view.module, assignment })
              }
              onRemoveAssignment={setRemovingAssignment}
              onRoster={setRosterFor}
            />
          ))}

          {scope && (
            <CommonBlock
              subject={subjectName(db, scope.subjectId)}
              files={common}
              uploads={uploadsOf(COMMON)}
              onAdd={() => pickFiles({ common: true })}
              onRemove={removeMaterial}
            />
          )}
        </div>
        )}
      </section>

      <ReviewQueue />

      {editing && scope && (
        <ModuleModal
          group={editing === "new" ? scope.group : editing.group}
          subjectId={editing === "new" ? scope.subjectId : editing.subjectId}
          module={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {copying && (
        <ModuleCopyModal
          module={copying}
          onClose={() => setCopying(null)}
          onCopied={(copy) => setPicked(scopeKey(copy.group, copy.subjectId))}
        />
      )}
      {removing && (
        <DeleteModule view={removing} onClose={() => setRemoving(null)} />
      )}
      {addingVideo && (
        <ModuleVideoModal
          module={addingVideo}
          onClose={() => setAddingVideo(null)}
        />
      )}
      {assignmentFor && (
        <AssignmentModal
          key={assignmentFor.assignment?.id ?? "new"}
          module={assignmentFor.module}
          assignment={assignmentFor.assignment}
          onClose={() => setAssignmentFor(null)}
        />
      )}
      {removingAssignment && (
        <DeleteAssignment
          view={removingAssignment}
          onClose={() => setRemovingAssignment(null)}
        />
      )}
      {rosterFor && !reviewing && (
        <AssignmentRosterModal
          assignment={
            db.assignments.find((a) => a.id === rosterFor.id) ?? rosterFor
          }
          onClose={() => setRosterFor(null)}
          onReview={openReview}
        />
      )}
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

function ModuleCard({
  view,
  first,
  last,
  uploads,
  onMove,
  onToggleHidden,
  onEdit,
  onCopy,
  onPreview,
  onDelete,
  onAddFile,
  onAddVideo,
  onAddAssignment,
  onRemoveFile,
  onRemoveVideo,
  onEditAssignment,
  onRemoveAssignment,
  onRoster,
}: {
  view: ModuleView;
  first: boolean;
  last: boolean;
  uploads: Upload[];
  onMove: (delta: -1 | 1) => void;
  onToggleHidden: () => void;
  onEdit: () => void;
  onCopy: () => void;
  /** «Как видит студент» — предпросмотр с прокруткой к этому модулю */
  onPreview: () => void;
  onDelete: () => void;
  onAddFile: () => void;
  onAddVideo: () => void;
  onAddAssignment: () => void;
  onRemoveFile: (m: Material) => void;
  onRemoveVideo: (id: string, title: string) => void;
  onEditAssignment: (a: Assignment) => void;
  onRemoveAssignment: (a: ModuleAssignmentView) => void;
  onRoster: (a: Assignment) => void;
}) {
  const { module: m, files, videos, assignments } = view;
  const openFile = useOpenFile();
  const now = useNow();
  const [playing, setPlaying] = useState<string | null>(null);
  const empty =
    !files.length && !videos.length && !assignments.length && !uploads.length;

  return (
    <article
      aria-label={m.title}
      className={`rounded-2xl border bg-(--blk-surface-soft) ${m.hidden ? "border-dashed border-(--blk-border-strong)" : "border-blk-border"}`}
    >
      <header className="flex flex-wrap items-start gap-x-3 gap-y-2 px-4 pt-4">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-(--blk-surface-2) text-xs font-semibold text-blk-muted tabular-nums">
          {m.position}
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <h3 className="font-medium break-words">{m.title}</h3>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {m.checkpoint && (
              <span className="rounded-full border border-blk-accent/30 bg-blk-accent/10 px-2 py-0.5 text-xs text-blk-accent">
                {valueLabel(m.checkpoint)}
              </span>
            )}
            {m.hidden && (
              <span className="flex items-center gap-1 rounded-full border border-blk-border px-2 py-0.5 text-xs text-blk-muted">
                <EyeOff className="size-3" />
                {tr("common.blink_screen.skryt_ot_studentov")}
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center">
          <button
            type="button"
            aria-label={tr("teacher.module_preview.open", { title: m.title })}
            title={tr("teacher.module_preview.student_view")}
            onClick={onPreview}
            className={iconButton}
            data-module-preview-open
          >
            <ScanEye className="size-4" />
          </button>
          <button
            type="button"
            aria-label={tr("teacher.modules_section.vyshe", { title: m.title })}
            title={tr("teacher.modules_section.vyshe_2")}
            disabled={first}
            onClick={() => onMove(-1)}
            className={iconButton}
          >
            <ArrowUp className="size-4" />
          </button>
          <button
            type="button"
            aria-label={tr("teacher.modules_section.nizhe", { title: m.title })}
            title={tr("teacher.modules_section.nizhe_2")}
            disabled={last}
            onClick={() => onMove(1)}
            className={iconButton}
          >
            <ArrowDown className="size-4" />
          </button>
          <button
            type="button"
            aria-label={`${valueLabel(m.hidden ? tr("teacher.modules_section.otkryt_studentam") : tr("common.app_status.skryt"))}: ${m.title}`}
            title={m.hidden ? tr("teacher.modules_section.otkryt_studentam") : tr("teacher.modules_section.skryt_ot_studentov")}
            onClick={onToggleHidden}
            className={iconButton}
          >
            {m.hidden ? (
              <Eye className="size-4" />
            ) : (
              <EyeOff className="size-4" />
            )}
          </button>
          <button
            type="button"
            aria-label={tr("teacher.modules_section.kopirovat_v_druguyu_gruppu", { title: m.title })}
            title={tr("teacher.modules_section.kopirovat_v_druguyu_gruppu_2")}
            onClick={onCopy}
            className={iconButton}
          >
            <Copy className="size-4" />
          </button>
          <button
            type="button"
            aria-label={tr("teacher.modules_section.izmenit_modul", { title: m.title })}
            title={tr("teacher.review_queue.izmenit")}
            onClick={onEdit}
            className={iconButton}
          >
            <Pencil className="size-4" />
          </button>
          <button
            type="button"
            aria-label={tr("teacher.modules_section.udalit_modul", { title: m.title })}
            title={tr("teacher.teacher_photo.udalit")}
            onClick={onDelete}
            className={dangerIconButton}
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      </header>
      {m.description && (
        <p className="px-4 pt-2 pl-14 text-sm whitespace-pre-line text-blk-muted">
          {m.description}
        </p>
      )}

      <div className="flex flex-col gap-2 px-4 pt-3">
        {assignments.map((v) => {
          const a = v.assignment;
          const closed =
            now !== null && Date.parse(a.deadline) <= now.getTime();
          return (
            <div
              key={a.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-3"
            >
              <ClipboardList className="size-4 shrink-0 text-blk-accent" />
              <div className="min-w-0 flex-1 basis-56">
                <div className="truncate text-sm font-medium">{a.title}</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-blk-muted">
                  <span className="flex items-center gap-1">
                    <CalendarClock className="size-3.5" />
                    {v.deadline}
                  </span>
                  ·<span>{tr("teacher.modules_section.maks", { maxScore: a.maxScore })}</span>
                  {v.files.length > 0 && (
                    <>
                      ·
                      <span className="flex items-center gap-1">
                        <Paperclip className="size-3.5" />
                        {v.files.length}
                      </span>
                    </>
                  )}
                  {now && (
                    <>
                      ·
                      <span className={closed ? "" : "text-emerald-300"}>
                        {valueLabel(closed ? tr("teacher.modules_section.dedlayn_proshel") : tr("teacher.modules_section.aktivno"))}
                      </span>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRoster(a)}
                aria-label={tr("teacher.modules_section.raboty_po_zadaniyu", { title: a.title })}
                className="flex items-center gap-1.5 rounded-lg border border-blk-border px-3 py-1.5 text-sm tabular-nums transition-colors hover:border-blk-accent/40"
              >
                <Users className="size-3.5 text-blk-muted" />
                {tr("common.teacher_reports_data.sdali")}{" "}<span className="font-semibold">{v.submitted}</span>
                <span className="text-blk-muted">{tr("teacher.modules_section.iz", { students: v.students })}</span>
                {v.toReview > 0 && (
                  <span className="ml-1 text-xs text-amber-300">
                    {tr("teacher.modules_section.na_proverke", { toReview: v.toReview })}
                  </span>
                )}
              </button>
              <div className="flex">
                <button
                  type="button"
                  aria-label={tr("teacher.modules_section.redaktirovat_zadanie", { title: a.title })}
                  onClick={() => onEditAssignment(a)}
                  className={iconButton}
                >
                  <Pencil className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label={tr("teacher.modules_section.udalit_zadanie", { title: a.title })}
                  onClick={() => onRemoveAssignment(v)}
                  className={dangerIconButton}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            </div>
          );
        })}

        {files.map((f) => {
          const Icon = fileIcon(f.name);
          return (
            <div
              key={f.id}
              className="flex items-center gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5"
            >
              <Icon className="size-4 shrink-0 text-blk-accent" />
              <button
                type="button"
                title={tr("teacher.modules_section.skachat")}
                onClick={() => openFile("material", f.storagePath, f.name)}
                className="min-w-0 flex-1 truncate text-left text-sm hover:underline"
              >
                {f.name}
              </button>
              <span className="shrink-0 text-xs text-blk-muted">
                {formatSize(f.size)} · {formatShortDate(f.createdAt)}
              </span>
              <button
                type="button"
                aria-label={tr("teacher.modules_section.udalit", { name: f.name })}
                onClick={() => onRemoveFile(f)}
                className={dangerIconButton}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          );
        })}
        {uploads.map((u) => (
          <UploadRow key={u.id} upload={u} />
        ))}

        {videos.map((v) => (
          <div
            key={v.id}
            className="rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5"
          >
            <div className="flex items-center gap-3">
              <CirclePlay className="size-4 shrink-0 text-blk-accent" />
              <button
                type="button"
                aria-expanded={playing === v.id}
                onClick={() => setPlaying(playing === v.id ? null : v.id)}
                className="min-w-0 flex-1 truncate text-left text-sm hover:underline"
              >
                {v.title}
              </button>
              <span className="shrink-0 text-xs text-blk-muted">YouTube</span>
              <button
                type="button"
                aria-label={tr("teacher.modules_section.udalit_video", { title: v.title })}
                onClick={() => onRemoveVideo(v.id, v.title)}
                className={dangerIconButton}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            {playing === v.id && (
              <div className="mt-2.5 max-w-xl">
                <YoutubePlayer youtubeId={v.youtubeId} title={v.title} />
              </div>
            )}
          </div>
        ))}

        {empty && (
          <p className="rounded-xl border border-dashed border-blk-border px-4 py-4 text-center text-sm text-blk-muted">
            {tr("teacher.modules_section.modul_pust_dobavte_fayl_video")}
          </p>
        )}
      </div>

      <footer className="flex flex-wrap gap-2 px-4 py-4">
        <button type="button" onClick={onAddFile} className={addButton}>
          <Upload className="size-4" />
          {tr("teacher.review_queue.fayl")}
        </button>
        <button type="button" onClick={onAddVideo} className={addButton}>
          <CirclePlay className="size-4" />
          {tr("teacher.module_video_modal.video_youtube")}
        </button>
        <button type="button" onClick={onAddAssignment} className={addButton}>
          <Plus className="size-4" />
          {tr("teacher.modules_section.zadanie")}
        </button>
      </footer>
    </article>
  );
}

function UploadRow({ upload }: { upload: Upload }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5">
      <Upload className="size-4 shrink-0 text-blk-accent" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm">{upload.name}</div>
        <div className="mt-1.5 flex items-center gap-2">
          <div className="h-1 flex-1 overflow-hidden rounded-full bg-(--blk-track)">
            <div
              className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent transition-[width] duration-150"
              style={{ width: `${upload.progress}%` }}
            />
          </div>
          <span className="text-[11px] text-blk-muted tabular-nums">
            {Math.round(upload.progress)}%
          </span>
        </div>
      </div>
    </div>
  );
}

/** «Общее»: материалы для всех групп преподавателя по дисциплине. */
function CommonBlock({
  subject,
  files,
  uploads,
  onAdd,
  onRemove,
}: {
  subject: string;
  files: Material[];
  uploads: Upload[];
  onAdd: () => void;
  onRemove: (m: Material) => void;
}) {
  const openFile = useOpenFile();
  return (
    <article
      aria-label={tr("teacher.modules_section.obschee")}
      className="rounded-2xl border border-blk-border bg-(--blk-surface-soft) p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FolderOpen className="size-4 text-blk-accent" />
          <h3 className="font-medium">{tr("teacher.modules_section.obschee")}</h3>
          <span className="text-xs text-blk-muted">
            {tr("teacher.modules_section.dlya_vseh_vashih_grupp", { subject })}
          </span>
        </div>
        <button type="button" onClick={onAdd} className={addButton}>
          <Upload className="size-4" />
          {tr("teacher.review_queue.fayl")}
        </button>
      </div>
      <div className="mt-3 flex flex-col gap-2">
        {files.map((f) => {
          const Icon = fileIcon(f.name);
          return (
            <div
              key={f.id}
              className="flex items-center gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5"
            >
              <Icon className="size-4 shrink-0 text-blk-accent" />
              <button
                type="button"
                title={tr("teacher.modules_section.skachat")}
                onClick={() => openFile("material", f.storagePath, f.name)}
                className="min-w-0 flex-1 truncate text-left text-sm hover:underline"
              >
                {f.name}
              </button>
              <span className="shrink-0 text-xs text-blk-muted">
                {formatSize(f.size)}
              </span>
              <button
                type="button"
                aria-label={tr("teacher.modules_section.udalit", { name: f.name })}
                onClick={() => onRemove(f)}
                className={dangerIconButton}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          );
        })}
        {uploads.map((u) => (
          <UploadRow key={u.id} upload={u} />
        ))}
        {!files.length && !uploads.length && (
          <p className="text-sm text-blk-muted">
            {tr("teacher.modules_section.sillabus_pravila_kursa_to_chto")}
          </p>
        )}
      </div>
    </article>
  );
}

const dangerButton =
  "flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-(--blk-on-accent) transition-colors hover:bg-[#ff8fae] disabled:cursor-wait disabled:opacity-80";

function DeleteModule({
  view,
  onClose,
}: {
  view: ModuleView;
  onClose: () => void;
}) {
  const api = useDataApi();
  const [pending, submit] = usePendingSubmit();
  const works = view.assignments.reduce((n, a) => n + a.all, 0);
  const parts = [
    view.files.length && tr("teacher.modules_section.faylov", { count: view.files.length }),
    view.videos.length && tr("teacher.modules_section.video", { count: view.videos.length }),
    view.assignments.length && tr("teacher.modules_section.zadaniy", { count: view.assignments.length }),
  ].filter(Boolean);

  function remove() {
    void submit(async () => {
      try {
        await api.deleteModule(view.module.id);
      } catch (e) {
        toastDataError(e, tr("teacher.modules_section.modul_ne_udalen"));
        return;
      }
      toast.success(tr("teacher.modules_section.modul_udalen"), { description: view.module.title });
      onClose();
    });
  }

  return (
    <Modal title={tr("teacher.modules_section.udalit_modul_2")} onClose={onClose}>
      <div className="flex flex-col gap-3 px-6 py-5 text-sm">
        <p>
          «{view.module.title}» · {view.module.group}
        </p>
        <p className="text-blk-muted">
          {parts.length
            ? tr("teacher.modules_section.vmeste_s_modulem_udalitsya_vse", { join: parts.join(", ") })
            : tr("teacher.modules_section.modul_pust")}
        </p>
        {works > 0 && (
          <p className="flex gap-2 rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06] px-3 py-2.5 text-[#ff8fae]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              {tr("teacher.modules_section.sdano_rabot_oni_udalyatsya_vmeste", { works })}
            </span>
          </p>
        )}
      </div>
      <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          className={secondaryButtonClass}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={remove}
          className={dangerButton}
        >
          <Trash2 className="size-4" />
          {tr("teacher.teacher_photo.udalit")}
        </button>
      </div>
    </Modal>
  );
}

function DeleteAssignment({
  view,
  onClose,
}: {
  view: ModuleAssignmentView;
  onClose: () => void;
}) {
  const api = useDataApi();
  const db = useDatabase();
  const [pending, submit] = usePendingSubmit();
  const a = view.assignment;
  const graded = db.submissions.filter(
    (s) => s.assignmentId === a.id && s.status === "Проверено",
  ).length;

  function remove() {
    void submit(async () => {
      try {
        await api.deleteAssignment(a.id);
      } catch (e) {
        toastDataError(e, tr("teacher.modules_section.zadanie_ne_udaleno"));
        return;
      }
      toast.success(tr("teacher.modules_section.zadanie_udaleno"), {
        description: `${a.title} · ${a.group}`,
      });
      onClose();
    });
  }

  return (
    <Modal title={tr("teacher.modules_section.udalit_zadanie_2")} onClose={onClose}>
      <div className="flex flex-col gap-3 px-6 py-5 text-sm">
        <p>
          «{a.title}» · {a.group} · {subjectName(db, a.subjectId)}
        </p>
        {view.all > 0 ? (
          <p className="flex gap-2 rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06] px-3 py-2.5 text-[#ff8fae]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              {tr("teacher.modules_section.uzhe_sdano_rabot", { all: view.all })}
              {graded > 0 && <>{tr("teacher.modules_section.iz_nih_oceneno", { graded })}</>}{tr("teacher.modules_section.oni_udalyatsya_vmeste_s_faylami")}
            </span>
          </p>
        ) : (
          <p className="text-blk-muted">
            {tr("teacher.modules_section.sdannyh_rabot_net_zadanie_ischeznet")}
          </p>
        )}
        {view.files.length > 0 && (
          <p className="text-xs text-blk-muted">
            {tr("teacher.modules_section.fayly_zadaniya_ostanutsya_v_module", { count: view.files.length })}
          </p>
        )}
      </div>
      <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          className={secondaryButtonClass}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={remove}
          className={dangerButton}
        >
          <Trash2 className="size-4" />
          {tr("teacher.teacher_photo.udalit")}
        </button>
      </div>
    </Modal>
  );
}
