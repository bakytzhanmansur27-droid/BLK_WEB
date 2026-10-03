"use client";

import { Camera, LoaderCircle, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useCurrentStudent } from "@/components/student/data";
import { Avatar } from "@/components/ui/avatar";
import {
  Modal,
  ModalActions,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { AVATAR_SIZE, NICKNAME_MAX, nicknameError } from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { useMyProfile } from "./my-profile";

/** Сторона круга в окне обрезки, px */
const VIEW = 260;
const MAX_FILE_MB = 15;

type Crop = { zoom: number; x: number; y: number };

/**
 * Обрезка в круг: перетаскивание и масштаб, на выходе JPEG AVATAR_SIZE²
 * (показывается кругом через rounded-full).
 */
function AvatarCropper({
  file,
  onClose,
  onDone,
}: {
  file: File;
  onClose: () => void;
  onDone: (image: Blob) => Promise<void>;
}) {
  const [src] = useState(() => URL.createObjectURL(file));
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null);

  useEffect(() => () => URL.revokeObjectURL(src), [src]);

  // Масштаб «закрыть круг целиком» × zoom
  const scale = natural
    ? (VIEW / Math.min(natural.w, natural.h)) * crop.zoom
    : 1;
  /** Смещение не даёт открыть пустое место внутри круга */
  function clamp(c: Crop): Crop {
    if (!natural) return c;
    const s = (VIEW / Math.min(natural.w, natural.h)) * c.zoom;
    const maxX = Math.max(0, (natural.w * s - VIEW) / 2);
    const maxY = Math.max(0, (natural.h * s - VIEW) / 2);
    return {
      zoom: c.zoom,
      x: Math.min(maxX, Math.max(-maxX, c.x)),
      y: Math.min(maxY, Math.max(-maxY, c.y)),
    };
  }

  async function save() {
    const img = imgRef.current;
    if (!img || !natural) return;
    const canvas = document.createElement("canvas");
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const left = VIEW / 2 + crop.x - (natural.w * scale) / 2;
    const top = VIEW / 2 + crop.y - (natural.h * scale) / 2;
    ctx.drawImage(
      img,
      -left / scale,
      -top / scale,
      VIEW / scale,
      VIEW / scale,
      0,
      0,
      AVATAR_SIZE,
      AVATAR_SIZE,
    );
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.85),
    );
    if (!blob) {
      toast.error("Не удалось обработать фото");
      return;
    }
    setSaving(true);
    try {
      await onDone(blob);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="Фото профиля" onClose={onClose} closeOnBackdrop={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (natural && !saving) void save();
        }}
      >
        <div className="flex flex-col items-center gap-4 px-6 py-5">
          <div
            className="relative touch-none overflow-hidden rounded-full bg-[#17171b] select-none"
            style={{ width: VIEW, height: VIEW }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, crop };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              setCrop(
                clamp({
                  ...d.crop,
                  x: d.crop.x + e.clientX - d.x,
                  y: d.crop.y + e.clientY - d.y,
                }),
              );
            }}
            onPointerUp={() => (drag.current = null)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- локальный blob: для обрезки */}
            <img
              ref={imgRef}
              src={src}
              alt=""
              draggable={false}
              onLoad={(e) =>
                setNatural({
                  w: e.currentTarget.naturalWidth,
                  h: e.currentTarget.naturalHeight,
                })
              }
              onError={() => {
                toast.error(
                  "Этот формат фото не поддерживается — выберите JPEG или PNG",
                );
                onClose();
              }}
              className="pointer-events-none absolute max-w-none"
              style={
                natural
                  ? {
                      width: natural.w * scale,
                      height: natural.h * scale,
                      left: VIEW / 2 + crop.x - (natural.w * scale) / 2,
                      top: VIEW / 2 + crop.y - (natural.h * scale) / 2,
                    }
                  : { opacity: 0 }
              }
            />
          </div>
          <label className="flex w-full items-center gap-3 text-xs text-blk-muted">
            Масштаб
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={crop.zoom}
              onChange={(e) =>
                setCrop(clamp({ ...crop, zoom: Number(e.target.value) }))
              }
              className="flex-1 accent-[var(--blk-accent)]"
            />
          </label>
          <p className="text-xs text-blk-muted">
            Перетащите фото, чтобы выбрать, что попадёт в круг
          </p>
        </div>
        <ModalActions
          submitLabel="Сохранить"
          onCancel={onClose}
          pending={saving}
        />
      </form>
    </Modal>
  );
}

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
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      toast.error("Выберите фото (JPEG, PNG)");
      return;
    }
    if (f.size > MAX_FILE_MB * 1024 * 1024) {
      toast.error(`Фото больше ${MAX_FILE_MB} МБ`);
      return;
    }
    setFile(f);
  }

  async function uploadCropped(image: Blob) {
    try {
      await api.uploadAvatar(image);
      setFile(null);
      toast.success("Фото обновлено");
    } catch (e) {
      toast.error("Фото не сохранено", { description: (e as Error).message });
    }
  }

  async function removePhoto() {
    setRemoving(true);
    try {
      await api.removeAvatar();
      toast.success("Фото удалено — снова показываются инициалы");
    } catch (e) {
      toast.error("Фото не удалено", { description: (e as Error).message });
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
      toast.success(value.trim() ? "Ник сохранён" : "Ник убран");
      onDone();
    } catch (e) {
      toast.error("Ник не сохранён", { description: (e as Error).message });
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
            {student.avatarPath ? "Сменить фото" : "Загрузить фото"}
          </button>
          {student.avatarPath && (
            <button
              type="button"
              onClick={() => void removePhoto()}
              disabled={removing}
              className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-[#ff8fae] disabled:opacity-50"
            >
              <Trash2 className="size-4" />
              Удалить
            </button>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          aria-label="Фото профиля"
          hidden
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <p className="text-center text-[11px] text-blk-muted">
          Фото видят преподаватели в журнале и при отметке по QR
        </p>
      </section>

      <section className="rounded-2xl bg-blk-card p-4">
        <label className="text-sm font-medium" htmlFor="nickname">
          Ник
        </label>
        <p className="mt-0.5 text-xs text-blk-muted">
          Только для приветствия «Привет, …». В журналах, ведомостях и
          студенческом билете остаётся ФИО: {student.name}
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
        <div className="mt-1.5 flex justify-between text-[11px]">
          <span className={error ? "text-[#ff8fae]" : "text-blk-muted"}>
            {error ?? "2–20 символов, без ссылок. Пусто — имя из ФИО"}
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
          Сохранить ник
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
