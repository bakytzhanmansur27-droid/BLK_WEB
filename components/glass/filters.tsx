import { Search } from "lucide-react";
import type { ComponentProps } from "react";

/** Панель фильтров над таблицей: стекло контейнера, поля внутри — плоские. */
export function FilterBar({
  className = "",
  ...props
}: ComponentProps<"section">) {
  return <section {...props} className={`g-filters ${className}`} />;
}

/** Поле поиска: иконка и ввод. className — для ширины в панели. */
export function SearchField({
  className = "",
  ...props
}: ComponentProps<"input">) {
  return (
    <label className={`g-search ${className}`}>
      <Search className="size-4 shrink-0 text-blk-muted" />
      <input
        {...props}
        className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
      />
    </label>
  );
}
