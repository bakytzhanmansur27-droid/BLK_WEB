import type { ComponentProps, ElementType, ReactNode } from "react";

/** Неоновая кромка: 1.5px, ярко по углам, гаснет к серединам сторон. */
export function NeonRim() {
  return <span aria-hidden className="g-rim" />;
}

/** Цветные размытые пятна за кабинетом студента. */
export function Aurora() {
  return <div aria-hidden className="g-aurora" />;
}

type GlassProps<T extends ElementType> = {
  as?: T;
  /**
   * Настоящее размытие (backdrop-filter). Только большим контейнерам: шапка,
   * остров, главная карточка; не больше трёх-четырёх на экран. Не внутри него
   * рендерить Modal: backdrop-filter ломает position: fixed.
   */
  blur?: boolean;
  /** Неон: не больше 1–2 элементов на экран */
  neon?: boolean;
  /** Просроченное: красная кромка, от акцента не зависит */
  danger?: boolean;
  children?: ReactNode;
} & Omit<ComponentProps<T>, "as" | "children">;

/** Поверхность из стекла. Радиус и отступы — через className. */
export function Glass<T extends ElementType = "div">({
  as,
  blur = false,
  neon = false,
  danger = false,
  className = "",
  children,
  ...props
}: GlassProps<T>) {
  const Tag: ElementType = as ?? "div";
  const material = neon ? "g-neon" : "g-surface";
  return (
    <Tag
      {...props}
      className={`${material} ${danger ? "g-danger-tint" : ""} ${blur ? "g-blur" : ""} ${className}`}
    >
      {neon && <NeonRim />}
      {children}
    </Tag>
  );
}

/** Чип: «Ауд. 402», семестр, фильтр. active — выбранный. */
export function Chip({
  active = false,
  className = "",
  children,
  ...props
}: { active?: boolean } & ComponentProps<"span">) {
  return (
    <span
      {...props}
      className={`g-chip ${active ? "g-chip-on" : ""} ${className}`}
    >
      {children}
    </span>
  );
}

/** Заголовок блока капсом: «СЛЕДУЮЩАЯ ПАРА». */
export function GlassLabel({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <span className={`g-label ${className}`}>{children}</span>;
}

/** Каркас на время загрузки; размеры — как у настоящего блока. */
export function GlassSkeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`g-skeleton ${className}`} />;
}

/** Пустое состояние карточки: иконка, текст, при необходимости действие. */
export function EmptyState({
  icon,
  text,
  children,
}: {
  icon?: ReactNode;
  text: string;
  children?: ReactNode;
}) {
  return (
    <Glass className="flex flex-col items-center gap-2 rounded-[var(--g-radius-card)] px-6 py-10 text-center">
      {icon}
      <p className="text-sm text-blk-muted">{text}</p>
      {children}
    </Glass>
  );
}
