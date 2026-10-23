"use client";

import { Check } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  compareGroupCodes,
  curriculumCopyPlan,
  groupSpecialty,
  SEMESTERS,
  type CurriculumInput,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";

type Props = {
  /** Группа и семестр из фильтров плана */
  initialSource: string | null;
  initialSemester: number | null;
  onClose: () => void;
  onSubmit: (inputs: CurriculumInput[], source: string) => Promise<void>;
};

/**
 * «Скопировать план из группы»: дисциплины, часы и кредиты одной группы
 * (всех семестров или одного) — в выбранные группы; ведущий преподаватель
 * не копируется, уже запланированные дисциплины пропускаются.
 */
export function CopyCurriculumModal({
  initialSource,
  initialSemester,
  onClose,
  onSubmit,
}: Props) {
  const db = useDatabase();
  const withPlan = [...new Set(db.curriculum.map((c) => c.group))].sort(
    compareGroupCodes,
  );
  const [source, setSource] = useState(
    initialSource && withPlan.includes(initialSource)
      ? initialSource
      : (withPlan[0] ?? ""),
  );
  const [semester, setSemester] = useState<number | null>(initialSemester);
  const [targets, setTargets] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [pending, submit] = usePendingSubmit();

  const others = db.groups
    .filter((g) => g.id !== source)
    .sort((a, b) => compareGroupCodes(a.id, b.id));
  const sourceSpecialty = source ? groupSpecialty(db, source) : null;
  const sameSpecialty = sourceSpecialty
    ? others.filter((g) => g.specialtyId === sourceSpecialty.id)
    : [];
  const plan = curriculumCopyPlan(db, source, [...targets], semester);
  const sourceCount = db.curriculum.filter(
    (c) => c.group === source && (semester === null || c.semester === semester),
  ).length;

  function toggle(id: string) {
    setError(null);
    setTargets((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!plan.insert.length) {
      setError(
        targets.size
          ? "Нечего добавлять: эти дисциплины уже есть в планах выбранных групп"
          : "Выберите хотя бы одну группу",
      );
      return;
    }
    void submit(() => onSubmit(plan.insert, source));
  }

  return (
    <Modal title="Скопировать план из группы" size="lg" onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <Field label="Из группы">
            <select
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setTargets(new Set());
              }}
              className={fieldClass}
            >
              {withPlan.length === 0 && (
                <option value="">Планов пока нет</option>
              )}
              {withPlan.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Field label="Семестры">
            <select
              value={semester ?? ""}
              onChange={(e) =>
                setSemester(e.target.value ? Number(e.target.value) : null)
              }
              className={fieldClass}
            >
              <option value="">Все семестры</option>
              {SEMESTERS.map((s) => (
                <option key={s} value={s}>
                  {s} семестр
                </option>
              ))}
            </select>
          </Field>

          <fieldset className="col-span-2 flex flex-col gap-2">
            <legend className="mb-1.5 flex w-full flex-wrap items-center justify-between gap-2 text-xs font-medium text-[#c9c9cf]">
              <span>
                В группы
                {targets.size > 0 && (
                  <span className="ml-1.5 text-blk-muted">
                    · {targets.size}
                  </span>
                )}
              </span>
              {sameSpecialty.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setTargets(new Set(sameSpecialty.map((g) => g.id)))
                  }
                  className="text-blk-accent transition-colors hover:text-(--blk-accent-hover)"
                >
                  Группы специальности «{sourceSpecialty!.name}»
                </button>
              )}
            </legend>
            <div className="flex max-h-48 flex-wrap gap-2 overflow-y-auto">
              {others.map((g) => {
                const active = targets.has(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggle(g.id)}
                    className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs transition-colors ${
                      active
                        ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                        : "border-blk-border bg-[#17171b] text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                    }`}
                  >
                    {active && <Check className="size-3" strokeWidth={3} />}
                    {g.id}
                  </button>
                );
              })}
              {others.length === 0 && (
                <span className="text-sm text-blk-muted">Других групп нет</span>
              )}
            </div>
          </fieldset>

          <div className="col-span-2 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm">
            {targets.size === 0 ? (
              <span className="text-blk-muted">
                В плане {source || "группы"}: {sourceCount} — выберите группы
              </span>
            ) : (
              <>
                Будет добавлено:{" "}
                <span className="font-medium tabular-nums">
                  {plan.insert.length}
                </span>
                {plan.existing > 0 && (
                  <span className="text-blk-muted">
                    {" "}
                    · уже есть в планах: {plan.existing}
                  </span>
                )}
              </>
            )}
            {error && <p className="mt-1 text-xs text-[#ff5c8a]">{error}</p>}
            <p className="mt-1 text-xs text-blk-muted">
              Дисциплины, часы и кредиты. Ведущий преподаватель не копируется —
              назначьте его в плане группы (он даёт доступ к журналу группы).
            </p>
          </div>
        </div>

        <ModalActions
          submitLabel={
            plan.insert.length
              ? `Скопировать: ${plan.insert.length}`
              : "Скопировать"
          }
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
