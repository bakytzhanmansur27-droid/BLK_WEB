"use client";

import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { GlassTab, GlassTabs } from "@/components/glass/tabs";

/** Выбранная вкладка и клавиши ← →: фокус идёт за выбором. */
export function useTabs(count: number) {
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);

  function onKey(e: KeyboardEvent) {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (active + step + count) % count;
    setActive(next);
    list.current?.querySelectorAll("button")[next]?.focus();
  }

  return { active, setActive, list, onKey };
}

/**
 * Переключатель ролей. Панели приходят готовыми с сервера: здесь только выбор
 * и клавиши ← →. Скрытые панели остаются в HTML и доступны поиску.
 */
export function RoleTabs({
  label,
  tabs,
  className,
  children,
}: {
  label: string;
  tabs: { id: string; label: string }[];
  className: string;
  children: ReactNode[];
}) {
  const { active, setActive, list, onKey } = useTabs(tabs.length);

  return (
    <>
      <GlassTabs label={label} className={className} ref={list} onKeyDown={onKey}>
        {tabs.map((t, i) => (
          <GlassTab
            key={t.id}
            id={`tab-${t.id}`}
            active={i === active}
            panel={`panel-${t.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
          >
            {t.label}
          </GlassTab>
        ))}
      </GlassTabs>
      {tabs.map((t, i) => (
        <div
          key={t.id}
          id={`panel-${t.id}`}
          role="tabpanel"
          aria-labelledby={`tab-${t.id}`}
          hidden={i !== active}
        >
          {children[i]}
        </div>
      ))}
    </>
  );
}
