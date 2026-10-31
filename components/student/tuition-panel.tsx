"use client";

import {
  CalendarClock,
  CircleAlert,
  Copy,
  Download,
  FileText,
  Landmark,
  LoaderCircle,
  ReceiptText,
  ShieldCheck,
  Upload,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  MoneyInput,
  PaymentProgress,
  PaymentStatusBadge,
  ScheduleStatusBadge,
  SummaryTiles,
} from "@/components/payments/ui";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
} from "@/components/ui/modal";
import {
  academicYear,
  academicYearLabel,
  almatyToday,
  currentPlan,
  dayText,
  dueInText,
  moneyInputText,
  moneyText,
  parseMoney,
  PAYMENT_PENDING_MAX,
  RECEIPT_MAX_MB,
  receiptInputErrors,
  tuitionSummary,
  type PaymentRecord,
  type TuitionPlan,
} from "@/lib/data";
import {
  isSchemaPending,
  openReceipt,
  paymentsApi,
} from "@/lib/data/payments-api";
import { useCurrentStudent } from "./data";

type State =
  | { kind: "loading" }
  | { kind: "message"; text: string }
  | { kind: "ready"; plans: TuitionPlan[]; payments: PaymentRecord[] };

const ACCEPT = "application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png";

/** Загрузить чек: сумма, дата оплаты, файл (PDF / JPEG / PNG до 5 МБ). */
function ReceiptModal({
  plan,
  suggested,
  onClose,
  onSent,
}: {
  plan: TuitionPlan;
  suggested: number | null;
  onClose: () => void;
  onSent: (p: PaymentRecord) => void;
}) {
  const today = almatyToday();
  const fileRef = useRef<HTMLInputElement>(null);
  const [amount, setAmount] = useState(
    suggested ? moneyInputText(suggested) : "",
  );
  const [paidOn, setPaidOn] = useState(today);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<
    Partial<Record<"amount" | "paidOn" | "file", string>>
  >({});
  const [progress, setProgress] = useState<number | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const value = parseMoney(amount);
    const next: typeof errors = receiptInputErrors(
      { amount: Number.isNaN(value) ? null : value, paidOn },
      today,
    );
    if (Number.isNaN(value)) next.amount = "Сумма — число, например 150 000";
    if (!file) next.file = "Выберите файл чека";
    else if (file.size > RECEIPT_MAX_MB * 1024 * 1024)
      next.file = `Файл — не больше ${RECEIPT_MAX_MB} МБ`;
    setErrors(next);
    if (Object.keys(next).length || !file || value === null) return;
    setProgress(0);
    try {
      const payment = await paymentsApi.submitReceipt(
        { planId: plan.id, amount: value, paidOn, file },
        setProgress,
      );
      toast.success("Чек отправлен на проверку", {
        description: `${moneyText(value)} · учебная часть проверит и подтвердит оплату`,
      });
      onSent(payment);
    } catch (err) {
      toastDataError(err, "Чек не загружен");
      setProgress(null);
    }
  }

  const pending = progress !== null;
  return (
    <Modal
      title="Загрузить чек"
      onClose={pending ? () => {} : onClose}
      closeOnBackdrop={!pending}
    >
      <form onSubmit={submit} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Сумма по чеку" error={errors.amount}>
              <MoneyInput
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setErrors((x) => ({ ...x, amount: undefined }));
                }}
                placeholder="150 000"
              />
            </Field>
            <Field label="Дата оплаты" error={errors.paidOn}>
              <input
                type="date"
                value={paidOn}
                max={today}
                onChange={(e) => {
                  setPaidOn(e.target.value);
                  setErrors((x) => ({ ...x, paidOn: undefined }));
                }}
                className={fieldClass}
              />
            </Field>
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">
              Файл чека
            </span>
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`flex items-center gap-3 rounded-xl border border-dashed px-4 py-4 text-left transition-colors ${
                errors.file
                  ? "border-[#ff5c8a]/60"
                  : "border-blk-border hover:border-blk-accent/50"
              } bg-[#17171b]`}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
                {file ? (
                  <FileText className="size-5" />
                ) : (
                  <Upload className="size-5" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">
                  {file ? file.name : "Выбрать файл или сфотографировать"}
                </span>
                <span className="block text-sm text-blk-muted">
                  PDF, JPEG или PNG до {RECEIPT_MAX_MB} МБ
                </span>
              </span>
            </button>
            {errors.file && (
              <span className="text-xs text-[#ff5c8a]">{errors.file}</span>
            )}
          </div>
          {pending && (
            <div className="flex items-center gap-3 text-sm text-blk-muted">
              <PaymentProgress
                value={(progress ?? 0) / 100}
                className="flex-1"
              />
              <span className="tabular-nums">{Math.round(progress ?? 0)}%</span>
            </div>
          )}
          <p className="flex items-start gap-2 text-sm text-blk-muted">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-blk-accent" />
            Чек видите только вы и учебная часть. Номера карт и счетов не нужны
            — только сумма, дата и сам чек.
          </p>
        </div>
        <ModalActions
          submitLabel="Отправить на проверку"
          onCancel={onClose}
          pending={pending}
        />
      </form>
      <input
        ref={fileRef}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          e.target.value = "";
          setFile(f);
          setErrors((x) => ({ ...x, file: undefined }));
        }}
      />
    </Modal>
  );
}

