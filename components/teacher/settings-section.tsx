"use client";

import { CabinetSettings } from "@/components/settings/cabinet-settings";
import { ProfileRows } from "@/components/settings/settings-card";
import { TEACHER_NOTIFY_KINDS } from "@/lib/data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";
import { useCurrentTeacher } from "./data";
import { TeacherPhotoEditor } from "./teacher-photo";

/** Вкладка «Настройки»: фото своё, остальной профиль — только для чтения. */
export function SettingsSection() {
  const { id, teacher, firstName } = useCurrentTeacher();
  const name = teacher?.name ?? firstName;
  return (
    <CabinetSettings
      notifyKinds={TEACHER_NOTIFY_KINDS}
      profile={
        <div className="flex flex-col gap-5">
          <TeacherPhotoEditor id={id} name={name} />
          <p className="text-center text-sm text-blk-muted">
            {tr("teacher.teacher_profile_modal.foto_jpeg_png_ili_webp")}
          </p>
          <ProfileRows
            rows={[
              [valueLabel("ФИО"), name],
              [valueLabel("Должность"), valueLabel(teacher?.position)],
              [valueLabel("Кафедра"), teacher?.department],
              ["Email", teacher?.email],
            ]}
          />
        </div>
      }
    />
  );
}
