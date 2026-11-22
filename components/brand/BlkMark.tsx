"use client";

import Image, { type ImageLoader } from "next/image";
import type { ReactNode } from "react";
import { BlkWordmark, type WordmarkSize } from "./BlkWordmark";

/**
 * Знак Blvck.App без фона — стеклянная книга с «B», розовые дуга и искра на
 * прозрачном фоне: public/icons/mark-v3-{96,256,512}.png (число — высота) из
 * scripts/make-icons.mjs. Иконки приложения (PWA, favicon, push) — отдельно,
 * с фоном. Ставится СЛЕВА от текстового логотипа (BlkWordmark, «Blvck.App»),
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
  decorative = false,
}: {
  /** Высота в CSS-пикселях. */
  size?: number;
  className?: string;
  /** Над первым экраном — грузить сразу (по умолчанию да). */
  eager?: boolean;
  /** Рядом с надписью «Blvck.App» — пустой alt, чтобы имя не читалось дважды. */
  decorative?: boolean;
}) {
  const width = Math.round(size * MARK_ASPECT);
  return (
    <Image
      src={BASE}
      loader={markLoader}
      alt={decorative ? "" : "Blvck.App"}
      width={width}
      height={size}
      sizes={`${width}px`}
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      className={`shrink-0 object-contain select-none ${className}`}
    />
  );
}

/** Высота знака и зазор до надписи для каждого размера BlkLockup. */
const LOCKUP: Record<WordmarkSize, { mark: number; gap: string }> = {
  xs: { mark: 16, gap: "gap-1.5" },
  sm: { mark: 22, gap: "gap-2" },
  md: { mark: 28, gap: "gap-2" },
  lg: { mark: 32, gap: "gap-2.5" },
  xl: { mark: 56, gap: "gap-3" },
};

/**
 * Знак слева от «Blvck.App», по центру по вертикали, зазор 8–12 px (xs — 6:
 * внутри строки текста), всё в одну строку. Размер — одним пропом: шапки и
 * сайдбар — lg, вход, 404 и техработы — xl, ID-карта — sm / md.
 * wordClassName — классы надписи (например, скрыть её в узкой колонке).
 *
 * Пока экраны не переведены: число в size + children — прежний вид
 * (знак + произвольная надпись).
 */
export function BlkLockup({
  size = "lg",
  className = "",
  markClassName,
  wordClassName,
  children,
}: {
  size?: WordmarkSize | number;
  className?: string;
  markClassName?: string;
  wordClassName?: string;
  children?: ReactNode;
}) {
  if (typeof size === "number") {
    return (
      <span className={`inline-flex items-center ${className || "gap-2.5"}`}>
        <BlkMark size={size} className={markClassName} />
        {children}
      </span>
    );
  }
  const { mark, gap } = LOCKUP[size];
  return (
    <span className={`inline-flex shrink-0 items-center whitespace-nowrap ${gap} ${className}`}>
      <BlkMark size={mark} className={markClassName} decorative />
      <BlkWordmark size={size} className={wordClassName} />
    </span>
  );
}
