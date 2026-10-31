"use client";

import {
  Ban,
  CircleCheck,
  ExternalLink,
  FileText,
  LoaderCircle,
  X,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  dayText,
  moneyInputText,
  moneyText,
  parseMoney,
  REASON_MAX,
  reasonError,
  type PaymentRecord,
} from "@/lib/data";
import { openReceipt, paymentsApi } from "@/lib/data/payments-api";
import { fileSizeText, MoneyInput } from "./ui";

const dangerButtonClass =
  "flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-[#1a1014] transition-colors hover:bg-[#ff8fae] disabled:cursor-not-allowed disabled:opacity-60";

/**
 * Файл чека: картинка — сразу в окне (временная ссылка на 60 с), PDF —
 * «Открыть» в новой вкладке. Ссылка запрашивается при показе.
 */
export function ReceiptPreview({ payment }: { payment: PaymentRecord }) {
  const image = payment.mimeType !== "application/pdf";
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!image) return;
    let alive = true;
    paymentsApi
      .receiptUrl(payment)
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [image, payment]);

  return (
    <div className="self-start overflow-hidden rounded-xl border border-blk-border bg-[#17171b]">
      {image && !failed && (
        <div className="flex max-h-[42vh] min-h-32 items-center justify-center overflow-auto bg-[#0f0f12]">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element -- временная ссылка Storage, не статика
            <img
              src={url}
              alt={`Чек ${payment.fileName}`}
              onError={() => setFailed(true)}
              className="max-h-[42vh] w-auto object-contain"
            />
          ) : (
            <LoaderCircle className="size-5 animate-spin text-blk-muted" />
          )}
        </div>
      )}
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <FileText className="size-4 shrink-0 text-blk-accent" />
        <span className="min-w-0 flex-1 truncate text-sm">
          {payment.fileName}
          <span className="text-blk-muted">
            {" "}
            · {fileSizeText(payment.sizeBytes)}
          </span>
        </span>
        <button
          type="button"
          onClick={() =>
            void openReceipt(payment).catch((e) => toastDataError(e))
          }
          className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm text-blk-accent transition-colors hover:bg-blk-accent/10"
        >
          <ExternalLink className="size-4" />
          Открыть
        </button>
      </div>
    </div>
  );
}

function PaymentFacts({
  payment,
  studentName,
}: {
  payment: PaymentRecord;
  studentName: string;
}) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
      <dt className="text-blk-muted">Студент</dt>
      <dd className="text-right">{studentName}</dd>
      <dt className="text-blk-muted">Сумма по чеку</dt>
      <dd className="text-right tabular-nums">{moneyText(payment.amount)}</dd>
      <dt className="text-blk-muted">Дата оплаты</dt>
      <dd className="text-right tabular-nums">{dayText(payment.paidOn)}</dd>
    </dl>
  );
}

