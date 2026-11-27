"use client";

import {
  Bell,
  BookOpenCheck,
  Building2,
  CalendarCheck,
  CalendarDays,
  ChartNoAxesColumn,
  ChartNoAxesCombined,
  DoorOpen,
  FileBadge,
  GraduationCap,
  Layers,
  Library,
  LogOut,
  Settings,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { BlkLockup } from "@/components/brand/BlkMark";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { usePendingReceipts } from "@/components/payments/use-pending-receipts";
import { useSignOut } from "@/components/ui/use-sign-out";
import { ADMIN_HOME } from "@/lib/supabase/home";
import { tr, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type NavItem = { label: string; icon: LucideIcon; href?: string };

const navItems: NavItem[] = lazyList(() => ([
  { label: tr("admin.sidebar.obzor"), icon: ChartNoAxesColumn, href: ADMIN_HOME },
  { label: tr("admin.sidebar.analitika"), icon: ChartNoAxesCombined, href: "/analytics" },
  { label: tr("admin.students_view.studenty"), icon: Users, href: "/students" },
  { label: tr("common.titles.prepodavateli"), icon: GraduationCap, href: "/teachers" },
  { label: tr("admin.templates.specialnosti"), icon: Library, href: "/specialties" },
  { label: tr("admin.templates.gruppy"), icon: Layers, href: "/groups" },
  { label: tr("admin.sidebar.auditorii"), icon: DoorOpen, href: "/rooms" },
  { label: tr("admin.sidebar.uchebnye_plany"), icon: BookOpenCheck, href: "/curriculum" },
  { label: tr("admin.templates.raspisanie"), icon: CalendarDays, href: "/schedule" },
  { label: tr("common.titles.exams"), icon: CalendarCheck, href: "/exams" },
  { label: tr("admin.sidebar.opovescheniya"), icon: Bell, href: "/notifications" },
  { label: valueLabel("Справки"), icon: FileBadge, href: "/certificates" },
  { label: valueLabel("Оплата"), icon: Wallet, href: "/payments" },
  { label: tr("common.verify_view.uchrezhdenie"), icon: Building2, href: "/institution" },
  { label: tr("admin.sidebar.nastroyki"), icon: Settings, href: "/settings" },
]));

const itemBase =
  "relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] transition-colors max-md:justify-center max-md:px-0";
const itemIdle = "text-[#c9c9cf] hover:bg-(--blk-surface) hover:text-blk-text";
const itemActive =
  "bg-(--blk-surface-2) text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]";

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function Sidebar() {
  const pathname = usePathname();
  const { signOut, pending } = useSignOut();
  const receipts = usePendingReceipts(pathname);

  function navLink({ label, icon: Icon, href }: NavItem): ReactNode {
    const content = (
      <>
        <Icon
          className="size-[18px] shrink-0 text-blk-accent"
          strokeWidth={2}
        />
        <span className="max-md:sr-only">{label}</span>
        {href === "/payments" && receipts > 0 && (
          <span
            title={tr("admin.sidebar.chekov_na_proverke", { receipts })}
            className="ml-auto rounded-full bg-blk-accent/15 px-1.5 text-[11px] font-medium text-blk-accent tabular-nums max-md:absolute max-md:top-1 max-md:right-1 max-md:ml-0 max-md:size-2 max-md:p-0 max-md:text-[0px] max-md:bg-blk-accent"
          >
            {receipts}
          </span>
        )}
      </>
    );

    if (!href) {
      return (
        <button
          key={label}
          type="button"
          title={tr("common.blink_screen.skoro")}
          className={`${itemBase} ${itemIdle}`}
        >
          {content}
        </button>
      );
    }

    const active = isActive(pathname, href);
    return (
      <Link
        key={label}
        href={href}
        aria-current={active ? "page" : undefined}
        title={label}
        className={`${itemBase} ${active ? itemActive : itemIdle}`}
      >
        {active && (
          <span className="absolute top-1/2 -left-4 max-md:-left-2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-blk-accent shadow-[0_0_10px_color-mix(in_srgb,var(--color-blk-accent)_70%,transparent)]" />
        )}
        {content}
      </Link>
    );
  }

  return (
    // На телефоне — узкая колонка из иконок (подписи — title и sr-only)
    <aside className="g-sidebar sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-blk-border bg-[#0e0e11] px-4 py-8 max-md:w-14 max-md:px-2 max-md:py-5">
      <Link
        href={ADMIN_HOME}
        aria-label="Blvck.App"
        className="self-start px-3 max-md:self-center max-md:px-0"
      >
        {/* Узкая колонка (до md) — только знак: надписи там негде встать */}
        <BlkLockup
          size="lg"
          markClassName="max-md:h-7 max-md:w-auto"
          wordClassName="max-md:hidden"
        />
      </Link>
      <InstitutionBadge className="mt-4 px-3 max-md:hidden" />

      <nav className="mt-10 flex flex-col gap-1.5 overflow-y-auto max-md:mt-6">
        {navItems.slice(0, -1).map(navLink)}
      </nav>

      {/* Настройки — внизу, всегда на экране: разделов больше высоты окна */}
      <div className="mt-auto flex flex-col gap-1.5 pt-1.5">
        {navLink(navItems[navItems.length - 1])}
        <button
          type="button"
          onClick={signOut}
          disabled={pending}
          title={tr("common.maintenance_screen.vyyti")}
          className={`${itemBase} ${itemIdle} disabled:cursor-wait disabled:opacity-80`}
        >
          <LogOut className="size-[18px] text-blk-accent" strokeWidth={2} />
          <span className="max-md:sr-only">{tr("common.maintenance_screen.vyyti")}</span>
        </button>
      </div>
    </aside>
  );
}
