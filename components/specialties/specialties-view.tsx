"use client";

import { Building, GraduationCap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useDatabase } from "@/lib/data/provider";
import { DepartmentsPanel } from "./departments-panel";
import { SpecialtiesPanel } from "./specialties-panel";

type Tab = "specialties" | "departments";

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "specialties", label: "Специальности", icon: GraduationCap },
  { id: "departments", label: "Кафедры", icon: Building },
];

/** Раздел «Специальности»: справочники специальностей и кафедр учреждения. */
export function SpecialtiesView() {
  const db = useDatabase();
  const [tab, setTab] = useState<Tab>("specialties");

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            Специальности
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            Специальностей: {db.specialties.length} · кафедр:{" "}
            {db.departments.length}
          </p>
        </div>
        <div
          role="tablist"
          aria-label="Справочник"
          className="flex rounded-xl border border-blk-border bg-blk-card p-1"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors ${
                tab === id
                  ? "bg-[#1f1f24] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                  : "text-blk-muted hover:text-blk-text"
              }`}
            >
              <Icon
                className={`size-4 ${tab === id ? "text-blk-accent" : ""}`}
              />
              {label}
            </button>
          ))}
        </div>
      </header>

      <div hidden={tab !== "specialties"}>
        <SpecialtiesPanel />
      </div>
      <div hidden={tab !== "departments"}>
        <DepartmentsPanel />
      </div>
    </main>
  );
}
