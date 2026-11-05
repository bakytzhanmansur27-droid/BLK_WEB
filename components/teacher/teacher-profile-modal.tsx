"use client";

import { Modal, secondaryButtonClass } from "@/components/ui/modal";
import { TeacherPhotoEditor } from "./teacher-photo";
import { useCurrentTeacher } from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** «Профиль» в меню преподавателя: фото — своё, остальное только для чтения. */
export function TeacherProfileModal({ onClose }: { onClose: () => void }) {
  const { id, teacher, firstName } = useCurrentTeacher();
  const name = teacher?.name ?? firstName;
  const rows = [
    [valueLabel("ФИО"), name],
    [valueLabel("Должность"), valueLabel(teacher?.position)],
    [valueLabel("Кафедра"), teacher?.department],
    ["Email", teacher?.email],
  ].filter((r): r is [string, string] => Boolean(r[1]));

  return (
    <Modal title={tr("teacher.teacher_mobile_app.profil")} onClose={onClose}>
      <div className="flex flex-col gap-6 px-6 py-5">
        <TeacherPhotoEditor id={id} name={name} />
        <p className="text-center text-sm text-blk-muted">
          {tr("teacher.teacher_profile_modal.foto_jpeg_png_ili_webp")}
        </p>
        <dl className="divide-y divide-blk-border rounded-xl border border-blk-border text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-4 py-2.5">
              <dt className="text-blk-muted">{label}</dt>
              <dd data-selectable className="min-w-0 text-right break-words">
                {value}
              </dd>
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
          {tr("common.modal.zakryt")}
        </button>
      </div>
    </Modal>
  );
}
