"use client";

import { Camera, LoaderCircle, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useCurrentStudent } from "@/components/student/data";
import { Avatar } from "@/components/ui/avatar";
import { AvatarCropper, checkAvatarFile } from "@/components/ui/avatar-cropper";
import {
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { NICKNAME_MAX, nicknameError } from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { useMyProfile } from "./my-profile";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Редактирование профиля: фото и ник. ФИО — официальное, не меняется. */
export function ProfileEditScreen({ onDone }: { onDone: () => void }) {
  const api = useDataApi();
  const { student } = useCurrentStudent();
  const { profile, update } = useMyProfile();
  const [nickname, setNickname] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const value = nickname ?? profile?.nickname ?? "";
  const error = nicknameError(value);
  const changed =
    nickname !== null && value.trim() !== (profile?.nickname ?? "");

  function pick(f: File | undefined) {
    const ok = checkAvatarFile(f);
    if (ok) setFile(ok);
  }

  async function uploadCropped(image: Blob) {
    try {
      await api.uploadAvatar(image);
      setFile(null);
      toast.success(tr("student.profile_edit.foto_obnovleno"));
    } catch (e) {
      toast.error(tr("student.profile_edit.foto_ne_sohraneno"), { description: (e as Error).message });
    }
  }

  async function removePhoto() {
    setRemoving(true);
    try {
      await api.removeAvatar();
      toast.success(tr("student.profile_edit.foto_udaleno_snova_pokazyvayutsya_inicia"));
    } catch (e) {
      toast.error(tr("student.profile_edit.foto_ne_udaleno"), { description: (e as Error).message });
    } finally {
      setRemoving(false);
    }
  }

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
      <section className="flex flex-col items-center gap-3 rounded-2xl bg-blk-card p-5">
        <Avatar seed={student.id} name={student.name} size="lg" />
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className={secondaryButtonClass}
          >
            <Camera className="size-4" />
            {valueLabel(student.avatarPath ? tr("student.profile_edit.smenit_foto") : tr("student.profile_edit.zagruzit_foto"))}
          </button>
          {student.avatarPath && (
            <button
              type="button"
              onClick={() => void removePhoto()}
              disabled={removing}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-[#ff8fae] disabled:opacity-50"
            >
              <Trash2 className="size-4" />
              {tr("student.profile_edit.udalit")}
            </button>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          aria-label={tr("common.avatar_cropper.foto_profilya")}
          hidden
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <p className="text-center text-sm text-blk-muted">
          {tr("student.profile_edit.foto_vidyat_prepodavateli_v_zhurnale")}
        </p>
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

      {file && (
        <AvatarCropper
          file={file}
          onClose={() => setFile(null)}
          onDone={uploadCropped}
        />
      )}
    </div>
  );
}
