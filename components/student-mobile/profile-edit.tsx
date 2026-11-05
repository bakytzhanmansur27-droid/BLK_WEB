"use client";

import { LoaderCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useCurrentStudent } from "@/components/student/data";
import { fieldClass, primaryButtonClass } from "@/components/ui/modal";
import { NICKNAME_MAX, nicknameError } from "@/lib/data";
import { useMyProfile } from "./my-profile";
import { StudentPhotoEditor } from "@/components/student/student-photo";
import { tr } from "@/lib/i18n";

/** Редактирование профиля: фото и ник. ФИО — официальное, не меняется. */
export function ProfileEditScreen({ onDone }: { onDone: () => void }) {
  const { student } = useCurrentStudent();
  const { profile, update } = useMyProfile();
  const [nickname, setNickname] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const value = nickname ?? profile?.nickname ?? "";
  const error = nicknameError(value);
  const changed =
    nickname !== null && value.trim() !== (profile?.nickname ?? "");

  async function saveNickname() {
    if (error) return;
    setSaving(true);
    try {
      await update({ nickname: value });
      setNickname(null);
      toast.success(value.trim() ? tr("student.profile_edit.nik_sohranen") : tr("student.profile_edit.nik_ubran"));
      onDone();
    } catch (e) {
      toast.error(tr("student.profile_edit.nik_ne_sohranen"), { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="rounded-2xl bg-blk-card p-5">
        <StudentPhotoEditor />
      </section>

      <section className="rounded-2xl bg-blk-card p-4">
        <label className="text-sm font-medium" htmlFor="nickname">
          {tr("student.profile_edit.nik")}
        </label>
        <p className="mt-0.5 text-sm text-blk-muted">
          {tr("student.profile_edit.tolko_dlya_privetstviya_privet_v", { name: student.name })}
        </p>
        <input
          id="nickname"
          value={value}
          maxLength={NICKNAME_MAX + 5}
          onChange={(e) => setNickname(e.target.value)}
          placeholder={student.name.split(" ")[0]}
          aria-invalid={Boolean(error)}
          className={`${fieldClass} mt-3 ${error ? "border-[#ff5c8a]/60" : ""}`}
        />
        <div className="mt-1.5 flex justify-between text-sm">
          <span className={error ? "text-[#ff8fae]" : "text-blk-muted"}>
            {error ?? tr("student.profile_edit.2_20_simvolov_bez_ssylok")}
          </span>
          <span className="text-blk-muted tabular-nums">
            {value.trim().length}/{NICKNAME_MAX}
          </span>
        </div>
        <button
          type="button"
          onClick={() => void saveNickname()}
          disabled={!changed || Boolean(error) || saving}
          className={`${primaryButtonClass} mt-4 w-full justify-center disabled:opacity-50`}
        >
          {saving && <LoaderCircle className="size-4 animate-spin" />}
          {tr("student.profile_edit.sohranit_nik")}
        </button>
      </section>
    </div>
  );
}
