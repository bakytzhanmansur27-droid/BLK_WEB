"use client";

import {
  Bell,
  BookOpenCheck,
  Building2,
  CalendarDays,
  ChartNoAxesColumn,
  ChartNoAxesCombined,
  DoorOpen,
  Gauge,
  GraduationCap,
  Layers,
  LogOut,
  Settings,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAppStatus } from "@/components/app-status";
import { BlkLogo } from "@/components/ui/blk-logo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { useSignOut } from "@/components/ui/use-sign-out";

const navItems: { label: string; icon: LucideIcon; href?: string }[] = [
  { label: "Обзор", icon: ChartNoAxesColumn, href: "/" },
  { label: "Аналитика", icon: ChartNoAxesCombined, href: "/analytics" },
  { label: "Студенты", icon: Users, href: "/students" },
  { label: "Преподаватели", icon: GraduationCap, href: "/teachers" },
  { label: "Группы", icon: Layers, href: "/groups" },
  { label: "Аудитории", icon: DoorOpen, href: "/rooms" },
  { label: "Учебные планы", icon: BookOpenCheck, href: "/curriculum" },
  { label: "Расписание", icon: CalendarDays, href: "/schedule" },
  { label: "Оповещения", icon: Bell, href: "/notifications" },
  { label: "Учреждение", icon: Building2, href: "/institution" },
  { label: "Настройки", icon: Settings, href: "/settings" },
];

const itemBase =
  "relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] transition-colors max-md:justify-center max-md:px-0";
const itemIdle = "text-[#c9c9cf] hover:bg-[#16161a] hover:text-blk-text";
const itemActive =
  "bg-[#1c1c21] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]";

function isActive(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function Sidebar() {
  const pathname = usePathname();
  const { signOut, pending } = useSignOut();
  const developer = useAppStatus()?.developer ?? false;

  return (
    // На телефоне — узкая колонка из иконок (подписи — title и sr-only)
    <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col border-r border-blk-border bg-[#0e0e11] px-4 py-8 max-md:w-14 max-md:px-2 max-md:py-5">
      <Link href="/" className="self-start px-3 max-md:self-center max-md:px-0">
        <BlkLogo className="text-3xl max-md:text-base" />
      </Link>
      <InstitutionBadge className="mt-4 px-3 max-md:hidden" />

      <nav className="mt-10 flex flex-col gap-1.5 overflow-y-auto max-md:mt-6">
        {navItems.map(({ label, icon: Icon, href }) => {
          const content = (
            <>
              <Icon
                className="size-[18px] shrink-0 text-blk-accent"
                strokeWidth={2}
              />
              <span className="max-md:sr-only">{label}</span>
            </>
          );

          if (!href) {
            return (
              <button
                key={label}
                type="button"
                title="Скоро"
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
        })}
        {/* Только владельцу платформы (profiles.is_developer) */}
        {developer && (
          <Link
            href="/dev"
            title="Панель разработчика"
            className={`${itemBase} ${itemIdle} mt-3 border-t border-blk-border pt-4 max-md:pt-3`}
          >
            <Gauge
              className="size-[18px] shrink-0 text-blk-accent"
              strokeWidth={2}
            />
            <span className="max-md:sr-only">Разработчик</span>
          </Link>
        )}
      </nav>

      <button
        type="button"
        onClick={signOut}
        disabled={pending}
        title="Выйти"
        className={`mt-auto ${itemBase} ${itemIdle} disabled:cursor-wait disabled:opacity-80`}
      >
        <LogOut className="size-[18px] text-blk-accent" strokeWidth={2} />
        <span className="max-md:sr-only">Выйти</span>
      </button>
    </aside>
  );
}
