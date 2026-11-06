"use client";

import type { ReactNode } from "react";
import { useTabs } from "./role-tabs";
import s from "./landing.module.css";

/**
 * Вкладки мини-окна в hero. Панели приходят с сервера и лежат в одной ячейке
 * сетки: высота окна — по самой высокой, при переключении ничего не прыгает.
 */
export function WindowTabs({
  label,
  tabs,
  children,
}: {
  label: string;
  tabs: { id: string; label: string }[];
  children: ReactNode[];
}) {
  const { active, setActive, list, onKey } = useTabs(tabs.length);
  return (
    <>
      <div
        ref={list}
        role="tablist"
        aria-label={label}
        className={`g-tabs ${s.windowTabs}`}
        onKeyDown={onKey}
      >
        {tabs.map((t, i) => (
          <button
            key={t.id}
            id={`window-tab-${t.id}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-controls={`window-panel-${t.id}`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`g-tab ${i === active ? "g-tab-on" : ""}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className={s.windowPanels}>
        {tabs.map((t, i) => (
          <div
            key={t.id}
            id={`window-panel-${t.id}`}
            role="tabpanel"
            aria-labelledby={`window-tab-${t.id}`}
            data-active={i === active || undefined}
            className={s.windowPanel}
          >
            {children[i]}
          </div>
        ))}
      </div>
    </>
  );
}