/** «Как оплатить»: реквизиты учреждения и «Скопировать». */
function HowToPay({ text, compact }: { text: string; compact: boolean }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Реквизиты скопированы");
    } catch {
      toast.error("Не удалось скопировать — выделите текст вручную");
    }
  }
  return (
    <section
      aria-label="Как оплатить"
      className={`rounded-2xl border border-blk-border bg-blk-card ${compact ? "px-4 py-4" : "px-6 py-5"}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 font-medium">
          <Landmark className="size-5 text-blk-accent" />
          Как оплатить
        </h3>
        <button
          type="button"
          onClick={() => void copy()}
          className={`${secondaryButtonClass} ${compact ? "w-full justify-center" : ""}`}
        >
          <Copy className="size-4 text-blk-accent" />
          Скопировать
        </button>
      </div>
      <p className="mt-3 rounded-xl border border-blk-border bg-[#17171b] px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-[#e4e4e9]">
        {text}
      </p>
      <p className="mt-2 text-sm text-blk-muted">
        После оплаты загрузите чек — учебная часть подтвердит платёж.
      </p>
    </section>
  );
}

/**
 * «Оплата» студента на платной основе: всего / оплачено / остаток,
 * прогресс, следующий платёж, график со статусами, «Загрузить чек»,
 * история чеков (статус, причина отклонения, скачать свой чек). Веб —
 * вкладка «Оплата», мобилка — экран из «Профиля». Данные — отдельными
 * запросами (paymentsApi.myTuition), не из снимка кабинета.
 */
export function TuitionPanel({ compact = false }: { compact?: boolean }) {
  const { student } = useCurrentStudent();
  const paid = student.funding === "Платное";
  const [state, setState] = useState<State>({ kind: "loading" });
  const [year, setYear] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  // Реквизиты учреждения; ошибка (колонки ещё нет) — прежняя надпись
  const [details, setDetails] = useState("");

  useEffect(() => {
    if (!paid) return;
    let alive = true;
    paymentsApi
      .paymentDetails()
      .then((v) => alive && setDetails(v))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [paid]);

  useEffect(() => {
    if (!paid) return;
    let alive = true;
    paymentsApi
      .myTuition()
      .then((r) => alive && setState({ kind: "ready", ...r }))
      .catch((e) => {
        if (!alive) return;
        setState({
          kind: "message",
          text: isSchemaPending(e)
            ? (e as Error).message
            : "Не удалось загрузить оплату — попробуйте обновить страницу",
        });
      });
    return () => {
      alive = false;
    };
  }, [paid]);

  const pad = compact ? "px-4 py-4" : "px-6 py-5";
  const card = `rounded-2xl border border-blk-border bg-blk-card ${pad}`;

  if (!paid)
    return (
      <section className={`${card} flex items-start gap-3`}>
        <Wallet className="mt-0.5 size-5 shrink-0 text-blk-accent" />
        <div>
          <h2 className="font-medium">
            {student.funding === "Грант"
              ? "Обучение по гранту — оплата не требуется"
              : "Оплата не требуется"}
          </h2>
          <p className="mt-1 text-sm text-blk-muted">
            Если основа обучения указана неверно, обратитесь в учебную часть.
          </p>
        </div>
      </section>
    );

  if (state.kind !== "ready")
    return (
      <p className={`${card} flex items-center gap-2 text-sm text-blk-muted`}>
        {state.kind === "loading" ? (
          <>
            <LoaderCircle className="size-4 animate-spin" />
            Загружаем оплату…
          </>
        ) : (
          state.text
        )}
      </p>
    );

  const plan =
    (year !== null && state.plans.find((p) => p.academicYear === year)) ||
    currentPlan(state.plans, academicYear());
  if (!plan)
    return (
      <section className={`${card} flex items-start gap-3`}>
        <CalendarClock className="mt-0.5 size-5 shrink-0 text-blk-accent" />
        <div>
          <h2 className="font-medium">План оплаты ещё не задан</h2>
          <p className="mt-1 text-sm text-blk-muted">
            Учебная часть добавит сумму и график платежей — здесь появятся
            остаток и даты.
          </p>
        </div>
      </section>
    );

  const today = almatyToday();
  const payments = state.payments.filter((p) => p.planId === plan.id);
  const summary = tuitionSummary(plan, payments, today);
  const pendingCount = payments.filter((p) => p.status === "pending").length;
  const canUpload = pendingCount < PAYMENT_PENDING_MAX;
  const next = summary.next;

  async function download(p: PaymentRecord) {
    setDownloading(p.id);
    try {
      await openReceipt(p, true);
    } catch (e) {
      toastDataError(e);
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {summary.overdue.length > 0 ? (
        <p
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/[0.06] px-4 py-3 text-sm text-[#ff8fae]"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            Просрочен платёж {moneyText(summary.overdueAmount)} — срок был{" "}
            {dayText(summary.overdue[0].dueDate)}. Оплатите и загрузите чек.
          </span>
        </p>
      ) : (
        summary.dueSoon &&
        next && (
          <p
            role="status"
            className="flex items-start gap-2.5 rounded-2xl border border-amber-300/25 bg-amber-300/5 px-4 py-3 text-sm text-amber-300"
          >
            <CalendarClock className="mt-0.5 size-4 shrink-0" />
            <span>
              Скоро платёж {moneyText(next.left)} — до {dayText(next.dueDate)} (
              {dueInText(next.dueDate, today)}).
            </span>
          </p>
        )
      )}

      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-lg font-medium">
              <Wallet className="size-5 text-blk-accent" />
              Оплата обучения
            </h2>
            <p className="mt-0.5 text-sm text-blk-muted">
              Учебный год {academicYearLabel(plan.academicYear)}
              {plan.comment && ` · ${plan.comment}`}
            </p>
          </div>
          {state.plans.length > 1 && (
            <select
              value={plan.academicYear}
              onChange={(e) => setYear(Number(e.target.value))}
              aria-label="Учебный год"
              className={selectClass}
            >
              {state.plans.map((p) => (
                <option key={p.id} value={p.academicYear}>
                  {academicYearLabel(p.academicYear)}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="mt-4">
          <SummaryTiles summary={summary} compact={compact} />
        </div>
        <div className="mt-4 flex items-center gap-3">
          <PaymentProgress value={summary.progress} className="flex-1" />
          <span className="text-sm text-blk-muted tabular-nums">
            {Math.round(summary.progress * 100)}%
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blk-border bg-[#17171b] px-4 py-3.5">
          <div className="min-w-0">
            <div className="text-sm text-blk-muted">Следующий платёж</div>
            {next ? (
              <div className="mt-0.5">
                <span
                  className={`text-lg font-semibold tabular-nums ${next.status === "overdue" ? "text-[#ff8fae]" : ""}`}
                >
                  {moneyText(next.left)}
                </span>
                <span className="text-sm text-blk-muted">
                  {" "}
                  до {dayText(next.dueDate)} · {dueInText(next.dueDate, today)}
                </span>
              </div>
            ) : (
              <div className="mt-0.5 text-emerald-300">
                {summary.remaining
                  ? "Без графика — остаток в любое время"
                  : "Всё оплачено"}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => setUploading(true)}
            disabled={!canUpload}
            className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 ${compact ? "w-full justify-center" : ""}`}
          >
            <Upload className="size-4" />
            Загрузить чек
          </button>
          {!canUpload && (
            <p className="w-full text-sm text-amber-300">
              На проверке {PAYMENT_PENDING_MAX} чеков — дождитесь решения
              учебной части.
            </p>
          )}
        </div>
      </section>

      {details && <HowToPay text={details} compact={compact} />}

      {plan.schedule.length > 0 && (
        <section
          aria-label="График платежей"
          className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card"
        >
          <h3
            className={`border-b border-blk-border font-medium ${compact ? "px-4 py-3" : "px-6 py-4"}`}
          >
            График платежей
          </h3>
          <ol>
            {summary.lines.map((l, i) => (
              <li
                key={l.id ?? l.dueDate}
                className={`flex items-center gap-3 border-b border-blk-border/70 last:border-0 ${compact ? "px-4 py-3" : "px-6 py-3.5"}`}
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[#1f1f24] text-sm text-blk-muted tabular-nums">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="font-medium tabular-nums">
                    {moneyText(l.amount)}
                  </div>
                  <div className="text-sm text-blk-muted tabular-nums">
                    до {dayText(l.dueDate)}
                    {l.status !== "paid" &&
                      l.covered > 0 &&
                      ` · внесено ${moneyText(l.covered)}`}
                  </div>
                </div>
                <ScheduleStatusBadge status={l.status} />
              </li>
            ))}
          </ol>
        </section>
      )}

      <section
        aria-label="Мои чеки"
        className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card"
      >
        <h3
          className={`border-b border-blk-border font-medium ${compact ? "px-4 py-3" : "px-6 py-4"}`}
        >
          Мои чеки
        </h3>
        {payments.length === 0 ? (
          <p className={`${pad} text-sm text-blk-muted`}>
            Чеков пока нет. После оплаты загрузите чек — учебная часть его
            проверит.
          </p>
        ) : (
          <ul>
            {payments.map((p) => (
              <li
                key={p.id}
                className={`flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-blk-border/70 last:border-0 ${compact ? "px-4 py-3" : "px-6 py-3.5"}`}
              >
                <ReceiptText className="size-5 shrink-0 text-blk-muted" />
                <div className="min-w-0 flex-1 basis-0">
                  <div className="font-medium tabular-nums">
                    {moneyText(p.amount)}
                    {p.status === "confirmed" &&
                      p.confirmedAmount !== null &&
                      p.confirmedAmount !== p.amount && (
                        <span className="text-sm font-normal text-emerald-300">
                          {" "}
                          · засчитано {moneyText(p.confirmedAmount)}
                        </span>
                      )}
                  </div>
                </div>
                <PaymentStatusBadge status={p.status} />
                <button
                  type="button"
                  onClick={() => void download(p)}
                  disabled={downloading === p.id}
                  aria-label={`Скачать чек от ${dayText(p.paidOn)}`}
                  className={`${secondaryButtonClass} px-3 disabled:opacity-50`}
                >
                  {downloading === p.id ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                </button>
                {/* Дата — своей строкой: сумма, статус и кнопка её не выдавливают */}
                <div className="-mt-2 flex w-full min-w-0 gap-1 pl-8 text-sm text-blk-muted">
                  <span className="shrink-0 tabular-nums">
                    оплачен {dayText(p.paidOn)}
                  </span>
                  {!compact && (
                    <span className="min-w-0 truncate">· {p.fileName}</span>
                  )}
                </div>
                {(p.status === "rejected" || p.status === "annulled") && (
                  <p className="w-full rounded-xl bg-[#ff5c8a]/[0.06] px-3 py-2 text-sm text-[#ff8fae]">
                    {p.status === "rejected" ? "Отклонён" : "Аннулирован"}:{" "}
                    {p.rejectReason ?? p.annulReason}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="flex items-start gap-2 px-1 text-sm text-blk-muted">
        <ShieldCheck className="mt-0.5 size-4 shrink-0" />
        {details
          ? "Здесь только учёт: в оплату идут чеки, которые подтвердила учебная часть."
          : "Оплата — по реквизитам учебной части. Здесь только учёт: в оплату идут чеки, которые подтвердила учебная часть."}
      </p>

      {uploading && (
        <ReceiptModal
          plan={plan}
          suggested={next?.left ?? (summary.remaining || null)}
          onClose={() => setUploading(false)}
          onSent={(p) => {
            setUploading(false);
            setState((s) =>
              s.kind === "ready" ? { ...s, payments: [p, ...s.payments] } : s,
            );
          }}
        />
      )}
    </div>
  );
}
