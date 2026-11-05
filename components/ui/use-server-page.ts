"use client";

import { useEffect, useState } from "react";
import type { Page } from "@/lib/data/pagination";
import { tr } from "@/lib/i18n";

type Result<T> = {
  load: (page: number) => Promise<Page<T>>;
  page: number;
  version: number;
  data: Page<T> | null;
  error: string | null;
};

/**
 * Страница списка с сервера. load (useCallback с фильтрами) — новая функция =
 * другие фильтры, снова первая страница; version — перечитать после записи.
 * Пока идёт запрос, остаётся прошлая страница (loading): список не мигает;
 * устаревший ответ отбрасывается.
 */
export function useServerPage<T>(
  load: (page: number) => Promise<Page<T>>,
  version: number,
) {
  const [page, setPage] = useState(1);
  const [source, setSource] = useState(() => load);
  if (source !== load) {
    setSource(() => load);
    setPage(1);
  }
  const [result, setResult] = useState<Result<T> | null>(null);

  useEffect(() => {
    let alive = true;
    load(page)
      .then(
        (data) =>
          alive && setResult({ load, page, version, data, error: null }),
      )
      .catch((e: unknown) => {
        if (!alive) return;
        const error =
          e instanceof Error ? e.message : tr("common.use_server_page.ne_udalos_zagruzit_spisok");
        setResult((r) => ({
          load,
          page,
          version,
          data: r?.data ?? null,
          error,
        }));
      });
    return () => {
      alive = false;
    };
  }, [load, page, version]);

  return {
    data: result?.data ?? null,
    error: result?.error ?? null,
    loading:
      !result ||
      result.load !== load ||
      result.page !== page ||
      result.version !== version,
    setPage,
  };
}
