import { ChevronLeft, ChevronRight } from "lucide-react";

const arrowClass =
  "rounded-lg p-2 text-[#c9c9cf] transition-colors hover:bg-[#1c1c21] disabled:pointer-events-none disabled:opacity-40";

/** Футер таблицы: «1–10 из N» + номера страниц. */
export function Pagination({
  page,
  totalPages,
  rangeStart,
  rangeEnd,
  total,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  total: number;
  onPageChange: (page: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-t border-blk-border px-5 py-3.5 text-sm">
      <span className="text-blk-muted">
        {total === 0 ? "0 из 0" : `${rangeStart}–${rangeEnd} из ${total}`}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Предыдущая страница"
          onClick={() => onPageChange(page - 1)}
          disabled={page === 1}
          className={arrowClass}
        >
          <ChevronLeft className="size-4" />
        </button>
        {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
          <button
            key={n}
            type="button"
            onClick={() => onPageChange(n)}
            aria-current={n === page ? "page" : undefined}
            className={`min-w-8 rounded-lg px-2 py-1.5 transition-colors ${
              n === page
                ? "bg-blk-accent/15 text-blk-accent"
                : "text-[#c9c9cf] hover:bg-[#1c1c21]"
            }`}
          >
            {n}
          </button>
        ))}
        <button
          type="button"
          aria-label="Следующая страница"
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
