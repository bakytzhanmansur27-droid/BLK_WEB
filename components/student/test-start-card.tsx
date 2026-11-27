"use client";

import { ListChecks, Play } from "lucide-react";
import { primaryButtonClass } from "@/components/ui/modal";
import { TestKindBadge } from "@/components/ui/test-kind-badge";
import type { ActiveTest } from "./data";
import { tr } from "@/lib/i18n";

/**
 * Карточка теста перед началом. preview — предпросмотр преподавателя («Как
 * видит студент»): «Начать тест» видна, но неактивна; вопросов нет.
 */
export function TestStartCard({
  test,
  resuming,
  onStart,
  preview = false,
}: {
  test: ActiveTest;
  resuming: boolean;
  onStart: () => void;
  preview?: boolean;
}) {
  return (
    <section className="mx-auto w-full max-w-2xl rounded-2xl border border-blk-border bg-blk-card p-7 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-2xl bg-blk-accent/10 text-blk-accent">
        <ListChecks className="size-7" />
      </div>
      <div className="mt-4 flex items-center gap-2 text-xs text-blk-muted">
        {test.subject} · {test.teacher}
        <TestKindBadge kind={test.kind} />
      </div>
      <h2 className="mt-1 text-2xl font-semibold tracking-tight">
        {test.title}
      </h2>
      <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
        <div className="rounded-xl border border-blk-border bg-(--blk-surface) p-3">
          <div className="text-xs text-blk-muted">{tr("common.course_testing_tab.voprosov")}</div>
          <div className="text-lg font-semibold">{test.questions.length}</div>
        </div>
        <div className="rounded-xl border border-blk-border bg-(--blk-surface) p-3">
          <div className="text-xs text-blk-muted">{tr("common.course_testing_tab.vremya")}</div>
          <div className="text-lg font-semibold">{tr("common.course_testing_tab.min", { minutes: test.minutes })}</div>
        </div>
      </div>
      <ul className="mx-auto mt-5 max-w-md list-disc space-y-1 pl-5 text-left text-sm text-[#c9c9cf] marker:text-blk-accent">
        <li>{tr("common.course_testing_tab.odin_pravilnyy_otvet_v_kazhdom")}</li>
        <li>{tr("common.course_testing_tab.mezhdu_voprosami_mozhno_svobodno_perehod")}</li>
        <li>{tr("common.course_testing_tab.po_istechenii_vremeni_test_zavershitsya")}</li>
      </ul>
      <button
        type="button"
        onClick={onStart}
        disabled={resuming || preview}
        className={`${primaryButtonClass} mx-auto mt-6`}
      >
        <Play className="size-4" />
        {tr("common.course_testing_tab.nachat_test")}
      </button>
    </section>
  );
}
