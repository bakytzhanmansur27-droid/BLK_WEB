"use client";

import { ChevronDown, LogOut, Settings } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { useSignOut } from "@/components/ui/use-sign-out";
import { NotificationBell } from "@/components/notifications-center/notification-bell";
import type { InboxItem } from "@/lib/data";
import { useCurrentTeacher } from "./data";
import { useTeacherPhoto } from "./teacher-photo";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";
import { formatLongDate } from "@/lib/data";

function greeting(hour: number) {
  if (hour < 5) return tr("teacher.teacher_header.dobroy_nochi");
  if (hour < 12) return tr("teacher.teacher_header.dobroe_utro");
  if (hour < 18) return tr("teacher.teacher_header.dobryy_den");
  return tr("teacher.teacher_header.dobryy_vecher");
}

export function TeacherHeader({
  now,
  onNotification,
  onSettings,
}: {
  now: Date | null;
  /** Клик по уведомлению — открыть раздел кабинета */
  onNotification: (item: InboxItem) => void;
  /** Открыть вкладку «Настройки» */
  onSettings: () => void;
}) {
  const { id: teacherId, teacher, firstName } = useCurrentTeacher();
  const [open, setOpen] = useState(false);
  const { path: photo } = useTeacherPhoto();
  const { signOut, pending: signingOut } = useSignOut();
  const menuRef = useRef<HTMLDivElement>(null);
  const fullName = teacher?.name ?? firstName;

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setOpen(false);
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

  const dateLabel = now && formatLongDate(now.toISOString());

  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-5">
        <BlkLockup size={32} className="shrink-0 gap-2.5">
          <BlkLogo className="text-3xl" />
        </BlkLockup>
        <InstitutionBadge
          short
          className="max-w-44 border-l border-blk-border pl-5 max-sm:hidden"
        />
        <div className="border-l border-blk-border pl-5">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
            {valueLabel(now ? greeting(now.getHours()) : tr("teacher.teacher_header.zdravstvuyte"))}, {firstName}
          </h1>
          <p className="mt-0.5 text-sm text-blk-muted first-letter:uppercase">
            {dateLabel ?? tr("teacher.teacher_header.kabinet_prepodavatelya")}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <NotificationBell
          role="teacher"
          onOpen={onNotification}
          onSettings={onSettings}
        />
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="g-surface g-pressable flex items-center gap-3 rounded-full py-1.5 pr-3 pl-1.5"
          >
            <Avatar seed={teacherId} name={fullName} photo={photo} />
            <div className="text-left leading-tight">
              <div className="text-sm font-medium">{firstName}</div>
              <div className="text-xs text-blk-muted">{valueLabel(teacher?.position)}</div>
            </div>
            <ChevronDown
              className={`size-4 text-blk-muted transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>

          {open && (
            <div
              role="menu"
              className="g-popover absolute top-full right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-blk-border bg-blk-card shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)]"
            >
              <div className="border-b border-blk-border px-4 py-3">
                <div className="text-sm font-medium">{fullName}</div>
                <div data-selectable className="text-xs text-blk-muted">
                  {teacher?.email}
                </div>
                {teacher?.department && (
                  <div className="mt-1 text-xs text-blk-muted">
                    {tr("teacher.teacher_header.kafedra", { department: teacher.department })}
                  </div>
                )}
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  onSettings();
                }}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-(--blk-surface-2) hover:text-blk-text"
              >
                <Settings className="size-4 text-blk-accent" />
                {tr("teacher.profile_screen.nastroyki")}
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={signOut}
                disabled={signingOut}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae] disabled:cursor-wait disabled:opacity-80"
              >
                <LogOut className="size-4" />
                {tr("common.maintenance_screen.vyyti")}
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
