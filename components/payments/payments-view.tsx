"use client";

import {
  ClipboardList,
  History,
  LoaderCircle,
  ReceiptText,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useHashTab } from "@/components/ui/use-hash-tab";
import { selectClass } from "@/components/ui/modal";
import {
  academicYear,
  academicYearLabel,
  almatyToday,
  moneyText,
  tuitionSummary,
} from "@/lib/data";
import { paymentsApi } from "@/lib/data/payments-api";
import type { TuitionTotals } from "@/lib/data/payments-list";
import { DebtorsPanel } from "./debtors-panel";
import { JournalPanel } from "./journal-panel";
import { PlansPanel } from "./plans-panel";
import { ReviewPanel } from "./review-panel";
import { StudentPaymentsModal } from "./student-payments-modal";
import { usePaymentsAdmin } from "./use-payments-admin";

type Tab = "review" | "debtors" | "plans" | "journal";

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "review", label: "На проверке", icon: ReceiptText },
  { id: "debtors", label: "Должники", icon: TriangleAlert },
  { id: "plans", label: "Планы", icon: ClipboardList },
  { id: "journal", label: "Журнал", icon: History },
];
const TAB_IDS = TABS.map((t) => t.id);

/**
 * «Оплата» админки: учёт оплаты обучения по чекам (реального приёма платежей
 * нет). Вкладки — в адресе (/payments#debtors): очередь чеков, должники,
 * планы, журнал; учебный год — выбор в шапке. Клик по студенту — его карточка
 * оплаты (план, график, все чеки с историей).
 */
export function PaymentsView() {
  const [hashTab, setTab] = useHashTab(TAB_IDS, "review");
  const tab = hashTab ?? "review";
  const current = academicYear();
  const [year, setYear] = useState(current);
  const { data, message, reload } = usePaymentsAdmin();
  const [studentId, setStudentId] = useState<string | null>(null);
  // Журнал перечитывается после любой записи
  const [version, setVersion] = useState(0);
  const [journalShown, setJournalShown] = useState(false);
  if (tab === "journal" && !journalShown) setJournalShown(true);
  const [plansShown, setPlansShown] = useState(false);
  if (tab === "plans" && !plansShown) setPlansShown(true);
  const [yearTotals, setYearTotals] = useState<TuitionTotals | null>(null);
  useEffect(() => {
    let alive = true;
    paymentsApi
      .yearTotals(year)
      .then((t) => alive && setYearTotals(t))
      .catch(() => alive && setYearTotals(null));
    return () => {
      alive = false;
    };
  }, [year, version]);

  const changed = () => {
    void reload();
    setVersion((v) => v + 1);
  };

  const years = [
    ...new Set([
      current - 1,
      current,
      current + 1,
      ...(data?.plans.map((p) => p.academicYear) ?? []),
    ]),
  ].sort((a, b) => b - a);
  const today = almatyToday();
  const yearPlans = data?.plans.filter((p) => p.academicYear === year) ?? [];
  const totals = yearPlans.reduce(
    (acc, plan) => {
      const s = tuitionSummary(
        plan,
        data!.payments.filter((p) => p.planId === plan.id),
        today,
      );
      return { due: acc.due + s.due, paid: acc.paid + s.paid };
    },
    { due: 0, paid: 0 },
  );
  const pending =
    data?.payments.filter((p) => p.status === "pending").length ?? 0;

  return (
    <main className="flex min-w-0 flex-1 flex-col px-4 py-7 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            Оплата
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {data
              ? `Планов: ${yearPlans.length} · к оплате ${moneyText(totals.due)} · оплачено ${moneyText(totals.paid)}`
              : "Учёт оплаты обучения по чекам студентов"}
          </p>
        </div>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          aria-label="Учебный год"
          className={`${selectClass} min-w-[150px]`}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {academicYearLabel(y)}
            </option>
          ))}
        </select>
      </header>

      <div
        role="tablist"
        aria-label="Разделы оплаты"
        className="mt-6 flex gap-1 overflow-x-auto rounded-2xl border border-blk-border bg-blk-card p-1.5"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = hashTab === id;
          return (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`panel-${id}`}
              onClick={() => setTab(id)}
              className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm transition-colors ${
                active
                  ? "bg-[#1f1f24] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                  : "text-blk-muted hover:bg-[#17171b] hover:text-blk-text"
              }`}
            >
              <Icon className={`size-4 ${active ? "text-blk-accent" : ""}`} />
              {label}
              {id === "review" && pending > 0 && (
                <span className="rounded-full bg-blk-accent/15 px-1.5 text-[11px] font-medium text-blk-accent tabular-nums">
                  {pending}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {message ? (
          <p className="rounded-2xl border border-blk-border bg-blk-card px-5 py-14 text-center text-sm text-blk-muted">
            {message}
          </p>
        ) : !data ? (
          <p className="flex items-center justify-center gap-2 rounded-2xl border border-blk-border bg-blk-card px-5 py-14 text-sm text-blk-muted">
            <LoaderCircle className="size-4 animate-spin" />
            Загружаем оплату…
          </p>
        ) : (
          <>
            <div
              id="panel-review"
              role="tabpanel"
              aria-labelledby="tab-review"
              hidden={tab !== "review"}
            >
              <ReviewPanel
                version={version}
                onChanged={changed}
                onOpenStudent={setStudentId}
              />
            </div>
            <div
              id="panel-debtors"
              role="tabpanel"
              aria-labelledby="tab-debtors"
              hidden={tab !== "debtors"}
            >
              <DebtorsPanel
                year={year}
                data={data}
                onOpenStudent={setStudentId}
              />
            </div>
            <div
              id="panel-plans"
              role="tabpanel"
              aria-labelledby="tab-plans"
              hidden={tab !== "plans"}
            >
              {plansShown && (
                <PlansPanel
                  year={year}
                  version={version}
                  withoutPlan={yearTotals?.withoutPlan ?? 0}
                  onChanged={changed}
                  onOpenStudent={setStudentId}
                />
              )}
            </div>
            <div
              id="panel-journal"
              role="tabpanel"
              aria-labelledby="tab-journal"
              hidden={tab !== "journal"}
            >
              {journalShown && <JournalPanel version={version} />}
            </div>
          </>
        )}
      </div>

      {studentId && (
        <StudentPaymentsModal
          studentId={studentId}
          onClose={() => setStudentId(null)}
          onChanged={changed}
        />
      )}
    </main>
  );
}
