"use client";

import {
  Bell,
  CheckCheck,
  ChevronLeft,
  LifeBuoy,
  Megaphone,
  Settings,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { MyProfileProvider } from "@/components/student-mobile/my-profile";
import { useNow } from "@/components/ui/use-now";
import {
  opensInPlace,
  STUDENT_NOTIFY_KINDS,
  TEACHER_NOTIFY_KINDS,
  type InboxItem,
} from "@/lib/data";
import { ReportProblemModal } from "@/components/support/report-problem";
import { LanguageList } from "@/components/ui/language-switch";
import { TwoFactorDialog } from "@/components/auth/two-factor-settings";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { AnnouncementModal } from "./announcement-modal";
import { InboxList } from "./inbox-list";
import { NotifySwitches } from "./notify-switches";
import { useInbox, type InboxRole } from "./use-inbox";
import { useInboxLink } from "./use-push";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** «9+» — бейдж не растягивается. */
export const badgeLabel = (n: number) => (n > 9 ? "9+" : String(n));

/**
 * Колокольчик веб-кабинета: бейдж непрочитанных и панель — лента,
 * «Прочитать все», настройки типов; преподавателю — «Объявление группе».
 * onOpen — переход в раздел кабинета по уведомлению.
 */
export function NotificationBell({
  role,
  onOpen,
}: {
  role: InboxRole;
  onOpen: (item: InboxItem) => void;
}) {
  const now = useNow();
  const { items, unread, markRead } = useInbox(role);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<"list" | "settings">("list");
  const [composing, setComposing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [twoFactor, setTwoFactor] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function openItem(item: InboxItem) {
    if (!item.readAt) markRead([item.id]);
    if (opensInPlace(item.kind)) return; // раскрывается в списке
    setOpen(false);
    onOpen(item);
  }

  // Клик по push: объявление и ответ поддержки — раскрыть панель, остальное — в раздел
  useInboxLink(items, (item) => {
    if (!opensInPlace(item.kind)) return openItem(item);
    if (!item.readAt) markRead([item.id]);
    setView("list");
    setOpen(true);
  });

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={unread ? tr("common.notification_bell.uvedomleniya_novyh", { unread }) : tr("common.notification_bell.uvedomleniya")}
        title={tr("common.notification_bell.uvedomleniya")}
        onClick={() => {
          setOpen((v) => !v);
          setView("list");
        }}
        className="relative rounded-xl border border-blk-border p-2.5 text-blk-muted transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
      >
        <Bell className="size-4" />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-blk-accent px-1 text-[10px] font-semibold text-[#1a1014] tabular-nums">
            {badgeLabel(unread)}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={tr("common.notification_bell.uvedomleniya")}
          className="absolute top-full right-0 z-40 mt-2 flex max-h-[min(70vh,560px)] w-[min(380px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-blk-border bg-blk-card shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)]"
        >
          <div className="flex items-center gap-2 border-b border-blk-border px-4 py-3">
            {view === "settings" && (
              <button
                type="button"
                aria-label={tr("common.notification_bell.nazad_k_uvedomleniyam")}
                onClick={() => setView("list")}
                className="-ml-1 rounded-lg p-1 text-blk-muted hover:text-blk-text"
              >
                <ChevronLeft className="size-4" />
              </button>
            )}
            <h2 className="flex-1 text-sm font-medium">
              {valueLabel(view === "list" ? tr("common.notification_bell.uvedomleniya") : tr("common.notification_bell.chto_prisylat"))}
            </h2>
            {view === "list" && (
              <>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={() => markRead(null)}
                    className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-blk-accent hover:bg-blk-accent/10"
                  >
                    <CheckCheck className="size-3.5" />
                    {tr("common.notification_bell.prochitat_vse")}
                  </button>
                )}
                <button
                  type="button"
                  aria-label={tr("common.notification_bell.nastroyki_uvedomleniy")}
                  title={tr("common.notification_bell.nastroyki_uvedomleniy")}
                  onClick={() => setView("settings")}
                  className="rounded-lg p-1.5 text-blk-muted hover:text-blk-text"
                >
                  <Settings className="size-4" />
                </button>
              </>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {view === "list" ? (
              <InboxList items={items} now={now} onOpen={openItem} />
            ) : (
              <MyProfileProvider>
                <div className="divide-y divide-blk-border">
                  <NotifySwitches
                    kinds={
                      role === "student"
                        ? STUDENT_NOTIFY_KINDS
                        : TEACHER_NOTIFY_KINDS
                    }
                  />
                  <p className="mt-3 px-4 pb-1 text-xs text-blk-muted">
                    {tr("common.language.title")}
                  </p>
                  <LanguageList />
                </div>
              </MyProfileProvider>
            )}
          </div>

          {view === "settings" && (
            <div className="border-t border-blk-border p-2">
              {isSupabaseConfigured && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setTwoFactor(true);
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#17171b] hover:text-blk-accent"
                >
                  <ShieldCheck className="size-4" />
                  {tr("common.notification_bell.dvuhfaktornaya_zaschita")}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setReporting(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#17171b] hover:text-blk-accent"
              >
                <LifeBuoy className="size-4" />
                {tr("common.report_problem.soobschit_o_probleme")}
              </button>
            </div>
          )}

          {role === "teacher" && view === "list" && (
            <div className="border-t border-blk-border p-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setComposing(true);
                }}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#17171b] hover:text-blk-accent"
              >
                <Megaphone className="size-4" />
                {tr("common.announcement_modal.obyavlenie_gruppe")}
              </button>
            </div>
          )}
        </div>
      )}

      {composing && <AnnouncementModal onClose={() => setComposing(false)} />}
      {reporting && <ReportProblemModal onClose={() => setReporting(false)} />}
      {twoFactor && <TwoFactorDialog onClose={() => setTwoFactor(false)} />}
    </div>
  );
}
