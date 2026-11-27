"use client";

import { FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { StatusBadge } from "@/components/glass/status-badge";
import type { BankStats } from "@/lib/exams/bank";
import { bankApi } from "@/lib/exams/bank-client";
import { tr } from "@/lib/i18n";

/** Сводка материалов по экзаменам; reload — после правки банка. */
export function useBankStats(examIds: string[]) {
  const key = examIds.join(",");
  const [stats, setStats] = useState<Map<string, BankStats>>(new Map());
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let alive = true;
    bankApi
      .stats(key ? key.split(",") : [])
      .then((s) => alive && setStats(s))
      .catch(() => alive && setStats(new Map()));
    return () => {
      alive = false;
    };
  }, [key, version]);
  return { stats, reload: () => setVersion((v) => v + 1) };
}

/** «Материалы: нет» / «Черновик · 12 вопросов · ждут подтверждения 3» / «Опубликовано · 20 вопросов». */
export function BankStatusLine({ stats }: { stats: BankStats | undefined }) {
  if (!stats || !stats.total)
    return (
      <span data-bank-status="none" className="text-sm text-blk-muted">
        {tr("common.exam_bank.materials_none")}
      </span>
    );
  return (
    <span data-bank-status={stats.status} className="flex flex-wrap items-center gap-1.5 text-sm">
      <StatusBadge tone={stats.status === "published" ? "success" : "neutral"} dot>
        {stats.status === "published"
          ? tr("common.exam_bank.status_published")
          : tr("common.exam_bank.status_draft")}
      </StatusBadge>
      <span className="text-blk-muted">
        {tr("common.exam_bank.questions_n", { n: stats.total })}
        {stats.noAnswer > 0 && ` · ${tr("common.exam_bank.no_answer_n", { n: stats.noAnswer })}`}
        {stats.pending > 0 && ` · ${tr("common.exam_bank.pending_n", { n: stats.pending })}`}
      </span>
    </span>
  );
}

/** Кнопка «Материалы» на карточке экзамена. */
export function MaterialsButton({ onClick, subject }: { onClick: () => void; subject: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={tr("common.exam_bank.open_named", { subject })}
      className="flex min-h-9 items-center gap-1.5 rounded-xl bg-blk-accent/15 px-3 text-sm font-medium text-blk-accent hover:bg-blk-accent/25"
    >
      <FileText aria-hidden className="size-4" />
      {tr("common.exam_bank.open")}
    </button>
  );
}
