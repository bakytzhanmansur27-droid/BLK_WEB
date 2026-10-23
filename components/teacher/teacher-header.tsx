"use client";

import { ChevronDown, LogOut, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { BlkLogo } from "@/components/ui/blk-logo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { useSignOut } from "@/components/ui/use-sign-out";
import { NotificationBell } from "@/components/notifications-center/notification-bell";
import type { InboxItem } from "@/lib/data";
import { FEATURES } from "@/lib/features";
import { useCurrentTeacher } from "./data";

function greeting(hour: number) {
  if (hour < 5) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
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

  const dateLabel = now?.toLocaleDateString("ru-RU", {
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
            {now ? greeting(now.getHours()) : "Здравствуйте"}, {firstName}
          </h1>
          <p className="mt-0.5 text-sm text-blk-muted first-letter:uppercase">
            {dateLabel ?? "Кабинет преподавателя"}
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
            <Avatar seed={teacherId} name={fullName} />
            <div className="text-left leading-tight">
              <div className="text-sm font-medium">{firstName}</div>
              <div className="text-xs text-blk-muted">{teacher?.position}</div>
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
                <div className="text-xs text-blk-muted">{teacher?.email}</div>
                {teacher?.department && (
                  <div className="mt-1 text-xs text-blk-muted">
                    Кафедра: {teacher.department}
                  </div>
                )}
              </div>
              {/* Раздела профиля пока нет — пункт скрыт (FEATURES.teacherProfileMenu) */}
              {FEATURES.teacherProfileMenu && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setOpen(false);
                    toast("Профиль преподавателя", {
                      description: "Раздел профиля появится в следующей версии",
                    });
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#1c1c21] hover:text-blk-text"
                >
                  <UserRound className="size-4 text-blk-accent" />
                  Профиль
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={signOut}
                disabled={signingOut}
                className="flex w-full items-center gap-3 px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae] disabled:cursor-wait disabled:opacity-80"
              >
                <LogOut className="size-4" />
                Выйти
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
