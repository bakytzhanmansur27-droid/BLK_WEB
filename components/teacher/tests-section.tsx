"use client";

import {
  CheckCheck,
  CircleStop,
  ClipboardList,
  FilePen,
  FileQuestionMark,
  FileSpreadsheet,
  Plus,
  Rocket,
  Sparkles,
  Timer,
  Trash2,
  Users,
} from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import {
  TEST_KIND_HINT,
  TEST_KINDS,
  type Test,
  type TestKind,
} from "@/lib/data";
import { TestKindBadge } from "@/components/ui/test-kind-badge";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { AiTestWizard } from "./ai-test-wizard";
import { useTeacherId } from "./data";
import { exportExcel } from "./report-export";
import { testReport } from "./reports-data";
import { TestBuilderModal, type TestDraft } from "./test-builder-modal";
import {
  draftFromTest,
  testInputOf,
  testSummaries,
  type TestStatus,
  type TestSummary,
} from "./tests-data";
import { tr, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Filter = "all" | TestStatus;

const filters: { id: Filter; label: string }[] = lazyList(() => ([
  { id: "all", label: tr("teacher.tests_section.vse") },
  { id: "Активен", label: tr("teacher.tests_section.aktivnye") },
  { id: "Завершен", label: tr("teacher.tests_section.zavershennye") },
  { id: "Черновик", label: tr("teacher.tests_section.chernoviki") },
]));

function scoreColor(score: number) {
  if (score >= 80) return { text: "text-emerald-300", bar: "bg-emerald-300" };
  if (score >= 60) return { text: "text-blk-accent", bar: "bg-blk-accent" };
  return { text: "text-[#ff8a94]", bar: "bg-[#ff5c6c]" };
}

/** Черновик: студенты его не видят — открыть, опубликовать или удалить. */
function DraftCard({
  test,
  onOpen,
  onPublish,
  onDelete,
}: {
  test: TestSummary;
  onOpen: () => void;
  onPublish: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex flex-col rounded-xl border border-dashed border-(--blk-border-strong) bg-(--blk-surface) p-4">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-blk-border bg-(--blk-surface-2) px-2 py-0.5 text-[11px] font-medium text-[#c9c9cf]">
          <FilePen className="size-3" />
          {tr("common.value.1v4hc4s")}
        </span>
        <TestKindBadge kind={test.kind} />
        <span className="ml-auto text-[11px] text-blk-muted">{test.date}</span>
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
          {tr("teacher.tests_section.vopr", { questions: test.questions })}
        </span>
        <span className="flex items-center gap-1">
          <Timer className="size-3.5 text-blk-accent" />
          {tr("teacher.tests_section.min", { timeLimit: test.timeLimit })}
        </span>
      </div>

      <div className="mt-auto pt-4">
        <p className="text-xs text-blk-muted">
          {tr("teacher.tests_section.studenty_ne_vidyat_test_poka")}
        </p>
        <button
          type="button"
          onClick={onPublish}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-blk-accent/40 bg-blk-accent/10 py-2 text-xs font-medium text-blk-accent transition-colors hover:bg-blk-accent/20"
        >
          <Rocket className="size-3.5" />
          {tr("teacher.tests_section.opublikovat")}
        </button>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            onClick={onOpen}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-blk-border py-2 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
          >
            <FilePen className="size-3.5" />
            {tr("teacher.tests_section.otkryt")}
          </button>
          <button
            type="button"
            onClick={onDelete}
            aria-label={tr("teacher.tests_section.udalit_chernovik", { title: test.title })}
            title={tr("teacher.tests_section.udalit_chernovik_2")}
            className="flex items-center justify-center rounded-lg border border-blk-border px-3 text-[#c9c9cf] transition-colors hover:border-[#ff5c6c]/40 hover:text-[#ff8a94]"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>
    </li>
  );
}

function TestCard({
  test,
  onFinish,
  onExport,
  onKind,
}: {
  test: TestSummary;
  onFinish: () => void;
  onExport: () => void;
  /** Сменить тип (РК1 / РК2 / экзамен / сессия — подсказка в ведомости) */
  onKind: (kind: TestKind) => void;
}) {
  const active = test.status === "Активен";
  const color = test.avgScore === null ? null : scoreColor(test.avgScore);

  return (
    <li
      className={`flex flex-col rounded-xl border bg-(--blk-surface) p-4 transition-colors ${
        active ? "border-blk-accent/30" : "border-blk-border"
      }`}
    >
      <div className="flex items-center gap-2">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
            active
              ? "border-blk-accent/40 bg-blk-accent/10 text-blk-accent"
              : "border-blk-border bg-(--blk-surface-2) text-blk-muted"
          }`}
        >
          {active ? (
            <span className="size-1.5 animate-pulse rounded-full bg-blk-accent" />
          ) : (
            <CheckCheck className="size-3" />
          )}
          {valueLabel(test.status)}
        </span>
        <TestKindBadge kind={test.kind} />
        <span className="ml-auto text-[11px] text-blk-muted">{test.date}</span>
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
          {tr("teacher.tests_section.vopr", { questions: test.questions })}
        </span>
        <span className="flex items-center gap-1">
          <Timer className="size-3.5 text-blk-accent" />
          {tr("teacher.tests_section.min", { timeLimit: test.timeLimit })}
        </span>
      </div>

      <label
        className="mt-3 flex items-center gap-2 text-xs text-blk-muted"
        title={TEST_KIND_HINT()}
      >
        {tr("common.announcement_modal.tip")}
        <select
          aria-label={tr("teacher.tests_section.tip_testa", { title: test.title })}
          value={test.kind}
          onChange={(e) => onKind(e.target.value as TestKind)}
          className="rounded-lg border border-blk-border bg-(--blk-surface-2) px-2 py-1 text-xs text-[#e4e4e9] outline-none focus:border-blk-accent/60"
        >
          {TEST_KINDS.map((k) => (
            <option key={k}>{valueLabel(k)}</option>
          ))}
        </select>
      </label>

      <div className="mt-auto pt-4">
        <div className="flex items-end justify-between">
          <div>
            <div className="text-[11px] text-blk-muted">{tr("common.teacher_reports_data.sredniy_ball")}</div>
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
            {tr("common.teacher_reports_data.sdali")}
            <div className="text-sm font-medium text-blk-text tabular-nums">
              {test.submitted}/{test.total}
            </div>
          </div>
        </div>
        <div className="mt-2 h-1 overflow-hidden rounded-full bg-(--blk-track)">
          <div
            className={`h-full rounded-full ${color?.bar ?? ""}`}
            style={{ width: `${test.avgScore ?? 0}%` }}
          />
        </div>
        {active && (
          <button
            type="button"
            onClick={onFinish}
            className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-blk-border py-2 text-xs text-[#c9c9cf] transition-colors hover:border-[#ff5c6c]/40 hover:text-[#ff8a94]"
          >
            <CircleStop className="size-3.5" />
            {tr("teacher.tests_section.zavershit_sessiyu")}
          </button>
        )}
        {test.submitted > 0 && (
          <button
            type="button"
            onClick={onExport}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg border border-blk-border py-2 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
          >
            <FileSpreadsheet className="size-3.5" />
            {tr("common.value.txtck0")}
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
  /** Открытый конструктор: testId — черновик на правке, null — новый тест */
  const [builder, setBuilder] = useState<{ testId: string | null } | null>(
    null,
  );
  const [aiOpen, setAiOpen] = useState(false);

  const closeBuilder = useCallback(() => setBuilder(null), []);
  const closeAi = useCallback(() => setAiOpen(false), []);
  const visible = tests.filter((t) => filter === "all" || t.status === filter);
  const countOf = (f: Filter) =>
    tests.filter((t) => f === "all" || t.status === f).length;

  function published(test: {
    title: string;
    group: string;
    questions: number;
    timeLimit: number;
  }) {
    setFilter("all");
    toast.success(tr("teacher.tests_section.testovaya_sessiya_zapuschena_dlya_gruppy", { group: test.group }), {
      description: tr("teacher.tests_section.vopr_min", { title: test.title, questions: test.questions, timeLimit: test.timeLimit }),
    });
  }

  async function handlePublish(draft: TestDraft) {
    const testId = builder?.testId ?? null;
    let input;
    try {
      input = testInputOf(db, draft);
      if (testId) {
        await api.saveTestDraft(testId, input);
        await api.publishTestDraft(testId);
      } else await api.publishTest(input);
    } catch (e) {
      toastDataError(e, tr("teacher.test_builder_modal.test_ne_opublikovan"));
      return;
    }
    setBuilder(null);
    published({ ...input, questions: input.questions.length });
  }

  async function handleSaveDraft(draft: TestDraft) {
    try {
      await api.saveTestDraft(builder?.testId ?? null, testInputOf(db, draft));
    } catch (e) {
      toastDataError(e, tr("teacher.ai_test_wizard.chernovik_ne_sohranen"));
      return;
    }
    setBuilder(null);
    setFilter("Черновик");
    toast.success(tr("teacher.tests_section.chernovik_sohranen"), {
      description: tr("teacher.tests_section.studenty_uvidyat_test_posle_publikacii"),
    });
  }

  function handleAiSaved(test: Test) {
    setAiOpen(false);
    setFilter("Черновик");
    toast.success(tr("teacher.tests_section.chernovik_testa_sohranen"), {
      description: tr("teacher.tests_section.proverte_i_opublikuyte", { title: test.title }),
      action: {
        label: tr("teacher.tests_section.otkryt"),
        onClick: () => setBuilder({ testId: test.id }),
      },
    });
  }

  async function publishDraft(test: TestSummary) {
    if (
      !window.confirm(
        tr("teacher.tests_section.opublikovat_i_zapustit_sessiyu_dlya", { title: test.title, group: test.group }),
      )
    )
      return;
    try {
      await api.publishTestDraft(test.id);
    } catch (e) {
      toastDataError(e, tr("teacher.test_builder_modal.test_ne_opublikovan"));
      return;
    }
    published(test);
  }

  async function deleteDraft(test: TestSummary) {
    if (!window.confirm(tr("teacher.tests_section.udalit_chernovik_3", { title: test.title }))) return;
    try {
      await api.deleteTestDraft(test.id);
    } catch (e) {
      toastDataError(e, tr("teacher.tests_section.chernovik_ne_udalen"));
      return;
    }
    toast.success(tr("teacher.tests_section.chernovik_udalen"), { description: test.title });
  }

  async function finishTest(test: TestSummary) {
    try {
      await api.finishTest(test.id);
    } catch (e) {
      toastDataError(e, tr("teacher.tests_section.sessiya_ne_zavershena"));
      return;
    }
    toast.success(tr("teacher.tests_section.sessiya_zavershena"), {
      description: tr("teacher.tests_section.sdali_iz", { title: test.title, submitted: test.submitted, total: test.total }),
    });
  }

  async function changeKind(test: TestSummary, kind: TestKind) {
    try {
      await api.setTestKind(test.id, kind);
    } catch (e) {
      toastDataError(e, tr("teacher.tests_section.tip_testa_ne_izmenen"));
      return;
    }
    toast.success(tr("teacher.tests_section.tip_testa_2", { kind: valueLabel(kind) }), {
      description:
        kind === "Обычный"
          ? test.title
          : tr("teacher.tests_section.rezultat_poyavitsya_v_vedomosti_podskazk", { title: test.title }),
    });
  }

  function exportResults(test: TestSummary) {
    const report = testReport(db, test.id);
    if (!report) return;
    toast.success(tr("teacher.tests_section.rezultaty_testa_vygruzheny"), {
      description: tr("teacher.tests_section.fayl_sohranen", { exportExcel: exportExcel(report) }),
    });
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <div className="flex items-center gap-3">
          <ClipboardList className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">{tr("teacher.tests_section.testy_i_rubezhnyy_kontrol")}</h2>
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
                    : "border-blk-border text-[#c9c9cf] hover:border-(--blk-border-strong) hover:text-blk-text"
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
            onClick={() => setAiOpen(true)}
            className={secondaryButtonClass}
          >
            <Sparkles className="size-4 text-blk-accent" />
            {tr("teacher.tests_section.sozdat_s_ii")}
          </button>
          <button
            type="button"
            onClick={() => setBuilder({ testId: null })}
            className={primaryButtonClass}
          >
            <Plus className="size-4" strokeWidth={2.5} />
            {tr("teacher.tests_section.sozdat_test")}
          </button>
        </div>
      </div>

      {visible.length > 0 ? (
        <ul className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-4">
          {visible.map((t) =>
            t.status === "Черновик" ? (
              <DraftCard
                key={t.id}
                test={t}
                onOpen={() => setBuilder({ testId: t.id })}
                onPublish={() => publishDraft(t)}
                onDelete={() => deleteDraft(t)}
              />
            ) : (
              <TestCard
                key={t.id}
                test={t}
                onFinish={() => finishTest(t)}
                onExport={() => exportResults(t)}
                onKind={(kind) => changeKind(t, kind)}
              />
            ),
          )}
        </ul>
      ) : (
        <p className="px-6 py-12 text-center text-sm text-blk-muted">
          {tr("teacher.tests_section.testov_v_etoy_kategorii_poka")}
        </p>
      )}

      {builder && (
        <TestBuilderModal
          key={builder.testId ?? "new"}
          defaultGroup={defaultGroup}
          initial={
            builder.testId
              ? (draftFromTest(db, builder.testId) ?? undefined)
              : undefined
          }
          onClose={closeBuilder}
          onPublish={handlePublish}
          onSaveDraft={handleSaveDraft}
        />
      )}

      {aiOpen && (
        <AiTestWizard
          defaultGroup={defaultGroup}
          onClose={closeAi}
          onSaved={handleAiSaved}
        />
      )}
    </section>
  );
}
