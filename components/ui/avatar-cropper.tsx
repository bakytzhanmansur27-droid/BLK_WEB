"use client";

import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Modal, ModalActions } from "@/components/ui/modal";
import { AVATAR_SIZE } from "@/lib/data";
import { tr } from "@/lib/i18n";

/**
 * Выбор и обрезка фото профиля в круг — общие для студента (мобилка) и
 * преподавателя (web и мобилка).
 */

/** Сторона круга в окне обрезки, px */
const VIEW = 260;
export const AVATAR_MAX_FILE_MB = 15;

type Crop = { zoom: number; x: number; y: number };
type Size = { w: number; h: number } | null;

/** Смещение не даёт открыть пустое место внутри круга */
function clampCrop(natural: Size, c: Crop): Crop {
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

/**
 * Обрезка в круг: перетаскивание и масштаб, на выходе JPEG AVATAR_SIZE²
 * (показывается кругом через rounded-full).
 */
export function AvatarCropper({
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

  // Колёсико — зум, только над кругом обрезки и пока окно открыто. Слушатель
  // не пассивный (нужен preventDefault, иначе страница прокрутится под
  // окном) и снимается вместе с окном.
  const viewRef = useRef<HTMLDivElement>(null);
  const naturalRef = useRef(natural);
  useEffect(() => {
    naturalRef.current = natural;
  });
  useEffect(() => {
    const el = viewRef.current;
    if (!el) return;
    function onWheel(e: WheelEvent) {
      e.preventDefault();
      setCrop((c) => {
        const zoom = Math.min(3, Math.max(1, c.zoom - e.deltaY * 0.002));
        return clampCrop(naturalRef.current, { ...c, zoom });
      });
    }
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Масштаб «закрыть круг целиком» × zoom
  const scale = natural
    ? (VIEW / Math.min(natural.w, natural.h)) * crop.zoom
    : 1;
  const clamp = (c: Crop) => clampCrop(natural, c);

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
      toast.error(tr("common.avatar_cropper.ne_udalos_obrabotat_foto"));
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
    <Modal title={tr("common.avatar_cropper.foto_profilya")} onClose={onClose} closeOnBackdrop={false}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (natural && !saving) void save();
        }}
      >
        <div className="flex flex-col items-center gap-4 px-6 py-5">
          <div
            ref={viewRef}
            className="relative touch-none overflow-hidden rounded-full bg-(--blk-surface) select-none"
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
                  tr("common.avatar_cropper.etot_format_foto_ne_podderzhivaetsya"),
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
          <label className="flex w-full items-center gap-3 text-sm text-blk-muted">
            {tr("common.avatar_cropper.masshtab")}
            <input
              type="range"
              min={1}
              max={3}
              step={0.01}
              value={crop.zoom}
              onChange={(e) =>
                setCrop(clamp({ ...crop, zoom: Number(e.target.value) }))
              }
              className="flex-1 accent-blk-accent"
            />
          </label>
          <p className="text-sm text-blk-muted">
            {tr("common.avatar_cropper.peretaschite_foto_chtoby_vybrat_chto")}
          </p>
        </div>
        <ModalActions
          submitLabel={tr("common.avatar_cropper.sohranit")}
          onCancel={onClose}
          pending={saving}
        />
      </form>
    </Modal>
  );
}

/** Проверка выбранного файла; ошибка — тостом, null — файл не годится. */
export function checkAvatarFile(f: File | undefined): File | null {
  if (!f) return null;
  if (!f.type.startsWith("image/")) {
    toast.error(tr("common.avatar_cropper.vyberite_foto_jpeg_png"));
    return null;
  }
  if (f.size > AVATAR_MAX_FILE_MB * 1024 * 1024) {
    toast.error(tr("common.avatar_cropper.foto_bolshe_mb", { AVATAR_MAX_FILE_MB }));
    return null;
  }
  return f;
}
