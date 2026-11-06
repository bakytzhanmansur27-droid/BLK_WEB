import type { ComponentProps } from "react";

/** Смысл статуса: цвета постоянные, от акцента учреждения не зависят. */
export type StatusTone = "success" | "warning" | "danger" | "neutral";

/** Бейдж статуса в таблицах и карточках. dot — точка перед текстом. */
export function StatusBadge({
  tone,
  dot = false,
  className = "",
  children,
  ...props
}: {
  tone: StatusTone;
  dot?: boolean;
} & ComponentProps<"span">) {
  return (
    <span {...props} className={`g-badge g-badge-${tone} ${className}`}>
      {dot && <span className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}
