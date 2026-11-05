"use client";

import { useEffect, useState } from "react";
import type { PaymentRecord, TuitionPlan } from "@/lib/data";
import { isSchemaPending, paymentsApi } from "@/lib/data/payments-api";
import type { TuitionTotals } from "@/lib/data/payments-list";
import { tr } from "@/lib/i18n";

export type PaymentsAdminData = {
  plans: TuitionPlan[];
  payments: PaymentRecord[];
};

/**
 * Все планы и чеки учреждения — только «Должникам»: остаток и просрочку
 * считает tuitionSummary() по всем чекам. Читается пакетами (paymentsApi) при
 * первом открытии вкладки и после записи (version).
 */
export function usePaymentsAdmin(version: number) {
  const [data, setData] = useState<PaymentsAdminData | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([paymentsApi.listPlans(), paymentsApi.listPayments()])
      .then(([plans, payments]) => {
        if (!alive) return;
        setData({ plans, payments });
        setMessage(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setMessage(
          isSchemaPending(e)
            ? (e as Error).message
            : tr("admin.use_payments_admin.ne_udalos_zagruzit_oplatu_obnovite"),
        );
      });
    return () => {
      alive = false;
    };
  }, [version]);

  return { data, message };
}

/**
 * Шапка раздела: итоги года и чеки на проверке — считает база, без чтения
 * списков. Ошибка (миграция ещё не применена, сеть) — просто без цифр.
 */
export function usePaymentsTotals(year: number, version: number) {
  const [totals, setTotals] = useState<TuitionTotals | null>(null);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    let alive = true;
    paymentsApi
      .yearTotals(year)
      .then((t) => alive && setTotals(t))
      .catch(() => alive && setTotals(null));
    paymentsApi
      .pendingCount()
      .then((n) => alive && setPending(n))
      .catch(() => alive && setPending(0));
    return () => {
      alive = false;
    };
  }, [year, version]);

  return { totals, pending };
}
