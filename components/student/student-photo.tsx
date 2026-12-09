"use client";

import { Camera, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { AvatarCropper, checkAvatarFile } from "@/components/ui/avatar-cropper";
import { secondaryButtonClass } from "@/components/ui/modal";
import { useDataApi } from "@/lib/data/provider";
import { useCurrentStudent } from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Своё фото студента: сменить, удалить (настройки веба, профиль мобилки). */
export function StudentPhotoEditor() {
  const api = useDataApi();
  const { student } = useCurrentStudent();
  const [file, setFile] = useState<File | null>(null);
  const [removing, setRemoving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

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

  return (
    <div className="flex flex-col items-center gap-3">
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
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-[#ff8a94] disabled:opacity-50"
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
