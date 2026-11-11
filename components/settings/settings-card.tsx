import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { CollapsibleSection } from "./collapsible-section";

/**
 * Карточка раздела настроек (веб) — сворачиваемая (CollapsibleSection):
 * по умолчанию свёрнута, раскрыта — только первая на экране (defaultOpen).
 * flush — без полей: для списков строк (переключатели, языки), у которых
 * поля свои.
 */
export function SettingsCard({
  id,
  icon,
  title,
  description,
  flush = false,
  defaultOpen = false,
  children,
}: {
  /** Ключ раздела на устройстве: «роль.раздел» */
  id: string;
  icon?: LucideIcon;
  title: string;
  description?: string;
  flush?: boolean;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  return (
    <CollapsibleSection
      id={id}
      icon={icon}
      title={title}
      description={description}
      defaultOpen={defaultOpen}
      bodyClassName={flush ? "px-2 py-1" : undefined}
    >
      {children}
    </CollapsibleSection>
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
