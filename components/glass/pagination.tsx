import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { pageNumbers } from "@/lib/data/pagination";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const arrowClass =
  "rounded-lg p-2 text-[#c9c9cf] transition-colors hover:bg-(--blk-surface-2) disabled:pointer-events-none disabled:opacity-40";

/** Футер таблицы: «1–10 из N» + номера страниц; loading — идёт запрос страницы. */
export function Pagination({
  page,
  totalPages,
  rangeStart,
  rangeEnd,
  total,
  loading = false,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  total: number;
  loading?: boolean;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-blk-border px-5 py-3.5 text-sm">
      <span className="flex items-center gap-2 text-blk-muted tabular-nums">
        {total === 0 ? tr("common.pagination.0_iz_0") : tr("common.pagination.iz", { rangeStart, rangeEnd, total })}
        {loading && (
          <LoaderCircle
            aria-label={valueLabel("Загрузка")}
            className="size-3.5 animate-spin"
          />
        )}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label={tr("common.pagination.predyduschaya_stranica")}
          onClick={() => onPageChange(page - 1)}
          disabled={page === 1}
          className={arrowClass}
        >
          <ChevronLeft className="size-4" />
        </button>
        {pageNumbers(page, totalPages).map((n, i) =>
          n === null ? (
            <span key={`gap-${i}`} className="px-1 text-blk-muted">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              onClick={() => onPageChange(n)}
              aria-current={n === page ? "page" : undefined}
              className={`min-w-8 rounded-lg px-2 py-1.5 tabular-nums transition-colors ${
                n === page
                  ? "bg-blk-accent/15 text-blk-accent"
                  : "text-[#c9c9cf] hover:bg-(--blk-surface-2)"
              }`}
            >
              {n}
            </button>
          ),
        )}
        <button
          type="button"
          aria-label={tr("common.pagination.sleduyuschaya_stranica")}
          onClick={() => onPageChange(page + 1)}
          disabled={page === totalPages}
          className={arrowClass}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
