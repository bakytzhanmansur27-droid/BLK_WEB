"use client";

import { StudentPhotoEditor } from "@/components/student/student-photo";

/** Редактирование профиля: фото. ФИО — официальное, не меняется. */
export function ProfileEditScreen() {
  return (
    <section className="rounded-2xl bg-blk-card p-5">
      <StudentPhotoEditor />
    </section>
  );
}
