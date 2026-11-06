import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

/**
 * Переключатель внутри экрана: сегменты на стекле, выбранный — как вкладка
 * кабинета. Вкладки самого кабинета — .g-tabs. vertical — боковая колонка.
 */
export function GlassTabs({
  label,
  vertical = false,
  className = "",
  children,
  ...props
}: {
  label?: string;
  vertical?: boolean;
  children: ReactNode;
} & Omit<ComponentProps<"div">, "aria-label">) {
  return (
    <div
      {...props}
      role="tablist"
      aria-label={label}
      aria-orientation={vertical ? "vertical" : undefined}
      className={`g-seg ${vertical ? "g-seg-v" : ""} ${className}`}
    >
      {children}
    </div>
  );
}

export function GlassTab({
  active,
  icon: Icon,
  panel,
  className = "",
  children,
  ...props
}: {
  active: boolean;
  icon?: LucideIcon;
  /** id панели, которой управляет вкладка */
  panel?: string;
} & ComponentProps<"button">) {
  return (
    <button
      {...props}
      type="button"
      role="tab"
      aria-selected={active}
      aria-controls={panel}
      className={`g-seg-item ${active ? "g-seg-on" : ""} ${className}`}
    >
      {Icon && <Icon className="size-4 shrink-0" />}
      {children}
    </button>
  );
}
