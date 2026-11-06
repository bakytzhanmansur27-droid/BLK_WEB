"use client";

import { useState } from "react";
import { formatShortDate } from "@/lib/data/calendar";

export type DayValue = { date: string; value: number | null };

/** «2026-10-09» → «9 окт» (дата без времени — полдень, чтобы пояс не сдвинул день). */
const dayLabel = (date: string) => formatShortDate(`${date}T12:00:00+05:00`);

/**
 * Столбики по дням (14 дней) для одной величины — малые кратные вместо
 * общей диаграммы: у каждой метрики своя шкала. Один цвет (акцент), тонкие
 * столбики со скруглённым верхом, подсказка при наведении/касании.
 * null — нет данных (пустой день), 0 — тонкая черта у оси.
 */
export function DailyBars({
  title,
  days,
  format = (v) => v.toLocaleString("ru-RU"),
  summary,
}: {
  title: string;
  days: DayValue[];
  format?: (v: number) => string;
  /** Подпись справа от заголовка (например «сегодня 12 · 7 дн. 80») */
  summary?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d.value ?? 0));
  const active = hover !== null ? days[hover] : null;

  return (
    <figure className="min-w-0 rounded-xl bg-(--blk-surface) p-3.5">
      <figcaption className="flex items-baseline gap-2">
        <span className="flex-1 truncate text-sm text-[#c9c9cf]">{title}</span>
        {summary && (
          <span className="shrink-0 text-xs text-blk-muted tabular-nums">
            {summary}
          </span>
        )}
      </figcaption>

      <div className="relative mt-3 h-24" onMouseLeave={() => setHover(null)}>
        {active && hover !== null && (
          <div
            role="status"
            style={{ left: `${((hover + 0.5) / days.length) * 100}%` }}
            className={`pointer-events-none absolute -top-1 z-10 -translate-y-full rounded-lg border border-blk-border bg-(--blk-surface-2) px-2 py-1 text-xs whitespace-nowrap shadow-lg shadow-black/40 ${
              hover < 3
                ? "translate-x-0"
                : hover > days.length - 4
                  ? "-translate-x-full"
                  : "-translate-x-1/2"
            }`}
          >
            <span className="text-blk-muted">{dayLabel(active.date)}: </span>
            <span className="font-medium text-blk-text tabular-nums">
              {active.value === null ? "нет данных" : format(active.value)}
            </span>
          </div>
        )}
        <div className="absolute inset-0 flex items-end gap-0.5 border-b border-(--blk-track)">
          {days.map((d, i) => {
            const pct = d.value ? Math.max(3, (d.value / max) * 100) : 0;
            return (
              <button
                key={d.date}
                type="button"
                aria-label={`${dayLabel(d.date)}: ${d.value === null ? "нет данных" : format(d.value)}`}
                onMouseEnter={() => setHover(i)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                onClick={() => setHover(i)}
                className="flex h-full min-w-0 flex-1 items-end justify-center"
              >
                <span
                  style={{ height: pct ? `${pct}%` : undefined }}
                  className={`block w-full max-w-4 rounded-t-[4px] transition-opacity ${
                    pct
                      ? `bg-blk-accent ${hover !== null && hover !== i ? "opacity-50" : ""}`
                      : "h-0.5 bg-(--blk-track)"
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-blk-muted">
        <span>{days[0] && dayLabel(days[0].date)}</span>
        <span>{days.at(-1) && dayLabel(days.at(-1)!.date)}</span>
      </div>
    </figure>
  );
}

/** Сумма за последние n дней (null — 0). */
export const lastDays = (days: DayValue[], n: number) =>
  days.slice(-n).reduce((sum, d) => sum + (d.value ?? 0), 0);
