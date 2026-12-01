"use client";

import { CabinetSettings } from "@/components/settings/cabinet-settings";
import { ProfileRows } from "@/components/settings/settings-card";
import { STUDENT_NOTIFY_KINDS } from "@/lib/data";
import { valueLabel } from "@/lib/i18n/values";
import { useCurrentStudent } from "./data";
import { StudentPhotoEditor } from "./student-photo";

/** Вкладка «Настройки»: фото своё, ФИО, группа и email — только для чтения. */
export function SettingsTab() {
  const { student, groupLine } = useCurrentStudent();
  return (
    <CabinetSettings
      notifyKinds={STUDENT_NOTIFY_KINDS}
      backgrounds
      profile={
        <div className="flex flex-col gap-5">
          <StudentPhotoEditor />
          <ProfileRows
            rows={[
              [valueLabel("ФИО"), student.name],
              [valueLabel("Группа"), groupLine],
              ["Email", student.email],
            ]}
          />
        </div>
      }
    />
  );
}
