"use client";

import {
  Activity,
  Building2,
  HeartPulse,
  LifeBuoy,
  LogOut,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useState, useSyncExternalStore, type ComponentType } from "react";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { useSignOut } from "@/components/ui/use-sign-out";
import { AiSection } from "./ai-section";
import { HealthSection } from "./health-section";
import { InstitutionsSection } from "./institutions-section";
import { MaintenanceSection } from "./maintenance-section";
import { TicketsSection } from "./tickets-section";
import { UsageSection } from "./usage-section";

/**
 * Разделы панели. Новый раздел — ещё одна строка здесь и свой компонент;
 * адрес — /dev#<id>.
 */
export const DEV_SECTIONS: {
  id: string;
  label: string;
  icon: LucideIcon;
  description: string;
  Component: ComponentType;
}[] = [
  {
    id: "health",
    label: "Здоровье",
    icon: HeartPulse,
    description: "База, задачи по расписанию, push, окружение, Gemini",
    Component: HealthSection,
  },
  {
    id: "institutions",
    label: "Учреждения",
    icon: Building2,
    description:
      "Учреждения платформы: договор, статус, админы — только количества людей",
    Component: InstitutionsSection,
  },
  {
    id: "usage",
    label: "Использование",
    icon: Activity,
    description: "Пользователи и действия по дням — только количества",
    Component: UsageSection,
  },
  {
    id: "ai",
    label: "ИИ",
    icon: Sparkles,
    description: "Запросы к Gemini: объём, ошибки, запасная модель, задержка",
    Component: AiSection,
  },
  {
    id: "tickets",
    label: "Обращения",
    icon: LifeBuoy,
    description: "«Сообщить о проблеме» от всех ролей",
    Component: TicketsSection,
  },
  {
    id: "maintenance",
    label: "Обслуживание",
    icon: Wrench,
    description: "Режим технических работ и предупреждение о них",
    Component: MaintenanceSection,
  },
];

const DEFAULT_SECTION = DEV_SECTIONS[0].id;

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const readHash = () => {
  const id = window.location.hash.slice(1);
  return DEV_SECTIONS.some((s) => s.id === id) ? id : DEFAULT_SECTION;
};

/**
 * Панель разработчика: разделы слева (на телефоне — лентой сверху). Раздел
 * загружается при первом открытии и остаётся смонтированным (hidden).
 */
export function DevView() {
  const active = useSyncExternalStore(
    subscribeHash,
    readHash,
    () => DEFAULT_SECTION,
  );
  const [visited, setVisited] = useState<Set<string>>(() => new Set());
  if (!visited.has(active)) setVisited(new Set(visited).add(active));
  const current = DEV_SECTIONS.find((s) => s.id === active)!;
  const { signOut, pending } = useSignOut();

  return (
    <main
      data-selectable
      className="min-h-screen flex-1 bg-blk-bg px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))] text-blk-text sm:px-8"
    >
      <div className="mx-auto max-w-6xl">
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <BlkLockup size={28} className="gap-2">
            <BlkLogo className="text-2xl" />
          </BlkLockup>
          <span className="rounded-full border border-blk-accent/30 bg-blk-accent/10 px-2.5 py-0.5 text-xs font-medium text-blk-accent">
            Разработчик
          </span>
          {/* У разработчика нет кабинета учреждения — только выход */}
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={pending}
            className="ml-auto flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-blk-muted transition-colors hover:bg-(--blk-surface) hover:text-blk-text disabled:opacity-60"
          >
            <LogOut className="size-4" />
            Выйти
          </button>
        </header>

        <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
          <nav
            aria-label="Разделы панели"
            className="flex gap-1 overflow-x-auto rounded-2xl border border-blk-border bg-blk-card p-2 lg:sticky lg:top-6 lg:flex-col"
          >
            {DEV_SECTIONS.map(({ id, label, icon: Icon }) => {
              const selected = id === active;
              return (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={selected ? "page" : undefined}
                  className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                    selected
                      ? "bg-(--blk-surface-2) text-blk-text"
                      : "text-[#c9c9cf] hover:bg-(--blk-surface) hover:text-blk-text"
                  }`}
                >
                  <Icon
                    className={`size-4 ${selected ? "text-blk-accent" : "text-blk-muted"}`}
                  />
                  {label}
                </a>
              );
            })}
          </nav>

          <div className="min-w-0">
            <div className="mb-5">
              <h1 className="text-2xl font-semibold tracking-tight sm:text-[28px]">
                {current.label}
              </h1>
              <p className="mt-1 text-sm text-blk-muted">
                {current.description}
              </p>
            </div>
            {DEV_SECTIONS.map(({ id, Component }) =>
              visited.has(id) ? (
                <div key={id} hidden={id !== active}>
                  <Component />
                </div>
              ) : null,
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
