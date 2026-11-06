"use client";

import { CalendarPlus, Plus, Trash2, WandSparkles } from "lucide-react";
import { useState } from "react";
import {
  fieldClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import {
  moneyInputText,
  moneyText,
  monthlyDates,
  parseMoney,
  SCHEDULE_MAX,
  sortSchedule,
  splitEvenly,
  type ScheduleItem,
} from "@/lib/data";
import { MoneyInput } from "./ui";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Строка графика в форме: сумма — как ввели. */
export type DraftItem = { key: string; dueDate: string; amount: string };

let seq = 0;
const key = () => `d${++seq}`;

export const toDraft = (items: ScheduleItem[]): DraftItem[] =>
  items.map((i) => ({
    key: key(),
    dueDate: i.dueDate,
    amount: moneyInputText(i.amount),
  }));

/** Черновик → график; пустые строки пропускаются, сумма — parseMoney. */
export function fromDraft(items: DraftItem[]): ScheduleItem[] {
  return sortSchedule(
    items
      .filter((i) => i.dueDate || i.amount.trim())
      .map((i) => ({
        dueDate: i.dueDate,
        amount: parseMoney(i.amount) ?? NaN,
      })),
  );
}

const STEPS = [
  [1, "каждый месяц"],
  [2, "раз в 2 месяца"],
  [3, "раз в квартал"],
  [6, "раз в полгода"],
] as const;

/**
 * График платежей: даты и суммы, «Разделить поровну» (число платежей,
 * первая дата, шаг) и сверка суммы графика с суммой к оплате.
 */
export function ScheduleEditor({
  items,
  onChange,
  due,
  defaultFirst,
}: {
  items: DraftItem[];
  onChange: (next: DraftItem[]) => void;
  /** Всего к оплате со скидкой (null — сумма ещё не введена) */
  due: number | null;
  /** Первая дата для «Разделить поровну» */
  defaultFirst: string;
}) {
  const [count, setCount] = useState(
    Math.max(1, Math.min(items.length || 4, 12)),
  );
  const [first, setFirst] = useState(items[0]?.dueDate || defaultFirst);
  const [step, setStep] = useState<number>(2);

  const parsed = fromDraft(items);
  const sum =
    parsed.reduce(
      (s, i) =>
        s + (Number.isFinite(i.amount) ? Math.round(i.amount * 100) : 0),
      0,
    ) / 100;
  const matches =
    due !== null &&
    items.length > 0 &&
    Math.round(sum * 100) === Math.round(due * 100);

  function split() {
    if (due === null || due <= 0 || !first) return;
    const dates = monthlyDates(first, count, step);
    onChange(
      splitEvenly(due, count).map((amount, i) => ({
        key: key(),
        dueDate: dates[i],
        amount: moneyInputText(amount),
      })),
    );
  }

  const update = (k: string, patch: Partial<DraftItem>) =>
    onChange(items.map((i) => (i.key === k ? { ...i, ...patch } : i)));

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-blk-border bg-(--blk-surface) p-3">
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#c9c9cf]">{tr("admin.schedule_editor.platezhey")}</span>
          <select
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
            className={selectClass}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="flex min-w-[150px] flex-1 flex-col gap-1.5">
          <span className="text-xs font-medium text-[#c9c9cf]">
            {tr("admin.schedule_editor.pervyy_platezh")}
          </span>
          <input
            type="date"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            className={fieldClass}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#c9c9cf]">{tr("admin.schedule_editor.shag")}</span>
          <select
            value={step}
            onChange={(e) => setStep(Number(e.target.value))}
            className={selectClass}
          >
            {STEPS.map(([n, label]) => (
              <option key={n} value={n}>
                {valueLabel(label)}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={split}
          disabled={due === null || due <= 0 || !first}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          <WandSparkles className="size-4 text-blk-accent" />
          {tr("admin.schedule_editor.razdelit_porovnu")}
        </button>
      </div>

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-blk-border px-4 py-5 text-center text-sm text-blk-muted">
          <CalendarPlus className="mx-auto mb-2 size-5 text-blk-accent" />
          {tr("admin.schedule_editor.grafika_net_student_uvidit_tolko")}
        </p>
      ) : (
        <ol className="flex flex-col gap-2">
          {items.map((item, i) => (
            <li key={item.key} className="flex items-center gap-2">
              <span className="w-6 shrink-0 text-right text-sm text-blk-muted tabular-nums">
                {i + 1}
              </span>
              <input
                type="date"
                aria-label={tr("admin.schedule_editor.data_platezha", { value: i + 1 })}
                value={item.dueDate}
                onChange={(e) => update(item.key, { dueDate: e.target.value })}
                className={`${fieldClass} min-w-0 flex-1`}
              />
              <div className="min-w-0 flex-1">
                <MoneyInput
                  aria-label={tr("admin.schedule_editor.summa_platezha", { value: i + 1 })}
                  value={item.amount}
                  onChange={(e) => update(item.key, { amount: e.target.value })}
                />
              </div>
              <button
                type="button"
                aria-label={tr("admin.schedule_editor.ubrat_platezh", { value: i + 1 })}
                onClick={() =>
                  onChange(items.filter((x) => x.key !== item.key))
                }
                className="rounded-lg p-2 text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))}
        </ol>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={items.length >= SCHEDULE_MAX}
          onClick={() =>
            onChange([...items, { key: key(), dueDate: "", amount: "" }])
          }
          className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-blk-accent transition-colors hover:bg-blk-accent/10 disabled:opacity-50"
        >
          <Plus className="size-4" />
          {tr("admin.schedule_editor.platezh")}
        </button>
        {items.length > 0 && (
          <span
            className={`text-sm tabular-nums ${matches ? "text-emerald-300" : "text-amber-300"}`}
          >
            {tr("admin.schedule_editor.summa_grafika", { moneyText: moneyText(sum), value: due !== null && tr("admin.schedule_editor.iz", { moneyText: moneyText(due) }) })}
          </span>
        )}
      </div>
    </section>
  );
}
