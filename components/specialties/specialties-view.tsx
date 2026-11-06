"use client";

import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import { Building, GraduationCap, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useDatabase } from "@/lib/data/provider";
import { DepartmentsPanel } from "./departments-panel";
import { SpecialtiesPanel } from "./specialties-panel";
import { tr, lazyList } from "@/lib/i18n";

type Tab = "specialties" | "departments";

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = lazyList(() => ([
  { id: "specialties", label: tr("admin.templates.specialnosti"), icon: GraduationCap },
  { id: "departments", label: tr("admin.specialties_view.kafedry"), icon: Building },
]));

/** Раздел «Специальности»: справочники специальностей и кафедр учреждения. */
export function SpecialtiesView() {
  const db = useDatabase();
  const [tab, setTab] = useState<Tab>("specialties");

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("admin.templates.specialnosti")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.specialties_view.specialnostey_kafedr", { count: db.specialties.length, count2: db.departments.length })}
          </p>
        </div>
        <GlassTabs label={tr("admin.templates.spravochnik")}>
          {TABS.map(({ id, label, icon }) => (
            <GlassTab
              key={id}
              active={tab === id}
              icon={icon}
              onClick={() => setTab(id)}
            >
              {label}
            </GlassTab>
          ))}
        </GlassTabs>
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
