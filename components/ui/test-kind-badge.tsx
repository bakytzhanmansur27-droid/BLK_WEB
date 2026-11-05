import type { TestKind } from "@/lib/data";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Метка типа теста (РК1, РК2, Экзамен, Сессия) — у преподавателя в списке
 * тестов и у студента рядом с названием. «Обычный» не показывается.
 */
export function TestKindBadge({
  kind,
  className = "text-[11px]",
}: {
  kind: TestKind;
  /** Размер текста: в мобилке — не меньше text-sm */
  className?: string;
}) {
  if (kind === "Обычный") return null;
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full border border-[#c9c9cf]/30 bg-[#c9c9cf]/10 px-2 py-0.5 font-medium text-[#e4e4e9] ${className}`}
    >
      {valueLabel(kind)}
    </span>
  );
}
