"use client";

import { Camera, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { AvatarCropper, checkAvatarFile } from "@/components/ui/avatar-cropper";
import { secondaryButtonClass } from "@/components/ui/modal";
import { useDataApi } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Фото профиля преподавателя (миграция 20261109120000_teacher_avatar).
 * Путь к своему фото читается отдельным запросом и общий на кабинет: шапка
 * веба, вкладка «Настройки» и профиль мобилки показывают одно и то же.
 */
const store: { path: string | null | undefined; loading: boolean } = {
  path: undefined,
  loading: false,
};
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Путь к фото (null — нет или ещё грузится) и установка нового. */
export function useTeacherPhoto() {
  const api = useDataApi();
  const path = useSyncExternalStore(
    subscribe,
    () => store.path,
    () => undefined,
  );

  useEffect(() => {
    if (store.path !== undefined || store.loading) return;
    store.loading = true;
    api
      .getMyTeacherAvatar()
      .catch(() => null)
      .then((p) => {
        store.path = p;
        store.loading = false;
        emit();
      });
  }, [api]);

  return {
    path: path ?? null,
    set(next: string | null) {
      store.path = next;
      emit();
    },
  };
}

/** Фото и две кнопки: сменить, удалить. Остальной профиль не меняется. */
export function TeacherPhotoEditor({ id, name }: { id: string; name: string }) {
  const api = useDataApi();
  const { path, set } = useTeacherPhoto();
  const [file, setFile] = useState<File | null>(null);
  const [removing, setRemoving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  async function upload(image: Blob) {
    try {
      set(await api.uploadTeacherAvatar(image));
      setFile(null);
      toast.success(tr("teacher.teacher_photo.foto_obnovleno"));
    } catch (e) {
      toast.error(tr("teacher.teacher_photo.foto_ne_sohraneno"), { description: (e as Error).message });
    }
  }

  async function remove() {
    setRemoving(true);
    try {
      await api.removeTeacherAvatar();
      set(null);
      toast.success(tr("teacher.teacher_photo.foto_udaleno"));
    } catch (e) {
      toast.error(tr("teacher.teacher_photo.foto_ne_udaleno"), { description: (e as Error).message });
    } finally {
      setRemoving(false);
    }
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <Avatar seed={id} name={name} size="lg" photo={path} />
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className={secondaryButtonClass}
        >
          <Camera className="size-4" />
          {valueLabel(path ? tr("teacher.teacher_photo.smenit_foto") : tr("teacher.teacher_photo.zagruzit_foto"))}
        </button>
        {path && (
          <button
            type="button"
            onClick={() => void remove()}
            disabled={removing}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-[#ff8a94] disabled:opacity-50"
          >
            <Trash2 className="size-4" />
            {tr("teacher.teacher_photo.udalit")}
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
          const ok = checkAvatarFile(e.target.files?.[0]);
          if (ok) setFile(ok);
          e.target.value = "";
        }}
      />
      {file && (
        <AvatarCropper
          file={file}
          onClose={() => setFile(null)}
          onDone={upload}
        />
      )}
    </div>
  );
}
