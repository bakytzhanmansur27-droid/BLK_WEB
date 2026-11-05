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
  moneyInputText,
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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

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
  if (t === null) return { input: null, error: tr("admin.plan_modal.ukazhite_summu_k_oplate"), due };
  if (Number.isNaN(t))
    return { input: null, error: tr("admin.plan_modal.summa_chislo_naprimer_600_000"), due };
  if (Number.isNaN(d)) return { input: null, error: tr("admin.plan_modal.skidka_chislo"), due };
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
  const [total, setTotal] = useState(plan ? moneyInputText(plan.total) : "");
  const [discount, setDiscount] = useState(
    plan?.discount ? moneyInputText(plan.discount) : "",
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
        toast.success(tr("admin.plan_modal.plan_oplaty_sohranen", { name: student.name }), {
          description: tr("admin.plan_modal.platezhey", { moneyText: moneyText(input.total - input.discount), count: input.schedule.length }),
        });
        onSaved();
      } catch (err) {
        toastDataError(err, tr("admin.plan_modal.plan_ne_sohranen"));
      }
    });
  }

  async function remove() {
    if (!plan) return;
    setDeleting(true);
    try {
      await paymentsApi.deletePlan(plan.id);
      toast.success(tr("admin.plan_modal.plan_oplaty_udalen", { name: student.name }));
      onSaved();
    } catch (err) {
      toastDataError(err, tr("admin.plan_modal.plan_ne_udalen"));
      setDeleting(false);
    }
  }

  return (
    <Modal
      title={`${valueLabel(plan ? tr("admin.plan_modal.plan_oplaty") : tr("admin.plan_modal.zadat_plan_oplaty"))} · ${academicYearLabel(year)}`}
      size="lg"
      closeOnBackdrop={false}
      onClose={onClose}
    >
      <form onSubmit={onSubmit} noValidate>
        <div className="flex max-h-[70vh] flex-col gap-4 overflow-y-auto px-6 py-5">
          <p className="text-sm text-[#d4d4da]">
            <b className="text-blk-text">{student.name}</b>
            <span data-selectable className="text-blk-muted">
              {" "}
              · {student.id} · {student.group}
            </span>
            {student.funding !== "Платное" && (
              <span className="mt-2 block rounded-xl border border-amber-300/25 bg-amber-300/5 px-3 py-2 text-amber-300">
                {tr("admin.plan_modal.osnova_obucheniya")}{" "}{valueLabel(student.funding ?? tr("admin.analytics_view.ne_ukazana"))}{tr("admin.plan_modal.student_razdel_oplata_ne_vidit")}
              </span>
            )}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tr("admin.plan_modal.vsego_k_oplate_za_god")}>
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
            <Field label={tr("admin.plan_modal.skidka_neobyazatelno")}>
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
          <Field label={tr("admin.plan_modal.kommentariy_vidit_student")}>
            <input
              value={comment}
              maxLength={PLAN_COMMENT_MAX}
              onChange={(e) => setComment(e.target.value)}
              placeholder={tr("admin.plan_modal.naprimer_skidka_10_pobeditel_olimpiady")}
              className={fieldClass}
            />
          </Field>
          <div>
            <h3 className="mb-2 text-sm font-medium">{tr("admin.plan_modal.grafik_platezhey")}</h3>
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
              {tr("admin.plan_modal.udalit_plan")}
            </button>
          </div>
        )}
        <ModalActions
          submitLabel={tr("common.avatar_cropper.sohranit")}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
