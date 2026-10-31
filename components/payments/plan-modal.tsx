"use client";

import { Trash2 } from "lucide-react";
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
  moneyText,
  parseMoney,
  PLAN_COMMENT_MAX,
  tuitionPlanErrors,
  type Student,
  type TuitionPlan,
  type TuitionPlanInput,
} from "@/lib/data";
import { paymentsApi } from "@/lib/data/payments-api";
import {
  fromDraft,
  ScheduleEditor,
  toDraft,
  type DraftItem,
} from "./schedule-editor";
import { MoneyInput } from "./ui";

/** Сумма, скидка, комментарий и график из полей формы; ошибка — текстом. */
export function planInput(
  total: string,
  discount: string,
  comment: string,
  items: DraftItem[],
): {
  input: TuitionPlanInput | null;
  error: string | null;
  due: number | null;
} {
  const t = parseMoney(total);
  const d = parseMoney(discount) ?? 0;
  const due =
    t !== null && !Number.isNaN(t) && !Number.isNaN(d)
      ? Math.round((t - d) * 100) / 100
      : null;
  if (t === null) return { input: null, error: "Укажите сумму к оплате", due };
  if (Number.isNaN(t))
    return { input: null, error: "Сумма — число, например 600 000", due };
  if (Number.isNaN(d)) return { input: null, error: "Скидка — число", due };
  const input = { total: t, discount: d, comment, schedule: fromDraft(items) };
  return { input, error: tuitionPlanErrors(input), due };
}

/** Первая дата графика по умолчанию — 10 сентября учебного года. */
export const firstDueDate = (year: number) => `${year}-09-10`;

/**
 * План оплаты студента на учебный год: сумма, скидка, комментарий, график.
 * Новый или правка (сохраняется целиком — save_tuition_plan).
 */
export function PlanModal({
  student,
  year,
  plan,
  onClose,
  onSaved,
}: {
  student: Pick<Student, "id" | "name" | "group" | "funding">;
  year: number;
  plan: TuitionPlan | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [total, setTotal] = useState(
    plan ? String(plan.total).replace(".", ",") : "",
  );
  const [discount, setDiscount] = useState(
    plan?.discount ? String(plan.discount).replace(".", ",") : "",
  );
  const [comment, setComment] = useState(plan?.comment ?? "");
  const [items, setItems] = useState<DraftItem[]>(() =>
    toDraft(plan?.schedule ?? []),
  );
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pending, submit] = usePendingSubmit();
  const { due } = planInput(total, discount, comment, items);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const { input, error: invalid } = planInput(
      total,
      discount,
      comment,
      items,
    );
    if (!input || invalid) {
      setError(invalid);
      return;
    }
    void submit(async () => {
      try {
        await paymentsApi.savePlan(student.id, year, input);
        toast.success(`План оплаты сохранён: ${student.name}`, {
          description: `${moneyText(input.total - input.discount)} · платежей: ${input.schedule.length}`,
        });
        onSaved();
      } catch (err) {
        toastDataError(err, "План не сохранён");
      }
    });
  }

  async function remove() {
    if (!plan) return;
    setDeleting(true);
    try {
      await paymentsApi.deletePlan(plan.id);
      toast.success(`План оплаты удалён: ${student.name}`);
      onSaved();
    } catch (err) {
      toastDataError(err, "План не удалён");
      setDeleting(false);
    }
  }

  return (
    <Modal
      title={`${plan ? "План оплаты" : "Задать план оплаты"} · ${academicYearLabel(year)}`}
      size="lg"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} noValidate>
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto px-6 py-5">
          <p className="text-sm text-[#d4d4da]">
            <b className="text-blk-text">{student.name}</b>
            <span className="text-blk-muted">
              {" "}
              · {student.id} · {student.group}
            </span>
            {student.funding !== "Платное" && (
              <span className="mt-2 block rounded-xl border border-amber-300/25 bg-amber-300/5 px-3 py-2 text-amber-300">
                Основа обучения — {student.funding ?? "не указана"}: студент
                раздел «Оплата» не видит, пока основа не «Платное».
              </span>
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Всего к оплате за год">
              <MoneyInput
                autoFocus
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
          <Field label="Комментарий (видит студент)">
            <input
              value={comment}
              maxLength={PLAN_COMMENT_MAX}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Например, скидка 10% — победитель олимпиады"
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
          {error && (
            <p
              role="alert"
              className="rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/5 px-3.5 py-2.5 text-sm text-[#ff8fae]"
            >
              {error}
            </p>
          )}
        </div>
        {plan && (
          <div className="flex justify-start border-t border-blk-border px-6 pt-3">
            <button
              type="button"
              onClick={() => void remove()}
              disabled={deleting}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae] disabled:opacity-50"
            >
              <Trash2 className="size-4" />
              Удалить план
            </button>
          </div>
        )}
        <ModalActions
          submitLabel="Сохранить"
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
