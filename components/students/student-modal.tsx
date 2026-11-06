"use client";

import { ChevronRight, Wallet } from "lucide-react";
import { useState, type FormEvent } from "react";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { ResendInvite } from "@/components/ui/invite-button";
import {
  COURSES,
  FUNDINGS,
  iinError,
  normalizeIin,
  STUDENT_STATUSES,
  type Funding,
  type StudentInput,
  type StudentStatus,
} from "@/lib/data";
import { useGroups } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Props = {
  title: string;
  submitLabel: string;
  initial?: StudentInput;
  takenEmails: string[];
  takenIins: string[];
  /** Редактирование: id записи — для «Отправить приглашение повторно» */
  editId?: string;
  /** Редактирование: карточка оплаты студента (план, чеки) */
  onOpenPayments?: () => void;
  onClose: () => void;
  onSubmit: (values: StudentInput) => Promise<void> | void;
};

type Errors = Partial<Record<"name" | "email" | "iin", string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function StudentModal({
  title,
  submitLabel,
  initial,
  takenEmails,
  takenIins,
  editId,
  onOpenPayments,
  onClose,
  onSubmit,
}: Props) {
  const groups = useGroups();
  const [values, setValues] = useState<StudentInput>(
    initial ?? {
      name: "",
      email: "",
      group: groups[0]?.id ?? "",
      course: groups[0]?.course ?? 1,
      status: "Активен",
      iin: null,
      funding: null,
    },
  );
  const [errors, setErrors] = useState<Errors>({});
  const [pending, submit] = usePendingSubmit();

  function update<K extends keyof StudentInput>(
    key: K,
    value: StudentInput[K],
  ) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (key in errors) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const name = values.name.trim().replace(/\s+/g, " ");
    const email = values.email.trim().toLowerCase();
    const iin = normalizeIin(values.iin ?? "");

    const next: Errors = {};
    if (name.split(" ").length < 2) next.name = tr("admin.student_modal.ukazhite_familiyu_i_imya");
    if (!EMAIL_RE.test(email)) next.email = tr("admin.student_modal.nekorrektnyy_email");
    else if (takenEmails.includes(email))
      next.email = tr("admin.student_modal.student_s_takim_email_uzhe");
    if (iin) {
      const err = iinError(iin);
      if (err) next.iin = err;
      else if (takenIins.includes(iin))
        next.iin = tr("admin.student_modal.student_s_takim_iin_uzhe");
    }

    setErrors(next);
    if (Object.keys(next).length > 0) return;

    void submit(() => onSubmit({ ...values, name, email, iin: iin || null }));
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <div className="col-span-2">
            <Field label={valueLabel("ФИО")} error={errors.name}>
              <input
                autoFocus
                value={values.name}
                onChange={(e) => update("name", e.target.value)}
                placeholder={tr("admin.student_modal.familiya_imya_otchestvo")}
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="col-span-2">
            <Field label="Email" error={errors.email}>
              <input
                type="email"
                value={values.email}
                onChange={(e) => update("email", e.target.value)}
                placeholder="student@blk.edu"
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="col-span-2">
            <Field label={tr("admin.student_modal.iin_neobyazatelno")} error={errors.iin}>
              <input
                inputMode="numeric"
                maxLength={12}
                value={values.iin ?? ""}
                onChange={(e) =>
                  update("iin", e.target.value.replace(/\D/g, "") || null)
                }
                placeholder={tr("admin.student_modal.12_cifr")}
                className={`${fieldClass} font-mono`}
              />
            </Field>
          </div>
          <Field label={valueLabel("Группа")}>
            <select
              value={values.group}
              onChange={(e) => {
                update("group", e.target.value);
                // Курс по умолчанию берём из группы — его можно поправить вручную
                const course = groups.find(
                  (g) => g.id === e.target.value,
                )?.course;
                if (course) update("course", course);
              }}
              className={fieldClass}
            >
              {groups.map((g) => (
                <option key={g.id}>{g.id}</option>
              ))}
            </select>
          </Field>
          <Field label={valueLabel("Курс")}>
            <select
              value={values.course}
              onChange={(e) => update("course", Number(e.target.value))}
              className={fieldClass}
            >
              {COURSES.map((c) => (
                <option key={c} value={c}>
                  {tr("admin.student_modal.kurs", { c })}
                </option>
              ))}
            </select>
          </Field>
          <Field label={valueLabel("Статус")}>
            <select
              value={values.status}
              onChange={(e) =>
                update("status", e.target.value as StudentStatus)
              }
              className={fieldClass}
            >
              {STUDENT_STATUSES.map((s) => (
                <option key={s}>{valueLabel(s)}</option>
              ))}
            </select>
          </Field>
          <Field label={valueLabel("Основа обучения")}>
            <select
              value={values.funding ?? ""}
              onChange={(e) =>
                update("funding", (e.target.value || null) as Funding | null)
              }
              className={fieldClass}
            >
              <option value="">{tr("admin.student_modal.ne_ukazana")}</option>
              {FUNDINGS.map((f) => (
                <option key={f}>{valueLabel(f)}</option>
              ))}
            </select>
          </Field>
        </div>

        {editId && onOpenPayments && (
          <button
            type="button"
            onClick={onOpenPayments}
            className="mx-6 mb-4 flex w-[calc(100%-3rem)] items-center gap-3 rounded-xl border border-blk-border bg-(--blk-surface) px-3.5 py-2.5 text-left text-sm transition-colors hover:border-blk-accent/40"
          >
            <Wallet className="size-4 shrink-0 text-blk-accent" />
            <span className="flex-1">
              {tr("admin.student_modal.oplata_obucheniya")}
              <span className="block text-xs text-blk-muted">
                {tr("admin.student_modal.plan_grafik_i_cheki_studenta")}
              </span>
            </span>
            <ChevronRight className="size-4 text-blk-muted" />
          </button>
        )}
        {editId ? (
          <ResendInvite kind="students" id={editId} email={values.email} />
        ) : (
          <p className="mx-6 mb-5 text-xs text-blk-muted">
            {tr("admin.student_modal.posle_sohraneniya_na_email_pridet")}
          </p>
        )}

        <ModalActions
          submitLabel={submitLabel}
          pending={pending}
          onCancel={onClose}
        />
      </form>
    </Modal>
  );
}
