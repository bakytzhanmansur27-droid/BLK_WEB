"use client";

import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { BlkLogo } from "@/components/ui/blk-logo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { useSignOut } from "@/components/ui/use-sign-out";
import { NotificationBell } from "@/components/notifications-center/notification-bell";
import type { InboxItem } from "@/lib/data";
import { useCurrentTeacher } from "./data";
import { useTeacherPhoto } from "./teacher-photo";
import { TeacherProfileModal } from "./teacher-profile-modal";
import { tr, intlLocale } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

function greeting(hour: number) {
  if (hour < 5) return tr("teacher.teacher_header.dobroy_nochi");
  if (hour < 12) return tr("teacher.teacher_header.dobroe_utro");
  if (hour < 18) return tr("teacher.teacher_header.dobryy_den");
  return tr("teacher.teacher_header.dobryy_vecher");
}

export function TeacherHeader({
  now,
  onNotification,
}: {
  now: Date | null;
  /** Клик по уведомлению — открыть раздел кабинета */
  onNotification: (item: InboxItem) => void;
}) {
  const { id: teacherId, teacher, firstName } = useCurrentTeacher();
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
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

  const dateLabel = now?.toLocaleDateString(intlLocale(), {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  return (
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-5">
        <BlkLogo className="text-3xl" />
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
        <NotificationBell role="teacher" onOpen={onNotification} />
        <div ref={menuRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-3 rounded-2xl border border-blk-border bg-blk-card py-1.5 pr-3 pl-1.5 transition-colors hover:border-[#34343b]"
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
              className="absolute top-full right-0 z-30 mt-2 w-64 overflow-hidden rounded-xl border border-blk-border bg-blk-card shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)]"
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
                  setProfileOpen(true);
                }}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#1c1c21] hover:text-blk-text"
              >
                <UserRound className="size-4 text-blk-accent" />
                {tr("teacher.teacher_mobile_app.profil")}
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
      {profileOpen && (
        <TeacherProfileModal onClose={() => setProfileOpen(false)} />
      )}
    </header>
  );
}
