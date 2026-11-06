import type { ComponentProps } from "react";
import { GlassSkeleton } from "./glass";

/**
 * Таблица плотных данных: стеклянный контейнер — снаружи (карточка раздела),
 * сама таблица без backdrop-filter, строки плоские (.g-table). Шире экрана —
 * прокручивается по горизонтали внутри контейнера.
 */
export function GlassTable({
  className = "",
  scroll = true,
  ...props
}: {
  /** false — прокручивает внешний контейнер (прилипающая шапка thead) */
  scroll?: boolean;
} & ComponentProps<"table">) {
  const table = <table {...props} className={`g-table ${className}`} />;
  return scroll ? <div className="g-table-wrap">{table}</div> : table;
}

/** Пустая таблица: одна строка с текстом на все колонки. */
export function TableEmpty({
  colSpan,
  text,
}: {
  colSpan: number;
  text: string;
}) {
  return (
    <tr>
      <td colSpan={colSpan} className="py-14 text-center text-sm text-blk-muted">
        {text}
      </td>
    </tr>
  );
}

/** Каркас таблицы на время загрузки страницы данных. */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-hidden className="flex flex-col gap-2 p-4">
      {Array.from({ length: rows }, (_, i) => (
        <GlassSkeleton key={i} className="h-10 rounded-xl" />
      ))}
    </div>
  );
}
