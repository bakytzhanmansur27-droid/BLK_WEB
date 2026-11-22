"use client";

import Image, { type ImageLoader } from "next/image";
import type { ReactNode } from "react";

/**
 * Знак Blvck.App без фона — стеклянная книга с «B», розовые дуга и искра на
 * прозрачном фоне: public/icons/mark-v3-{96,256,512}.png (число — высота) из
 * scripts/make-icons.mjs. Иконки приложения (PWA, favicon, push) — отдельно,
 * с фоном. Ставится СЛЕВА от текстового логотипа (BlkLogo, «Blvck.App»),
 * надпись не убирается — для этого BlkLockup. Размер — по высоте: шапки и
 * сайдбар — 28–32 px, вход и заставки — 56–72 px; ширина — по пропорции знака.
 *
 * Файлы отдаются как есть, без оптимизатора Next (он пережал бы PNG): loader
 * берёт наименьший готовый файл не уже нужной ширины. "use client": loader —
 * функция, её нельзя передать из серверного компонента в next/image.
 */
const BASE = "/icons/mark-v3";
/** Высоты готовых файлов. */
const HEIGHTS = [96, 256, 512];
/** Ширина / высота знака — печатает scripts/make-icons.mjs. */
export const MARK_ASPECT = 1.0611;

const markLoader: ImageLoader = ({ src, width }) => {
  const h =
    HEIGHTS.find((h) => Math.round(h * MARK_ASPECT) >= width) ??
    HEIGHTS[HEIGHTS.length - 1];
  return `${src}-${h}.png`;
};

export function BlkMark({
  size = 32,
  className = "",
  eager = true,
}: {
  /** Высота в CSS-пикселях. */
  size?: number;
  className?: string;
  /** Над первым экраном — грузить сразу (по умолчанию да). */
  eager?: boolean;
}) {
  const width = Math.round(size * MARK_ASPECT);
  return (
    <Image
      src={BASE}
      loader={markLoader}
      alt="Blvck.App"
      width={width}
      height={size}
      sizes={`${width}px`}
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      className={`shrink-0 object-contain select-none ${className}`}
    />
  );
}

/** Знак слева от надписи, по центру по вертикали; зазор — gap-* в className. */
export function BlkLockup({
  size,
  className = "gap-2.5",
  markClassName,
  children,
}: {
  size: number;
  className?: string;
  markClassName?: string;
  children: ReactNode;
}) {
  return (
    <span className={`inline-flex items-center ${className}`}>
      <BlkMark size={size} className={markClassName} />
      {children}
    </span>
  );
}
