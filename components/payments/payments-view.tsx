"use client";

import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import {
  ClipboardList,
  History,
  ReceiptText,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { useHashTab } from "@/components/ui/use-hash-tab";
import { selectClass } from "@/components/ui/modal";
import { academicYear, academicYearLabel, moneyText } from "@/lib/data";
import { DebtorsPanel } from "./debtors-panel";
import { JournalPanel } from "./journal-panel";
import { PlansPanel } from "./plans-panel";
import { ReviewPanel } from "./review-panel";
import { StudentPaymentsModal } from "./student-payments-modal";
import { usePaymentsTotals } from "./use-payments-admin";
import { tr, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Tab = "review" | "debtors" | "plans" | "journal";

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = lazyList(() => ([
  { id: "review", label: valueLabel("На проверке"), icon: ReceiptText },
  { id: "debtors", label: tr("admin.debtors_panel.dolzhniki_2"), icon: TriangleAlert },
  { id: "plans", label: tr("admin.payments_view.plany"), icon: ClipboardList },
  { id: "journal", label: tr("admin.group_card.zhurnal"), icon: History },
]));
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
  const [studentId, setStudentId] = useState<string | null>(null);
  // Списки, итоги и журнал перечитываются после любой записи
  const [version, setVersion] = useState(0);
  const [journalShown, setJournalShown] = useState(false);
  if (tab === "journal" && !journalShown) setJournalShown(true);
  const [plansShown, setPlansShown] = useState(false);
  if (tab === "plans" && !plansShown) setPlansShown(true);
  const [debtorsShown, setDebtorsShown] = useState(false);
  if (tab === "debtors" && !debtorsShown) setDebtorsShown(true);
  const { totals, pending } = usePaymentsTotals(year, version);

  const changed = () => setVersion((v) => v + 1);

  const years = [
    ...new Set([current - 1, current, current + 1, ...(totals?.years ?? [])]),
  ].sort((a, b) => b - a);

  return (
    <main className="flex min-w-0 flex-1 flex-col px-4 py-7 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("common.value.l7y8cj")}
          </h1>
          <p data-selectable className="mt-1 text-sm text-blk-muted">
            {totals
              ? tr("admin.payments_view.planov_k_oplate_oplacheno", { plans: totals.plans, moneyText: moneyText(totals.due), moneyText2: moneyText(totals.paid) })
              : tr("admin.payments_view.uchet_oplaty_obucheniya_po_chekam")}
          </p>
        </div>
        <select
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          aria-label={valueLabel("Учебный год")}
          className={`${selectClass} min-w-[150px]`}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {academicYearLabel(y)}
            </option>
          ))}
        </select>
      </header>

      <GlassTabs
        label={tr("admin.payments_view.razdely_oplaty")}
        className="mt-6 w-fit max-w-full"
      >
        {TABS.map(({ id, label, icon }) => (
          <GlassTab
            key={id}
            id={`tab-${id}`}
            panel={`panel-${id}`}
            active={hashTab === id}
            icon={icon}
            onClick={() => setTab(id)}
          >
            {label}
            {id === "review" && pending > 0 && (
              <span className="rounded-full bg-blk-accent/15 px-1.5 text-[11px] font-medium text-blk-accent tabular-nums">
                {pending}
              </span>
            )}
          </GlassTab>
        ))}
      </GlassTabs>

      <div className="mt-4">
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
          {debtorsShown && (
            <DebtorsPanel
              year={year}
              version={version}
              onOpenStudent={setStudentId}
            />
          )}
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
              withoutPlan={totals?.withoutPlan ?? 0}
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
