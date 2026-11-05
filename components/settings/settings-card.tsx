import type { ReactNode } from "react";

/**
 * Карточка раздела настроек (веб). flush — без полей: для списков строк
 * (переключатели, языки), у которых поля свои.
 */
export function SettingsCard({
  title,
  description,
  flush = false,
  children,
}: {
  title: string;
  description?: string;
  flush?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="border-b border-blk-border px-6 py-4">
        <h2 className="text-base font-medium">{title}</h2>
        {description && (
          <p className="mt-0.5 text-sm text-blk-muted">{description}</p>
        )}
      </div>
      <div className={flush ? "px-2 py-1" : "px-6 py-5"}>{children}</div>
    </section>
  );
}

/** Данные профиля только для чтения: подпись — значение. Пустые не выводятся. */
export function ProfileRows({
  rows,
}: {
  rows: [string, string | null | undefined][];
}) {
  return (
    <dl className="divide-y divide-blk-border rounded-xl border border-blk-border text-sm">
      {rows
        .filter((r): r is [string, string] => Boolean(r[1]))
        .map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 px-4 py-2.5">
            <dt className="text-blk-muted">{label}</dt>
            <dd data-selectable className="min-w-0 text-right break-words">
              {value}
            </dd>
          </div>
        ))}
    </dl>
  );
}
