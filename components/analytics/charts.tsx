"use client";

import { useState, type ReactNode } from "react";
import type { BarDatum, WeekPoint } from "@/lib/data";
import { tr } from "@/lib/i18n";

/**
 * Лёгкие графики без библиотек. Линия — SVG в процентных координатах
 * (растягивается по ширине, толщина не масштабируется), точки, подписи и
 * подсказки — HTML поверх, поэтому текст не сжимается на телефоне.
 * Шкала везде 0–100. Пустые значения — разрыв линии / «нет данных».
 */

const chartShell = "relative select-none";

/** Пустое состояние графика. */
export function ChartEmpty({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-blk-border text-sm text-blk-muted">
      {children}
    </div>
  );
}

function Tooltip({
  left,
  children,
}: {
  /** % от ширины области графика */
  left: number;
  children: ReactNode;
}) {
  // У краёв подсказка не выходит за график
  const align =
    left < 18
      ? "translate-x-0"
      : left > 82
        ? "-translate-x-full"
        : "-translate-x-1/2";
  return (
    <div
      role="status"
      style={{ left: `${left}%` }}
      className={`pointer-events-none absolute top-0 z-10 ${align} rounded-lg border border-blk-border bg-(--blk-surface) px-2.5 py-1.5 text-xs whitespace-nowrap shadow-lg shadow-black/40`}
    >
      {children}
    </div>
  );
}

/** Горизонтальная пунктирная линия порога. */
function Threshold({ value, label }: { value: number; label: string }) {
  return (
    <div
      aria-hidden
      style={{ bottom: `${value}%` }}
      className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#8a8a93]/60"
    >
      <span className="absolute right-0 -translate-y-full pb-0.5 text-[11px] text-blk-muted">
        {label}
      </span>
    </div>
  );
}

const GRID = [0, 25, 50, 75, 100];

function YAxis({ suffix = "" }: { suffix?: string }) {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {GRID.map((v) => (
        <div
          key={v}
          style={{ bottom: `${v}%` }}
          className="absolute inset-x-0 border-t border-blk-border/70"
        >
          <span className="absolute -left-9 w-7 -translate-y-1/2 text-right text-[11px] text-blk-muted tabular-nums">
            {v}
            {suffix}
          </span>
        </div>
      ))}
    </div>
  );
}

const weekRange = (p: WeekPoint) => {
  const fmt = (iso: string) => {
    const [, m, d] = iso.split("-");
    return `${d}.${m}`;
  };
  return p.from === p.to ? fmt(p.from) : `${fmt(p.from)}–${fmt(p.to)}`;
};

