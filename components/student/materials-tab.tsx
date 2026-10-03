"use client";

import { BookOpen, Download, FolderOpen } from "lucide-react";
import { useState } from "react";
import { fileIcon } from "@/components/ui/file-icon";
import { useOpenFile } from "@/components/ui/use-open-file";
import { formatSize, MATERIAL_CATEGORIES } from "@/lib/data";
import { useStudentMaterials, type StudentMaterial } from "./data";

type Filter = "all" | StudentMaterial["category"];

/** Материалы по дисциплинам + фильтр по категории — общая логика веба и мобильной. */
export function useMaterialsView() {
  const materials = useStudentMaterials();
  const [filter, setFilter] = useState<Filter>("all");
  const visible = materials.filter(
    (m) => filter === "all" || m.category === filter,
  );
  const bySubject = [...new Set(visible.map((m) => m.subject))]
    .sort((a, b) => a.localeCompare(b, "ru"))
    .map((subject) => ({
      subject,
      files: visible.filter((m) => m.subject === subject),
    }));
  const filters: { id: Filter; label: string; count: number }[] = [
    { id: "all", label: "Все", count: materials.length },
    ...MATERIAL_CATEGORIES.map((c) => ({
      id: c,
      label: c,
      count: materials.filter((m) => m.category === c).length,
    })),
  ];
  return { total: materials.length, filter, setFilter, filters, bySubject };
}

export function MaterialsTab() {
  const { total, filter, setFilter, filters, bySubject } = useMaterialsView();
  const openFile = useOpenFile();

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
              filter === f.id
                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
            }`}
          >
            {f.label}
            <span className="text-blk-muted tabular-nums">{f.count}</span>
          </button>
        ))}
      </div>

      {bySubject.map(({ subject, files }) => (
        <section
          key={subject}
          className="rounded-2xl border border-blk-border bg-blk-card"
        >
          <div className="flex items-center gap-3 border-b border-blk-border px-6 py-4">
            <BookOpen className="size-5 text-blk-accent" />
            <h2 className="text-lg font-medium">{subject}</h2>
            <span className="rounded-full bg-[#1f1f24] px-2 py-0.5 text-xs text-blk-muted tabular-nums">
              {files.length}
            </span>
          </div>
          <ul className="flex flex-col gap-2 p-4">
            {files.map((m) => {
              const Icon = fileIcon(m.name);
              return (
                <li
                  key={m.id}
                  className="flex items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-3"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#1f1f24] text-blk-accent">
                    <Icon className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{m.name}</div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-blk-muted">
                      <span className="text-blk-accent/90">{m.category}</span>·
                      {m.assignment && (
                        <>
                          <span className="max-w-56 truncate">
                            ТЗ: {m.assignment}
                          </span>
                          ·
                        </>
                      )}
                      <span>{m.teacher}</span>·<span>{formatSize(m.size)}</span>
                      ·<span>{m.date}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openFile("material", m.storagePath, m.name)}
                    className="flex shrink-0 items-center gap-1.5 rounded-lg border border-blk-border px-3 py-1.5 text-xs font-medium text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
                  >
                    <Download className="size-3.5" />
                    Скачать
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}

      {bySubject.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-16 text-center">
          <FolderOpen className="size-8 text-[#3a3a42]" />
          <p className="text-sm text-blk-muted">
            {total === 0
              ? "Преподаватели ещё не загрузили материалы для вашей группы"
              : "В этой категории материалов нет"}
          </p>
        </div>
      )}
    </div>
  );
}
