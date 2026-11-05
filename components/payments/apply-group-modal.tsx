"use client";

import { Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import {
  academicYearLabel,
  compareGroupCodes,
  moneyText,
  PLAN_COMMENT_MAX,
  type TuitionPlan,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { paymentsApi } from "@/lib/data/payments-api";
import { firstDueDate, planInput } from "./plan-modal";
import { ScheduleEditor, type DraftItem } from "./schedule-editor";
import { MoneyInput } from "./ui";

/**
 * «Применить к группе»: один план (сумма, скидка, график) всем обучающимся
 * группы на платной основе (apply_tuition_plan). У кого план на этот год уже
 * есть — заменить, только если отмечено. Потом план правится у каждого.
 */
export function ApplyGroupModal({
  year,
  group: initialGroup,
  plans,
  onClose,
  onSaved,
}: {
  year: number;
  group: string | null;
  plans: Pick<TuitionPlan, "studentId" | "academicYear">[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const db = useDatabase();
  const groups = [...db.groups].sort((a, b) => compareGroupCodes(a.id, b.id));
  const [group, setGroup] = useState(initialGroup ?? groups[0]?.id ?? "");
  const [total, setTotal] = useState("");
  const [discount, setDiscount] = useState("");
  const [comment, setComment] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [replace, setReplace] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, submit] = usePendingSubmit();
  const { due } = planInput(total, discount, comment, items);

  const members = db.students.filter(
    (s) => s.group === group && !s.archivedAt && s.status === "Активен",
  );
  const paid = members.filter((s) => s.funding === "Платное");
  const withPlan = paid.filter((s) =>
    plans.some((p) => p.studentId === s.id && p.academicYear === year),
  ).length;
  const others = members.length - paid.length;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const { input, error: invalid } = planInput(
      total,
      discount,
      comment,
      items,
    );
    if (!group) return setError("Выберите группу");
    if (!input || invalid) return setError(invalid);
    void submit(async () => {
      try {
        const r = await paymentsApi.applyToGroup(group, year, input, replace);
        const parts = [
          r.applied && `новых планов: ${r.applied}`,
          r.replaced && `заменено: ${r.replaced}`,
          r.skipped && `пропущено (план уже есть): ${r.skipped}`,
        ].filter(Boolean);
        toast.success(`План применён к группе ${group}`, {
          description:
            parts.join(", ") || "В группе нет студентов на платной основе",
        });
        onSaved();
      } catch (err) {
        toastDataError(err, "План не применён");
      }
    });
  }

  return (
    <Modal
      title={`Применить план к группе · ${academicYearLabel(year)}`}
      size="lg"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} noValidate>
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto px-6 py-5">
          <Field label="Группа">
            <select
              value={group}
              onChange={(e) => setGroup(e.target.value)}
              className={fieldClass}
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.id}
                </option>
              ))}
            </select>
          </Field>
          <p className="flex items-start gap-2 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm">
            <Users className="mt-0.5 size-4 shrink-0 text-blk-accent" />
            <span>
              На платной основе: <b className="tabular-nums">{paid.length}</b>
              {withPlan > 0 && (
                <span className="text-amber-300">
                  {" "}
                  · уже с планом: {withPlan}
                </span>
              )}
              {others > 0 && (
                <span className="text-blk-muted">
                  {" "}
                  · остальным {others} (грант или основа не указана) план не
                  применяется
                </span>
              )}
            </span>
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Всего к оплате за год">
              <MoneyInput
                value={total}
                onChange={(e) => {
                  setTotal(e.target.value);
                  setError(null);
                }}
                placeholder="600 000"
              />
            </Field>
            <Field label="Скидка (необязательно)">
              <MoneyInput
                value={discount}
                onChange={(e) => {
                  setDiscount(e.target.value);
                  setError(null);
                }}
                placeholder="0"
              />
            </Field>
          </div>
          <Field label="Комментарий (видят студенты)">
            <input
              value={comment}
              maxLength={PLAN_COMMENT_MAX}
              onChange={(e) => setComment(e.target.value)}
              className={fieldClass}
            />
          </Field>
          <div>
            <h3 className="mb-2 text-sm font-medium">График платежей</h3>
            <ScheduleEditor
              items={items}
              onChange={(next) => {
                setItems(next);
                setError(null);
              }}
              due={due}
              defaultFirst={firstDueDate(year)}
            />
          </div>
          {withPlan > 0 && (
            <label className="flex items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
                className="mt-0.5 size-4 accent-[var(--color-blk-accent)]"
              />
              <span>
                Заменить существующие планы ({withPlan})
                <span className="block text-blk-muted">
                  Иначе у этих студентов план не меняется. Подтверждённые чеки
                  остаются и засчитываются в новый график.
                </span>
              </span>
            </label>
          )}
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/5 px-3.5 py-2.5 text-sm text-[#ff8fae]"
            >
              {error}
            </p>
          )}
        </div>
        <ModalActions
          submitLabel={
            due !== null && due > 0
              ? `Применить · ${moneyText(due)}`
              : "Применить"
          }
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
