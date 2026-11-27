"use client";

import {
  AlarmClock,
  Award,
  CalendarCheck,
  CalendarClock,
  ChevronRight,
  FileCheck2,
  FileInput,
  FilePlus2,
  GraduationCap,
  Inbox,
  Info,
  LifeBuoy,
  ListChecks,
  ReceiptText,
  SearchCheck,
  Siren,
  TriangleAlert,
  UserX,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";
import { formatSentAt } from "@/components/notifications/data";
import {
  daysAgo,
  opensInPlace,
  type InboxItem,
  type InboxKind,
} from "@/lib/data";
import { tr } from "@/lib/i18n";
import { inboxTitle } from "@/lib/data/inbox";

const KIND_ICON: Record<Exclude<InboxKind, "announcement">, LucideIcon> = {
  grade: GraduationCap,
  lesson_score: Award,
  assignment_new: FilePlus2,
  submission_reviewed: FileCheck2,
  test_published: ListChecks,
  test_review: SearchCheck,
  absent: UserX,
  deadline: AlarmClock,
  submission_new: FileInput,
  support: LifeBuoy,
  payment: Wallet,
  payment_due: CalendarClock,
  payment_review: ReceiptText,
  exam: CalendarCheck,
};

const ACCENT_TILE = "bg-blk-accent/10 text-blk-accent";
const WARN_TILE = "bg-amber-400/10 text-amber-300";

/** Иконка и цвет плитки; у объявлений — по типу (как в центре оповещений). */
function look(item: InboxItem): { icon: LucideIcon; tile: string } {
  if (item.kind === "announcement") {
    if (item.ref.level === "Срочное")
      return { icon: Siren, tile: "bg-[#ff5c8a]/10 text-[#ff8fae]" };
    if (item.ref.level === "Важное")
      return { icon: TriangleAlert, tile: WARN_TILE };
    return { icon: Info, tile: "bg-sky-400/10 text-sky-300" };
  }
  return {
    icon: KIND_ICON[item.kind],
    tile:
      item.kind === "absent" ||
      item.kind === "deadline" ||
      item.kind === "payment_due" ||
      item.kind === "exam"
        ? WARN_TILE
        : ACCENT_TILE,
  };
}

/**
 * Лента: «Сегодня» / «Ранее», непрочитанные — с точкой. Клик по объявлению
 * и ответу поддержки раскрывает текст, по остальным — onOpen (переход в раздел).
 */
export function InboxList({
  items,
  now,
  onOpen,
  mobile = false,
}: {
  items: InboxItem[];
  now: Date | null;
  onOpen: (item: InboxItem) => void;
  /** Мобилка: текст не мельче 14px */
  mobile?: boolean;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);

  if (items.length === 0)
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <Inbox className="size-8 text-blk-muted" />
        <p className="text-sm text-blk-muted">{tr("common.inbox_list.uvedomleniy_poka_net")}</p>
      </div>
    );

  const today = now ? items.filter((i) => daysAgo(i.createdAt, now) === 0) : [];
  const earlier = items.filter((i) => !today.includes(i));
  const small = mobile ? "text-sm" : "text-xs";

  function row(item: InboxItem) {
    const { icon: Icon, tile } = look(item);
    const inPlace = opensInPlace(item.kind);
    const open = expanded === item.id;
    return (
      <li key={item.id}>
        <button
          type="button"
          onClick={() => {
            if (inPlace) setExpanded(open ? null : item.id);
            onOpen(item);
          }}
          aria-expanded={inPlace ? open : undefined}
          className={`flex w-full gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-(--blk-surface) ${
            item.readAt ? "" : "bg-blk-accent/[0.04]"
          }`}
        >
          <span
            className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${tile}`}
          >
            <Icon className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-start gap-2">
              <span
                className={`min-w-0 flex-1 text-sm ${item.readAt ? "text-[#c9c9cf]" : "font-medium text-blk-text"}`}
              >
                {inboxTitle(item.title)}
              </span>
              {!item.readAt && (
                <span
                  aria-label={tr("common.inbox_list.ne_prochitano")}
                  className="mt-1.5 size-2 shrink-0 rounded-full bg-blk-accent"
                />
              )}
            </span>
            {item.body && (
              <span
                className={`mt-0.5 block whitespace-pre-line text-blk-muted ${small} ${open ? "" : "line-clamp-2"}`}
              >
                {item.body}
              </span>
            )}
            <span
              className={`mt-1 flex items-center gap-1 text-blk-muted ${small}`}
            >
              {formatSentAt(item.createdAt, now)}
              {!inPlace && <ChevronRight className="ml-auto size-3.5" />}
            </span>
          </span>
        </button>
      </li>
    );
  }

  const sections: [string, InboxItem[]][] = [
    [tr("common.week_schedule.segodnya"), today],
    [tr("common.inbox_list.ranee"), earlier],
  ];
  return (
    <div className="flex flex-col gap-3">
      {sections.map(([label, list]) =>
        list.length ? (
          <section key={label}>
            <h3 className={`px-3 pb-1 font-medium text-blk-muted ${small}`}>
              {label}
            </h3>
            <ul className="flex flex-col gap-0.5">{list.map(row)}</ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
