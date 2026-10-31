"use client";

import { useCallback, useEffect, useState } from "react";
import type { PaymentRecord, TuitionPlan } from "@/lib/data";
import { isSchemaPending, paymentsApi } from "@/lib/data/payments-api";

export type PaymentsAdminData = {
  plans: TuitionPlan[];
  payments: PaymentRecord[];
};

/**
 * Планы и чеки учреждения для раздела «Оплата» (админ): один запрос при
 * открытии, reload() — после записи. Не из снимка базы — отдельными
 * запросами (paymentsApi).
 */
export function usePaymentsAdmin() {
  const [data, setData] = useState<PaymentsAdminData | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const reload = useCallback(
    () =>
      Promise.all([paymentsApi.listPlans(), paymentsApi.listPayments()])
        .then(([plans, payments]) => {
          setData({ plans, payments });
          setMessage(null);
        })
        .catch((e: unknown) =>
          setMessage(
            isSchemaPending(e)
              ? (e as Error).message
              : "Не удалось загрузить оплату — обновите страницу",
          ),
        ),
    [],
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, message, reload };
}
