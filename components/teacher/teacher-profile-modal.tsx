"use client";

import { Modal, secondaryButtonClass } from "@/components/ui/modal";
import { TeacherPhotoEditor } from "./teacher-photo";
import { useCurrentTeacher } from "./data";

/** «Профиль» в меню преподавателя: фото — своё, остальное только для чтения. */
export function TeacherProfileModal({ onClose }: { onClose: () => void }) {
  const { id, teacher, firstName } = useCurrentTeacher();
  const name = teacher?.name ?? firstName;
  const rows = [
    ["ФИО", name],
    ["Должность", teacher?.position],
    ["Кафедра", teacher?.department],
    ["Email", teacher?.email],
  ].filter((r): r is [string, string] => Boolean(r[1]));

  return (
    <Modal title="Профиль" onClose={onClose}>
      <div className="flex flex-col gap-6 px-6 py-5">
        <TeacherPhotoEditor id={id} name={name} />
        <p className="text-center text-sm text-blk-muted">
          Фото JPEG, PNG или WebP — после обрезки до 1 МБ. Остальные данные
          меняет администратор.
        </p>
        <dl className="divide-y divide-blk-border rounded-xl border border-blk-border text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-4 py-2.5">
              <dt className="text-blk-muted">{label}</dt>
              <dd className="min-w-0 text-right break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex justify-end border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          className={secondaryButtonClass}
        >
          Закрыть
        </button>
      </div>
    </Modal>
  );
}
