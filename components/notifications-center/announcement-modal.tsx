"use client";

import { Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  selectClass,
} from "@/components/ui/modal";
import { recipientCount } from "@/components/notifications/data";
import { useTeacherId } from "@/components/teacher/data";
import {
  DataError,
  NOTIFICATION_TYPES,
  teacherSubjectsByGroup,
  type NotificationType,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";

const TITLE_MAX = 80;
const MESSAGE_MAX = 500;

/**
 * Объявление преподавателя своей группе (RLS «teacher: send to own groups»).
 * В ленты студентов его разносит триггер notifications_fanout.
 */
export function AnnouncementModal({ onClose }: { onClose: () => void }) {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const groups = teacherSubjectsByGroup(db, teacherId).map((g) => g.group);
  const [group, setGroup] = useState(groups[0] ?? "");
  const [type, setType] = useState<NotificationType>("Инфо");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<{ title?: string; message?: string }>(
    {},
  );
  const [sending, setSending] = useState(false);
  const recipient = `group:${group}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    const next = {
      title: title.trim() ? undefined : "Введите заголовок",
      message: message.trim() ? undefined : "Введите текст объявления",
    };
    setErrors(next);
    if (next.title || next.message || !group) return;
    setSending(true);
    try {
      await api.sendNotification({
        title: title.trim(),
        message: message.trim(),
        type,
        recipient,
      });
      toast.success("Объявление отправлено", {
        description: `Группа ${group} · ${recipientCount(db, recipient)} студ.`,
      });
      onClose();
    } catch (err) {
      setSending(false);
      if (err instanceof DataError)
        toast.error("Объявление не отправлено", { description: err.message });
      else throw err;
    }
  }

  return (
    <Modal title="Объявление группе" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={sending} className="flex flex-col gap-4 px-6 py-5">
          {groups.length === 0 ? (
            <p className="text-sm text-blk-muted">
              У вас пока нет групп — объявления можно отправлять только своим
              группам.
            </p>
          ) : (
            <Field label="Группа">
              <select
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                className={selectClass}
              >
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
              <span className="flex items-center gap-1.5 text-xs text-blk-muted">
                <Users className="size-3.5" />
                Получат: {recipientCount(db, recipient)}
              </span>
            </Field>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">Тип</span>
            <div
              role="radiogroup"
              aria-label="Тип объявления"
              className="grid grid-cols-3 gap-2"
            >
              {NOTIFICATION_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={type === t}
                  onClick={() => setType(t)}
                  className={`rounded-xl border px-3 py-2 text-sm transition-colors ${
                    type === t
                      ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                      : "border-blk-border bg-[#17171b] text-[#c9c9cf] hover:text-blk-text"
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <Field label="Заголовок" error={errors.title}>
            <input
              value={title}
              maxLength={TITLE_MAX}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Например: Пара переносится"
              className={fieldClass}
            />
          </Field>
          <Field label="Текст" error={errors.message}>
            <textarea
              value={message}
              maxLength={MESSAGE_MAX}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              className={`${fieldClass} resize-none`}
            />
            <span className="self-end text-xs text-blk-muted tabular-nums">
              {message.length}/{MESSAGE_MAX}
            </span>
          </Field>
        </fieldset>
        <ModalActions
          submitLabel="Отправить"
          onCancel={onClose}
          pending={sending}
        />
      </form>
    </Modal>
  );
}
