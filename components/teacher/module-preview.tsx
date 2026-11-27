"use client";

import { ArrowLeft, FolderOpen, Layers, ScanEye } from "lucide-react";
import { useEffect } from "react";
import { AttachedFiles } from "@/components/student/attached-files";
import { CourseModuleView } from "@/components/student/course-module";
import { TestStartCard } from "@/components/student/test-start-card";
import { secondaryButtonClass } from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import type { ModulePreviewData } from "./module-preview-data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Ширина предпросмотра: телефон — как мобилка (390 px), компьютер — как веб. */
export type PreviewWidth = "phone" | "desktop";

/** id обёртки модуля — прокрутка к нему по «Как видит студент» на карточке. */
export const previewAnchor = (moduleId: string) => `module-preview-${moduleId}`;

/** Сдача в предпросмотре не происходит: кнопки неактивны, сюда не дойдёт. */
const noSubmit = async () => false;

/**
 * «Как видит студент»: модули группы × дисциплины теми же компонентами, что у
 * студента (CourseModuleView → AssignmentCard → SolutionForm, карточка теста),
 * с реальными данными. Только чтение: «Сдать», «Прикрепить файл», «Начать
 * тест» видны, но неактивны; ничего не пишется в базу. Скрытые модули и
 * черновики тестов — с бейджем «Черновик». Вопросы тестов не показываются.
 */
export function ModulePreview({
  data,
  width,
  focus,
  onBack,
}: {
  data: ModulePreviewData;
  width: PreviewWidth;
  /** Модуль, с которого открыли предпросмотр, — прокрутить к нему */
  focus: string | null;
  onBack: () => void;
}) {
  const now = useNow();
  const compact = width === "phone";

  useEffect(() => {
    if (!focus) return;
    requestAnimationFrame(() =>
      document
        .getElementById(previewAnchor(focus))
        ?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }, [focus]);

  const empty =
    !data.modules.length && !data.common.length && !data.tests.length;

  return (
    <div className="flex flex-col gap-4" data-module-preview={width}>
      <div
        role="note"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blk-accent/30 bg-blk-accent/10 px-4 py-3"
      >
        <p className="flex min-w-0 items-center gap-2 text-sm text-blk-text">
          <ScanEye className="size-4 shrink-0 text-blk-accent" aria-hidden />
          {tr("teacher.module_preview.banner")}
        </p>
        <button
          type="button"
          onClick={onBack}
          className={`${secondaryButtonClass} min-h-11`}
        >
          <ArrowLeft className="size-4" />
          {tr("teacher.module_preview.back")}
        </button>
      </div>

      {/* Неактивные кнопки студента — приглушены (у общих классов нет disabled:) */}
      <div
        className={`flex w-full flex-col gap-4 [&_button:disabled]:cursor-not-allowed [&_button:disabled]:opacity-55 ${
          compact
            ? "mx-auto max-w-[390px] rounded-[28px] border border-blk-border p-3"
            : ""
        }`}
      >
        <h3 className="flex items-center gap-2 text-base font-medium">
          <Layers className="size-4 text-blk-accent" aria-hidden />
          {data.subject}
        </h3>

        {empty && (
          <p className="rounded-xl border border-dashed border-blk-border px-4 py-10 text-center text-sm text-blk-muted">
            {tr("common.course_study_screen.prepodavateli_esche_ne_dobavili_moduli")}
          </p>
        )}

        {data.modules.map((item) => (
          <div
            key={item.module.id}
            id={previewAnchor(item.module.id)}
            className="scroll-mt-24"
          >
            <CourseModuleView
              item={item}
              now={now}
              onSubmit={noSubmit}
              compact={compact}
              preview
              draft={item.draft}
            />
          </div>
        ))}

        {data.common.length > 0 && (
          <section
            aria-label={tr("common.course_study_screen.obschee")}
            className="rounded-2xl border border-blk-border bg-(--blk-surface-soft) p-4"
          >
            <div className="flex items-center gap-2">
              <FolderOpen className="size-4 text-blk-accent" />
              <h3 className="font-medium">
                {tr("common.course_study_screen.obschee")}
              </h3>
              <span className="text-xs text-blk-muted">
                {tr("common.course_study_screen.dlya_vseh_grupp")}
              </span>
            </div>
            <AttachedFiles files={data.common} kind={null} compact={compact} />
          </section>
        )}

        {data.tests.map(({ test, draft }) => (
          <div key={test.id} className="flex flex-col gap-2" data-preview-test>
            {draft && (
              <span
                data-preview-draft
                className="self-center rounded-full border border-dashed border-(--blk-border-strong) px-2 py-0.5 text-xs text-blk-muted"
              >
                {valueLabel("Черновик")}
              </span>
            )}
            <TestStartCard
              test={test}
              resuming={false}
              onStart={() => {}}
              preview
            />
          </div>
        ))}
      </div>
    </div>
  );
}
