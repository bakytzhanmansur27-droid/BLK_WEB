"use client";

import {
  CalendarClock,
  ClipboardList,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { assignmentViews, type AssignmentView } from "./assignments-data";
import { AssignmentModal } from "./assignment-modal";
import { useTeacherId } from "./data";

/** Мои задания по группам: сдано «12 из 25», срок, статус; правка и удаление. */
export function AssignmentsList() {
  const db = useDatabase();
  const teacherId = useTeacherId();
  const now = useNow();
  // undefined — закрыто, null — новое задание
  const [editing, setEditing] = useState<AssignmentView | null | undefined>();
  const [removing, setRemoving] = useState<AssignmentView | null>(null);
  const closeEdit = useCallback(() => setEditing(undefined), []);
  const closeRemove = useCallback(() => setRemoving(null), []);

  const views = assignmentViews(db, teacherId);
  const groups = [...new Set(views.map((v) => v.group))];

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <div className="flex items-center gap-3">
          <ClipboardList className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">Мои задания</h2>
          <span className="rounded-full bg-[#1f1f24] px-2 py-0.5 text-xs text-blk-muted">
            {views.length}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setEditing(null)}
          className={primaryButtonClass}
        >
          <Plus className="size-4" />
          Новое задание
        </button>
      </div>

      <div className="flex flex-col gap-5 p-5">
        {groups.map((group) => (
          <div key={group}>
            <h3 className="mb-2 px-1 text-xs font-medium tracking-wide text-blk-muted uppercase">
              {group}
            </h3>
            <ul className="flex flex-col gap-2">
              {views
                .filter((v) => v.group === group)
                .map((v) => {
                  const closed =
                    now !== null && Date.parse(v.deadlineAt) <= now.getTime();
                  return (
                    <li
                      key={v.id}
                      className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-blk-border bg-[#17171b] px-4 py-3"
                    >
                      <div className="min-w-0 flex-1 basis-64">
                        <div className="truncate text-sm font-medium">
                          {v.title}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-blk-muted">
                          <span>{v.subject}</span>·
                          <span className="flex items-center gap-1">
                            <CalendarClock className="size-3.5" />
                            {v.deadline}
                          </span>
                          ·<span>макс. {v.maxScore}</span>
                          {v.files > 0 && (
                            <>
                              ·
                              <span className="flex items-center gap-1">
                                <Paperclip className="size-3.5" />
                                {v.files}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                      <div
                        className="text-sm tabular-nums"
                        title={`Сдали ${v.submitted} из ${v.students} студентов группы`}
                      >
                        <span className="font-semibold">{v.submitted}</span>
                        <span className="text-blk-muted"> из {v.students}</span>
                        {v.toReview > 0 && (
                          <span className="ml-2 text-xs text-amber-300">
                            {v.toReview} на проверке
                          </span>
                        )}
                      </div>
                      {now && (
                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap ${
                            closed
                              ? "border-blk-border text-blk-muted"
                              : "border-emerald-400/20 bg-emerald-400/10 text-emerald-300"
                          }`}
                        >
                          {closed ? "Дедлайн прошёл" : "Активно"}
                        </span>
                      )}
                      <div className="flex gap-1">
                        <button
                          type="button"
                          aria-label={`Редактировать ${v.title}`}
                          onClick={() => setEditing(v)}
                          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#1f1f24] hover:text-blk-accent"
                        >
                          <Pencil className="size-4" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Удалить ${v.title}`}
                          onClick={() => setRemoving(v)}
                          className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
            </ul>
          </div>
        ))}
        {views.length === 0 && (
          <p className="rounded-xl border border-dashed border-blk-border px-4 py-10 text-center text-sm text-blk-muted">
            Заданий пока нет — нажмите «Новое задание»
          </p>
        )}
      </div>

      {editing !== undefined && (
        <AssignmentModal
          key={editing?.id ?? "new"}
          assignment={
            editing
              ? db.assignments.find((a) => a.id === editing.id)
              : undefined
          }
          onClose={closeEdit}
        />
      )}
      {removing && <DeleteAssignment view={removing} onClose={closeRemove} />}
    </section>
  );
}

function DeleteAssignment({
  view,
  onClose,
}: {
  view: AssignmentView;
  onClose: () => void;
}) {
  const api = useDataApi();
  const [pending, submit] = usePendingSubmit();

  function remove() {
    void submit(async () => {
      try {
        await api.deleteAssignment(view.id);
      } catch (e) {
        toastDataError(e, "Задание не удалено");
        return;
      }
      toast.success("Задание удалено", {
        description: `${view.title} · ${view.group}`,
      });
      onClose();
    });
  }

  return (
    <Modal title="Удалить задание?" onClose={onClose}>
      <div className="flex flex-col gap-3 px-6 py-5 text-sm">
        <p>
          «{view.title}» · {view.group} · {view.subject}
        </p>
        {view.all > 0 ? (
          <p className="flex gap-2 rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06] px-3 py-2.5 text-[#ff8fae]">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            <span>
              Уже сдано работ: {view.all}
              {view.graded > 0 && <>, из них оценено {view.graded}</>}. Они
              удалятся вместе с файлами и оценками — восстановить будет нельзя.
            </span>
          </p>
        ) : (
          <p className="text-blk-muted">
            Сданных работ нет. Задание исчезнет у студентов группы.
          </p>
        )}
        {view.files > 0 && (
          <p className="text-xs text-blk-muted">
            Прикреплённые файлы ({view.files}) останутся в «Учебных материалах».
          </p>
        )}
      </div>
      <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          className={secondaryButtonClass}
        >
          Отмена
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={remove}
          className="flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-[#1a1014] transition-colors hover:bg-[#ff8fae] disabled:cursor-wait disabled:opacity-80"
        >
          <Trash2 className="size-4" />
          Удалить
        </button>
      </div>
    </Modal>
  );
}
