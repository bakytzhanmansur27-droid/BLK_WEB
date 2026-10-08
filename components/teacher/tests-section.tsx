"use client";

import {
  CheckCheck,
  CircleStop,
  ClipboardList,
  FileQuestionMark,
  FileSpreadsheet,
  Plus,
  Timer,
  Users,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { DataError } from "@/lib/data";
import { toastDataError } from "@/components/ui/data-error-toast";
import { primaryButtonClass } from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { useTeacherId } from "./data";
import { exportExcel } from "./report-export";
import { testReport } from "./reports-data";
import { TestBuilderModal, type TestDraft } from "./test-builder-modal";
import { testSummaries, type TestStatus, type TestSummary } from "./tests-data";

type Filter = "all" | TestStatus;

const filters: { id: Filter; label: string }[] = [
  { id: "all", label: "Все" },
  { id: "Активен", label: "Активные" },
  { id: "Завершен", label: "Завершенные" },
];

function scoreColor(score: number) {
  if (score >= 80) return { text: "text-emerald-300", bar: "bg-emerald-300" };
  if (score >= 60) return { text: "text-blk-accent", bar: "bg-blk-accent" };
  return { text: "text-[#ff8fae]", bar: "bg-[#ff5c8a]" };
}

function TestCard({
  test,
  onFinish,
  onExport,
}: {
  test: TestSummary;
  onFinish: () => void;
  onExport: () => void;
}) {
  const active = test.status === "Активен";
  const color = test.avgScore === null ? null : scoreColor(test.avgScore);

  return (
    <li
      className={`flex flex-col rounded-xl border bg-[#17171b] p-4 transition-colors ${
        active ? "border-blk-accent/30" : "border-blk-border"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
            active
              ? "border-blk-accent/40 bg-blk-accent/10 text-blk-accent"
              : "border-blk-border bg-[#1f1f24] text-blk-muted"
          }`}
        >
          {active ? (
            <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
          ) : (
            <CheckCheck className="size-3" />
          )}
          {test.status}
        </span>
        <span className="text-[11px] text-blk-muted">{test.date}</span>
      </div>

      <h3 className="mt-3 line-clamp-2 text-sm leading-snug font-medium">
        {test.title}
      </h3>
      <div className="mt-1 flex items-center gap-1.5 text-xs text-blk-muted">
        <span className="truncate">{test.subject}</span>
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#c9c9cf]">
        <span className="flex items-center gap-1">
          <Users className="size-3.5 text-blk-accent" />
          {test.group}
        </span>
        <span className="flex items-center gap-1">
          <FileQuestionMark className="size-3.5 text-blk-accent" />
          {test.questions} вопр.
        </span>
        <span className="flex items-center gap-1">
          <Timer className="size-3.5 text-blk-accent" />
          {test.timeLimit} мин
        </span>
      </div>

      <div className="mt-auto pt-4">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[11px] text-blk-muted">Средний балл</div>
            <div
              className={`text-2xl font-semibold tabular-nums ${color?.text ?? "text-blk-muted"}`}
            >
              {test.avgScore ?? "—"}
              {test.avgScore !== null && (
                <span className="text-xs font-normal text-blk-muted">
                  {" "}
                  / 100
                </span>
              )}
            </div>
          </div>
          <div className="text-right text-[11px] text-blk-muted">
            Сдали
            <div className="text-sm font-medium text-blk-text tabular-nums">
              {test.submitted}/{test.total}
            </div>
          </div>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#26262c]">
          <div
            className={`h-full rounded-full ${color?.bar ?? ""}`}
            style={{ width: `${test.avgScore ?? 0}%` }}
          />
        </div>
        {active && (
          <button
            type="button"
            onClick={onFinish}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-blk-border py-2 text-xs text-[#c9c9cf] transition-colors hover:border-[#ff5c8a]/40 hover:text-[#ff8fae]"
          >
            <CircleStop className="size-3.5" />
            Завершить сессию
          </button>
        )}
        {test.submitted > 0 && (
          <button
            type="button"
            onClick={onExport}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-blk-border py-2 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
          >
            <FileSpreadsheet className="size-3.5" />
            Скачать Excel
          </button>
        )}
      </div>
    </li>
  );
}

export function TestsSection({ defaultGroup }: { defaultGroup: string }) {
  const db = useDatabase();
  const api = useDataApi();
  const now = useNow();
  const tests = testSummaries(db, useTeacherId(), now);
  const [filter, setFilter] = useState<Filter>("all");
  const [builderOpen, setBuilderOpen] = useState(false);

  const closeBuilder = useCallback(() => setBuilderOpen(false), []);
  const visible = tests.filter((t) => filter === "all" || t.status === filter);
  const countOf = (f: Filter) =>
    tests.filter((t) => f === "all" || t.status === f).length;

  async function handlePublish(draft: TestDraft) {
    const subjectId = db.subjects.find((s) => s.name === draft.subject)?.id;
    try {
      if (!subjectId) throw new DataError("Выберите дисциплину");
      await api.publishTest({
        title: draft.title,
        subjectId,
        group: draft.group,
        timeLimit: Number(draft.timeLimit),
        questions: draft.questions.map((q) => ({
          text: q.text.trim(),
          options: q.options.map((o) => o.text.trim()),
          correct: q.options.flatMap((o, i) => (o.correct ? [i] : [])),
        })),
      });
    } catch (e) {
      toastDataError(e, "Тест не опубликован");
      return;
    }
    setFilter("all");
    setBuilderOpen(false);
    toast.success(`Тестовая сессия запущена для группы ${draft.group}`, {
      description: `«${draft.title}» · ${draft.questions.length} вопр. · ${draft.timeLimit} мин`,
    });
  }

  async function finishTest(test: TestSummary) {
    try {
      await api.finishTest(test.id);
    } catch (e) {
      toastDataError(e, "Сессия не завершена");
      return;
    }
    toast.success("Сессия завершена", {
      description: `${test.title} · сдали ${test.submitted} из ${test.total}`,
    });
  }

  function exportResults(test: TestSummary) {
    const report = testReport(db, test.id);
    if (!report) return;
    toast.success("Результаты теста выгружены", {
      description: `Файл ${exportExcel(report)} сохранен`,
    });
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <div className="flex items-center gap-3">
          <ClipboardList className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">Тесты и рубежный контроль</h2>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-1.5">
            {filters.map((f) => (
              <button
                key={f.id}
                type="button"
                aria-pressed={filter === f.id}
                onClick={() => setFilter(f.id)}
                className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                  filter === f.id
                    ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                    : "border-blk-border text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                }`}
              >
                {f.label}{" "}
                <span className="text-blk-muted tabular-nums">
                  {countOf(f.id)}
                </span>
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setBuilderOpen(true)}
            className={primaryButtonClass}
          >
            <Plus className="size-4" strokeWidth={2.5} />
            Создать тест
          </button>
        </div>
      </div>

      {visible.length > 0 ? (
        <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {visible.map((t) => (
            <TestCard
              key={t.id}
              test={t}
              onFinish={() => finishTest(t)}
              onExport={() => exportResults(t)}
            />
          ))}
        </ul>
      ) : (
        <p className="px-6 py-12 text-center text-sm text-blk-muted">
          Тестов в этой категории пока нет
        </p>
      )}

      {builderOpen && (
        <TestBuilderModal
          defaultGroup={defaultGroup}
          onClose={closeBuilder}
          onPublish={handlePublish}
        />
      )}
    </section>
  );
}
