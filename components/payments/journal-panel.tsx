"use client";

import { History, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { paymentActivityText } from "@/lib/data/supabase-map";
import { academicYearLabel } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { paymentsApi, type PaymentJournalEntry } from "@/lib/data/payments-api";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { reviewedText } from "./ui";
import { tr } from "@/lib/i18n";

/** Текст строки журнала: чек или план; код студента — ФИО из базы. */
function entryText(
  e: PaymentJournalEntry,
  name: (id: string) => string,
): string | null {
  const row = e.newData ?? e.oldData ?? {};
  const id = String(row.student_id ?? "");
  if (e.table === "payments") {
    const text = paymentActivityText(e.action, row);
    return text ? text.replace(id, name(id)) : null;
  }
  const verb = { INSERT: tr("admin.journal_panel.zadan"), UPDATE: tr("admin.journal_panel.izmenen"), DELETE: tr("admin.journal_panel.udalen") }[
    e.action as "INSERT" | "UPDATE" | "DELETE"
  ];
  return verb
    ? tr("admin.journal_panel.plan_oplaty", { academicYearLabel: academicYearLabel(Number(row.academic_year)), name: name(id), verb })
    : null;
}

/**
 * «Журнал»: последние действия по оплате (audit_log: планы и чеки) — кто,
 * когда и что сделал. Пишет база (триггер audit), здесь — только чтение.
 */
export function JournalPanel({ version }: { version: number }) {
  const db = useDatabase();
  const [entries, setEntries] = useState<PaymentJournalEntry[] | null>(null);
  const [people, setPeople] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    paymentsApi
      .journal()
      .then(async (list) => {
        const names = await paymentsApi
          .people(list.map((e) => e.actorId ?? ""))
          .catch(() => ({}));
        if (!alive) return;
        setEntries(list);
        setPeople(names);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [version]);

  const name = (id: string) => db.students.find((s) => s.id === id)?.name ?? id;
  const rows = (entries ?? [])
    .map((e) => ({ e, text: entryText(e, name) }))
    .filter((r) => r.text);

  return (
    <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
      {!isSupabaseConfigured ? (
        <p className="px-5 py-14 text-center text-sm text-blk-muted">
          {tr("admin.journal_panel.zhurnal_deystviy_vedet_baza_dannyh")}
        </p>
      ) : failed ? (
        <p className="px-5 py-14 text-center text-sm text-blk-muted">
          {tr("admin.journal_panel.ne_udalos_zagruzit_zhurnal_obnovite")}
        </p>
      ) : !entries ? (
        <p className="flex items-center justify-center gap-2 px-5 py-14 text-sm text-blk-muted">
          <LoaderCircle className="size-4 animate-spin" />
          {tr("admin.journal_panel.zagruzhaem_zhurnal")}
        </p>
      ) : rows.length === 0 ? (
        <p className="px-5 py-14 text-center text-sm text-blk-muted">
          {tr("admin.journal_panel.deystviy_po_oplate_poka_ne")}
        </p>
      ) : (
        <ol>
          {rows.map(({ e, text }) => (
            <li
              key={e.id}
              className="flex items-start gap-3 border-b border-blk-border/70 px-5 py-3 last:border-0"
            >
              <History className="mt-0.5 size-4 shrink-0 text-blk-accent" />
              <div className="min-w-0 flex-1">
                <div className="text-sm">{text}</div>
                <div className="text-xs text-blk-muted tabular-nums">
                  {reviewedText(e.createdAt)}
                  {e.actorId
                    ? ` · ${people[e.actorId] || tr("common.role_gate.administrator")}`
                    : e.table === "payments" && e.action === "INSERT"
                      ? tr("admin.journal_panel.student")
                      : ""}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
