"use client";

import Image, { type ImageLoader } from "next/image";
import type { ReactNode } from "react";

/**
 * Знак Blvck.App — та же картинка, что иконка приложения (стеклянная книга с
 * «B»): public/icons/icon-v3-96.png и icon-v3-256.png из scripts/make-icons.mjs.
 * Скругление 22%, как у иконки на экране «Домой». Ставится СЛЕВА от
 * текстового логотипа (BlkLogo, «Blvck.App»), надпись не убирается — для этого
 * BlkLockup. Размеры: шапки и сайдбар — 28–32 px, вход и заставки — 56–72 px.
 *
 * Файлы отдаются как есть, без оптимизатора Next (он пережал бы PNG): loader
 * выбирает из двух готовых размеров — 96 до 96 px на экране (32 px × 3),
 * дальше 256. "use client": loader — функция, её нельзя передать из
 * серверного компонента в next/image.
 */
const BASE = "/icons/icon-v3";
const SMALL = 96;
const LARGE = 256;

const markLoader: ImageLoader = ({ src, width }) =>
  `${src}-${width <= SMALL ? SMALL : LARGE}.png`;

export function BlkMark({
  size = 32,
  className = "",
  eager = true,
}: {
  /** Сторона в CSS-пикселях. */
  size?: number;
  className?: string;
  /** Над первым экраном — грузить сразу (по умолчанию да). */
  eager?: boolean;
}) {
  return (
    <Image
      src={BASE}
      loader={markLoader}
      alt="Blvck.App"
      width={size}
      height={size}
      sizes={`${size}px`}
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      className={`shrink-0 rounded-[22%] select-none ${className}`}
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