/** Посещаемость по неделям: линия, точки, порог, подсказка по наведению/тапу. */
export function WeeklyLineChart({
  points,
  threshold,
}: {
  points: WeekPoint[];
  /** Порог посещаемости, %; 0 — не рисовать */
  threshold: number;
}) {
  const [active, setActive] = useState<number | null>(null);
  const n = points.length;
  const x = (i: number) => (n === 1 ? 50 : (i / (n - 1)) * 100);
  // Отрезки без пустых недель — линия рвётся там, где отметок нет
  const segments: string[][] = [];
  let current: string[] = [];
  points.forEach((p, i) => {
    if (p.percent === null) {
      if (current.length) segments.push(current);
      current = [];
    } else current.push(`${x(i)},${100 - p.percent}`);
  });
  if (current.length) segments.push(current);
  // Подписи оси X — не теснее ~8 штук
  const step = Math.max(1, Math.ceil(n / 8));
  const shown = active === null ? null : points[active];

  return (
    <figure className={chartShell}>
      <div
        className="relative mt-7 mr-1 ml-9 h-48"
        onMouseLeave={() => setActive(null)}
      >
        <YAxis suffix="%" />
        {threshold > 0 && (
          <Threshold value={threshold} label={tr("admin.charts.porog", { threshold })} />
        )}
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 size-full overflow-visible"
        >
          {segments.map((s, i) =>
            s.length > 1 ? (
              <polyline
                key={i}
                points={s.join(" ")}
                fill="none"
                stroke="var(--color-blk-accent)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null,
          )}
        </svg>
        {active !== null && (
          <div
            aria-hidden
            style={{ left: `${x(active)}%` }}
            className="pointer-events-none absolute inset-y-0 border-l border-blk-muted/40"
          />
        )}
        {points.map((p, i) =>
          p.percent === null ? null : (
            <span
              key={p.week}
              aria-hidden
              style={{ left: `${x(i)}%`, bottom: `${p.percent}%` }}
              className={`pointer-events-none absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full bg-blk-accent ring-2 ring-blk-card transition-transform ${
                active === i ? "scale-125" : ""
              }`}
            />
          ),
        )}
        {/* Зоны наведения — во всю высоту, шире точки */}
        <div className="absolute inset-0 flex">
          {points.map((p, i) => (
            <button
              key={p.week}
              type="button"
              aria-label={tr("admin.charts.nedelya", { week: p.week, value: p.percent === null ? tr("admin.charts.net_otmetok") : `${p.percent}%` })}
              onMouseEnter={() => setActive(i)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive(i)}
              style={
                n === 1
                  ? { flex: 1 }
                  : {
                      flex: i === 0 || i === n - 1 ? 0.5 : 1,
                    }
              }
              className="h-full outline-none focus-visible:bg-white/5"
            />
          ))}
        </div>
        {shown && active !== null && (
          <Tooltip left={x(active)}>
            <span className="text-blk-muted">
              {tr("admin.charts.nedelya_2", { week: shown.week, weekRange: weekRange(shown) })}
            </span>
            <br />
            {shown.percent === null ? (
              <span className="text-blk-muted">{tr("admin.charts.net_otmetok")}</span>
            ) : (
              <>
                <b className="text-blk-text tabular-nums">{shown.percent}%</b>
                <span className="text-blk-muted">{" "}{tr("admin.charts.otmetok", { total: shown.total })}</span>
              </>
            )}
          </Tooltip>
        )}
      </div>
      <div aria-hidden className="relative mt-2 mr-1 ml-9 h-4">
        {points.map((p, i) =>
          i % step === 0 || i === n - 1 ? (
            <span
              key={p.week}
              style={{ left: `${x(i)}%` }}
              className="absolute -translate-x-1/2 text-[11px] text-blk-muted tabular-nums"
            >
              {p.week}
            </span>
          ) : null,
        )}
      </div>
      <figcaption className="mt-1 text-center text-[11px] text-blk-muted">
        {tr("admin.charts.nedelya_semestra")}
      </figcaption>
      <table className="sr-only">
        <caption>{tr("admin.charts.poseschaemost_po_nedelyam")}</caption>
        <tbody>
          {points.map((p) => (
            <tr key={p.week}>
              <th>{tr("admin.charts.nedelya_3", { week: p.week })}</th>
              <td>{p.percent === null ? tr("admin.charts.net_otmetok") : `${p.percent}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Вертикальные столбцы (группы): короткие подписи, лента прокручивается. */
export function ColumnChart({
  data,
  threshold,
  thresholdLabel,
  countLabel,
}: {
  data: BarDatum[];
  threshold: number;
  thresholdLabel: string;
  /** «студентов с баллами: N» */
  countLabel: (n: number) => string;
}) {
  const [active, setActive] = useState<string | null>(null);
  return (
    <figure className={chartShell}>
      <div className="overflow-x-auto pb-1" data-no-swipe>
        <div
          className="relative mt-12 ml-9 h-48"
          style={{ minWidth: data.length * 52 }}
          onMouseLeave={() => setActive(null)}
        >
          <YAxis />
          <Threshold value={threshold} label={thresholdLabel} />
          <div className="absolute inset-0 flex items-end gap-0.5 px-1">
            {data.map((d) => (
              <button
                key={d.id}
                type="button"
                aria-label={`${d.label}: ${d.value ?? tr("admin.analytics_export.net_dannyh")}`}
                onMouseEnter={() => setActive(d.id)}
                onFocus={() => setActive(d.id)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(d.id)}
                className="group relative flex h-full flex-1 items-end justify-center outline-none"
              >
                {d.value === null ? (
                  <span className="mb-1 text-[11px] text-blk-muted">—</span>
                ) : (
                  <span
                    style={{ height: `${Math.max(d.value, 1)}%` }}
                    className={`w-full max-w-10 rounded-t bg-blk-accent transition-opacity ${
                      active && active !== d.id ? "opacity-50" : ""
                    } group-focus-visible:ring-2 group-focus-visible:ring-blk-text`}
                  />
                )}
                {active === d.id && (
                  <span
                    role="status"
                    className="pointer-events-none absolute bottom-full z-10 mb-1 rounded-lg border border-blk-border bg-(--blk-surface) px-2.5 py-1.5 text-left text-xs whitespace-nowrap shadow-lg shadow-black/40"
                  >
                    <span className="text-blk-muted">{d.label}</span>
                    <br />
                    {d.value === null ? (
                      <span className="text-blk-muted">{tr("admin.analytics_export.net_dannyh")}</span>
                    ) : (
                      <>
                        <b className="text-blk-text tabular-nums">{d.value}</b>
                        <span className="text-blk-muted">
                          {" "}
                          · {countLabel(d.count)}
                        </span>
                      </>
                    )}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
        <div
          aria-hidden
          className="mt-2 ml-9 flex gap-0.5 px-1"
          style={{ minWidth: data.length * 52 }}
        >
          {data.map((d) => (
            <span
              key={d.id}
              className="flex-1 truncate text-center text-[11px] text-blk-muted"
              title={d.label}
            >
              {d.label}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <tbody>
          {data.map((d) => (
            <tr key={d.id}>
              <th>{d.label}</th>
              <td>{d.value ?? tr("admin.analytics_export.net_dannyh")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Горизонтальные полосы (дисциплины): длинные названия, значение справа. */
export function BarList({
  data,
  threshold,
  countLabel,
}: {
  data: BarDatum[];
  threshold: number;
  countLabel: (n: number) => string;
}) {
  return (
    <ul className="space-y-3">
      {data.map((d) => (
        <li
          key={d.id}
          title={d.value === null ? undefined : countLabel(d.count)}
        >
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate text-[#e4e4e9]">{d.label}</span>
            <span className="shrink-0 tabular-nums">
              {d.value === null ? (
                <span className="text-xs text-blk-muted">{tr("admin.analytics_export.net_dannyh")}</span>
              ) : (
                <>
                  <b className="font-semibold">{d.value}</b>
                  <span className="ml-1.5 text-xs text-blk-muted">
                    {countLabel(d.count)}
                  </span>
                </>
              )}
            </span>
          </div>
          <div className="relative mt-1.5 h-2 rounded-full bg-(--blk-track)">
            {d.value !== null && (
              <div
                style={{ width: `${Math.max(d.value, 1)}%` }}
                className="h-full rounded-full bg-blk-accent"
              />
            )}
            <span
              aria-hidden
              style={{ left: `${threshold}%` }}
              className="absolute -top-1 h-4 border-l border-dashed border-[#8a8a93]/70"
            />
          </div>
        </li>
      ))}
    </ul>
  );
}