/** Подтвердить: сумму можно исправить (заявленная тоже хранится). */
export function ConfirmModal({
  payment,
  studentName,
  onClose,
  onDone,
}: {
  payment: PaymentRecord;
  studentName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(moneyInputText(payment.amount));
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const value = parseMoney(amount);
  const corrected =
    value !== null && !Number.isNaN(value) && value !== payment.amount;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (value === null || Number.isNaN(value) || value <= 0) {
      setError("Сумма — больше 0, например 150 000");
      return;
    }
    setPending(true);
    try {
      await paymentsApi.confirm(payment.id, value);
      toast.success(`Оплата подтверждена: ${moneyText(value)}`, {
        description: studentName,
      });
      onDone();
    } catch (err) {
      toastDataError(err, "Чек не подтверждён");
      setPending(false);
    }
  }

  return (
    <Modal title="Подтвердить оплату" size="lg" onClose={onClose}>
      <form onSubmit={submit} noValidate>
        <div className="grid gap-5 px-6 py-5 md:grid-cols-[1fr_280px]">
          <ReceiptPreview payment={payment} />
          <div className="flex flex-col gap-4">
            <PaymentFacts payment={payment} studentName={studentName} />
            <Field label="Засчитать в оплату" error={error}>
              <MoneyInput
                autoFocus
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setError(undefined);
                }}
              />
            </Field>
            {corrected && (
              <p className="text-sm text-amber-300">
                Сумма исправлена — в истории останутся обе: заявленная{" "}
                {moneyText(payment.amount)} и подтверждённая.
              </p>
            )}
            <p className="text-sm text-blk-muted">
              Подтверждённый платёж нельзя изменить — только аннулировать с
              причиной.
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={pending}
            className={`${primaryButtonClass} disabled:cursor-wait disabled:opacity-80`}
          >
            {pending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <CircleCheck className="size-4" />
            )}
            Подтвердить
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Отклонить чек или аннулировать подтверждённый — причина обязательна. */
export function ReasonModal({
  kind,
  payment,
  studentName,
  onClose,
  onDone,
}: {
  kind: "reject" | "annul";
  payment: PaymentRecord;
  studentName: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const reject = kind === "reject";

  async function submit(e: FormEvent) {
    e.preventDefault();
    const invalid = reasonError(
      reason,
      reject ? "отклонения" : "аннулирования",
    );
    if (invalid) {
      setError(invalid);
      return;
    }
    setPending(true);
    try {
      if (reject) await paymentsApi.reject(payment.id, reason);
      else await paymentsApi.annul(payment.id, reason);
      toast.success(reject ? "Чек отклонён" : "Платёж аннулирован", {
        description: `${studentName} · ${moneyText(payment.amount)} — студент увидит причину`,
      });
      onDone();
    } catch (err) {
      toastDataError(err, reject ? "Чек не отклонён" : "Платёж не аннулирован");
      setPending(false);
    }
  }

  return (
    <Modal
      title={reject ? "Отклонить чек" : "Аннулировать платёж"}
      size={reject ? "lg" : "md"}
      onClose={onClose}
    >
      <form onSubmit={submit} noValidate>
        <div
          className={`grid gap-5 px-6 py-5 ${reject ? "md:grid-cols-[1fr_280px]" : ""}`}
        >
          {reject && <ReceiptPreview payment={payment} />}
          <div className="flex flex-col gap-4">
            <PaymentFacts payment={payment} studentName={studentName} />
            {!reject && (
              <p className="text-sm text-[#d4d4da]">
                Засчитанные{" "}
                {moneyText(payment.confirmedAmount ?? payment.amount)}{" "}
                перестанут учитываться в оплате. Отменить аннулирование нельзя —
                студент загрузит чек заново.
              </p>
            )}
            <Field label="Причина (увидит студент)" error={error}>
              <textarea
                autoFocus
                value={reason}
                rows={3}
                maxLength={REASON_MAX}
                onChange={(e) => {
                  setReason(e.target.value);
                  setError(undefined);
                }}
                placeholder={
                  reject
                    ? "Например, на чеке не видна сумма — загрузите чек целиком"
                    : "Например, чек оказался чужим"
                }
                className={`${fieldClass} resize-y`}
              />
            </Field>
          </div>
        </div>
        <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className={secondaryButtonClass}
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={pending}
            className={dangerButtonClass}
          >
            {pending ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : reject ? (
              <X className="size-4" />
            ) : (
              <Ban className="size-4" />
            )}
            {reject ? "Отклонить" : "Аннулировать"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Какое окно проверки открыто. */
export type ReviewAction =
  | { kind: "confirm"; payment: PaymentRecord }
  | { kind: "reject"; payment: PaymentRecord }
  | { kind: "annul"; payment: PaymentRecord };

export function ReviewDialogs({
  action,
  studentName,
  onClose,
  onDone,
}: {
  action: ReviewAction | null;
  studentName: (studentId: string) => string;
  onClose: () => void;
  onDone: () => void;
}) {
  if (!action) return null;
  const name = studentName(action.payment.studentId);
  return action.kind === "confirm" ? (
    <ConfirmModal
      payment={action.payment}
      studentName={name}
      onClose={onClose}
      onDone={onDone}
    />
  ) : (
    <ReasonModal
      kind={action.kind}
      payment={action.payment}
      studentName={name}
      onClose={onClose}
      onDone={onDone}
    />
  );
}
