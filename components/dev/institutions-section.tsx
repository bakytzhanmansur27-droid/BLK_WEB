"use client";

import {
  Building2,
  Check,
  Copy,
  KeyRound,
  Pencil,
  Plus,
  ShieldOff,
  UserPlus,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  primaryButtonClass,
  secondaryButtonClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import { useNow } from "@/components/ui/use-now";
import { almatyDate, parseIsoDate } from "@/lib/data/calendar";
import { formatSize, STORAGE_QUOTA_DEFAULT_MB } from "@/lib/data/files";
import { devApi } from "@/lib/dev/client";
import {
  INSTITUTION_STATUS_LABEL,
  type DevCreatedAdmin,
  type DevInstitution,
  type DevInstitutionInput,
  type InstitutionStatus,
} from "@/lib/dev/types";
import {
  Badge,
  DevCard,
  Empty,
  formatInt,
  QueryState,
  ReloadButton,
  useDevQuery,
  type Tone,
} from "./ui";

/** Договор истекает в ближайшие N дней — жёлтый. */
const CONTRACT_WARN_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const STATUS_TONE: Record<InstitutionStatus, Tone> = {
  active: "good",
  suspended: "bad",
};

function formatDate(iso: string) {
  return parseIsoDate(iso).toLocaleDateString("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Хранилище занято на ≥ 80 % — жёлтый, квота исчерпана — красный. */
function storageTone(used: number, quotaMb: number): Tone {
  const share = used / (quotaMb * 1024 * 1024);
  if (share >= 1) return "bad";
  if (share >= 0.8) return "warn";
  return "default";
}

/** Срок договора: прошёл — красный, скоро — жёлтый. */
function contractTone(until: string | null, now: Date | null): Tone {
  if (!until || !now) return "muted";
  const today = parseIsoDate(almatyDate(now.toISOString()));
  const days = Math.round(
    (parseIsoDate(until).getTime() - today.getTime()) / DAY_MS,
  );
  if (days < 0) return "bad";
  if (days <= CONTRACT_WARN_DAYS) return "warn";
  return "default";
}

/**
 * Сброс 2FA пользователя, потерявшего телефон: по email, с подтверждением.
 * Ответ — только сколько факторов удалено (без ФИО и роли).
 */
function MfaResetCard() {
  const [email, setEmail] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending || !email.trim()) return;
    if (!confirming) return setConfirming(true);
    setPending(true);
    try {
      const { removed } = await devApi.resetMfa(email.trim());
      toast.success(
        removed ? "2FA сброшена" : "У этого аккаунта 2FA не была подключена",
        {
          description: removed
            ? "Сессии пользователя завершены — при входе он настроит 2FA заново"
            : undefined,
        },
      );
      setEmail("");
    } catch (err) {
      toast.error("2FA не сброшена", { description: (err as Error).message });
    } finally {
      setPending(false);
      setConfirming(false);
    }
  }

  return (
    <DevCard title="Сброс 2FA" icon={ShieldOff}>
      <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
        <input
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setConfirming(false);
          }}
          placeholder="Email пользователя, потерявшего телефон"
          aria-label="Email пользователя"
          className={fieldClass}
        />
        <button
          type="submit"
          disabled={pending || !email.trim()}
          className={`${confirming ? primaryButtonClass : secondaryButtonClass} shrink-0 justify-center disabled:opacity-50`}
        >
          <ShieldOff className="size-4" />
          {confirming ? "Точно сбросить?" : "Сбросить 2FA"}
        </button>
      </form>
      <p className="mt-2 text-sm text-blk-muted">
        Удаляет приложение-аутентификатор аккаунта и завершает его сессии.
        Проверьте личность пользователя до сброса. 2FA разработчика — только
        через Supabase.
      </p>
    </DevCard>
  );
}

/**
 * «Учреждения»: список (название, город, контакт, договор, статус, только
 * количества людей), добавить / изменить, «Создать админа» с временным
 * паролем. Приостановленное учреждение — вход его пользователей закрыт.
 */
export function InstitutionsSection() {
  const { data, error, loading, reload } = useDevQuery(devApi.institutions);
  const [editing, setEditing] = useState<DevInstitution | "new" | null>(null);
  const [adminFor, setAdminFor] = useState<DevInstitution | null>(null);
  const now = useNow();

  if (!data)
    return <QueryState loading={loading} error={error} onRetry={reload} />;

  return (
    <>
      <DevCard
        title={`Учреждения · ${data.length}`}
        icon={Building2}
        action={
          <div className="flex items-center gap-1">
            <ReloadButton onClick={() => void reload()} loading={loading} />
            <button
              type="button"
              onClick={() => setEditing("new")}
              className={`${primaryButtonClass} px-3 py-1.5`}
            >
              <Plus className="size-4" />
              Добавить
            </button>
          </div>
        }
      >
        {data.length === 0 ? (
          <Empty>Учреждений пока нет</Empty>
        ) : (
          <ul className="flex flex-col gap-3">
            {data.map((i) => (
              <li
                key={i.id}
                className="rounded-xl border border-blk-border bg-[#17171b] p-4"
              >
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium break-words">{i.name}</p>
                    <p className="mt-0.5 text-sm text-blk-muted">
                      {[i.city, i.contact].filter(Boolean).join(" · ") ||
                        "Город и контакт не указаны"}
                    </p>
                  </div>
                  <Badge tone={STATUS_TONE[i.status]}>
                    {INSTITUTION_STATUS_LABEL[i.status]}
                  </Badge>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone={contractTone(i.contract_until, now)}>
                    {i.contract_until
                      ? `Договор до ${formatDate(i.contract_until)}`
                      : "Договор без срока"}
                  </Badge>
                  <Badge tone={storageTone(i.storage_used, i.storage_quota_mb)}>
                    Хранилище {formatSize(i.storage_used)} из{" "}
                    {formatInt(i.storage_quota_mb)} МБ
                  </Badge>
                  <span className="text-blk-muted tabular-nums">
                    Студентов {formatInt(i.students)} · преподавателей{" "}
                    {formatInt(i.teachers)} · админов {formatInt(i.admins)}
                  </span>
                </div>

                <div className="mt-3 flex flex-wrap gap-2 border-t border-blk-border pt-3">
                  <button
                    type="button"
                    onClick={() => setEditing(i)}
                    className={`${secondaryButtonClass} px-3 py-1.5`}
                  >
                    <Pencil className="size-4" />
                    Изменить
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminFor(i)}
                    className={`${secondaryButtonClass} px-3 py-1.5`}
                  >
                    <UserPlus className="size-4" />
                    Создать админа
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </DevCard>

      <MfaResetCard />

      {editing && (
        <InstitutionModal
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      )}
      {adminFor && (
        <AdminModal
          institution={adminFor}
          onClose={() => setAdminFor(null)}
          onCreated={() => void reload()}
        />
      )}
    </>
  );
}

function InstitutionModal({
  initial,
  onClose,
  onSaved,
}: {
  initial: DevInstitution | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<DevInstitutionInput>({
    id: initial?.id ?? null,
    name: initial?.name ?? "",
    city: initial?.city ?? "",
    contact: initial?.contact ?? "",
    contractUntil: initial?.contract_until ?? null,
    status: initial?.status ?? "active",
    storageQuotaMb: initial?.storage_quota_mb ?? STORAGE_QUOTA_DEFAULT_MB,
  });
  const [nameError, setNameError] = useState<string | null>(null);
  const [quotaError, setQuotaError] = useState<string | null>(null);
  const [pending, submit] = usePendingSubmit();
  const set = <K extends keyof DevInstitutionInput>(
    key: K,
    value: DevInstitutionInput[K],
  ) => setValues((v) => ({ ...v, [key]: value }));

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const name = values.name.trim();
    if (!name) return setNameError("Укажите название");
    setNameError(null);
    const quota = values.storageQuotaMb;
    if (!Number.isInteger(quota) || quota < 1 || quota > 1_048_576)
      return setQuotaError("Квота — целое число МБ от 1 до 1 048 576");
    setQuotaError(null);
    void submit(async () => {
      try {
        await devApi.saveInstitution({ ...values, name });
        toast.success(
          initial ? "Учреждение сохранено" : "Учреждение добавлено",
          {
            description:
              values.status === "suspended"
                ? "Вход его пользователей закрыт"
                : undefined,
          },
        );
        onSaved();
      } catch (err) {
        toast.error("Не сохранено", { description: (err as Error).message });
      }
    });
  }

  return (
    <Modal
      title={initial ? "Изменить учреждение" : "Новое учреждение"}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      <form onSubmit={handleSubmit} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <Field label="Название" error={nameError ?? undefined}>
            <input
              autoFocus
              value={values.name}
              maxLength={200}
              onChange={(e) => set("name", e.target.value)}
              placeholder="Колледж связи"
              className={fieldClass}
            />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Город">
              <input
                value={values.city}
                maxLength={100}
                onChange={(e) => set("city", e.target.value)}
                placeholder="Алматы"
                className={fieldClass}
              />
            </Field>
            <Field label="Договор до">
              <input
                type="date"
                value={values.contractUntil ?? ""}
                onChange={(e) => set("contractUntil", e.target.value || null)}
                className={fieldClass}
              />
            </Field>
          </div>
          <Field label="Контакт">
            <input
              value={values.contact}
              maxLength={300}
              onChange={(e) => set("contact", e.target.value)}
              placeholder="Ответственный, телефон или email"
              className={fieldClass}
            />
          </Field>
          <Field label="Квота хранилища, МБ" error={quotaError ?? undefined}>
            <input
              inputMode="numeric"
              value={values.storageQuotaMb || ""}
              onChange={(e) =>
                set(
                  "storageQuotaMb",
                  Number(e.target.value.replace(/\D/g, "").slice(0, 7)),
                )
              }
              className={`${fieldClass} w-40`}
            />
          </Field>
          <Field label="Статус">
            <select
              value={values.status}
              onChange={(e) =>
                set("status", e.target.value as InstitutionStatus)
              }
              className={fieldClass}
            >
              <option value="active">{INSTITUTION_STATUS_LABEL.active}</option>
              <option value="suspended">
                {INSTITUTION_STATUS_LABEL.suspended} — вход закрыт
              </option>
            </select>
          </Field>
          {!initial && (
            <p className="text-xs text-blk-muted">
              Настройки учреждения (звонки, шкала, доли итога) — по умолчанию,
              их потом меняет админ учреждения.
            </p>
          )}
        </div>
        <ModalActions
          submitLabel={initial ? "Сохранить" : "Добавить"}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}

function AdminModal({
  institution,
  onClose,
  onCreated,
}: {
  institution: DevInstitution;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [created, setCreated] = useState<DevCreatedAdmin | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, submit] = usePendingSubmit();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const value = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))
      return setEmailError("Проверьте email");
    setEmailError(null);
    void submit(async () => {
      try {
        setCreated(
          await devApi.createAdmin({
            institutionId: institution.id,
            email: value,
            fullName: fullName.trim(),
          }),
        );
        onCreated();
      } catch (err) {
        toast.error("Админ не создан", { description: (err as Error).message });
      }
    });
  }

  async function copy() {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(
        `Blvck.App\nEmail: ${created.email}\nВременный пароль: ${created.password}`,
      );
      setCopied(true);
    } catch {
      toast.error("Не удалось скопировать — выделите пароль вручную");
    }
  }

  return (
    <Modal
      title={`Админ: ${institution.name}`}
      onClose={onClose}
      closeOnBackdrop={false}
    >
      {created ? (
        <div className="flex flex-col gap-4 px-6 py-5">
          <div className="flex items-start gap-3 rounded-xl border border-amber-300/30 bg-amber-300/[0.06] p-3.5 text-sm">
            <KeyRound className="mt-0.5 size-4 shrink-0 text-amber-300" />
            <p>
              Пароль показывается один раз — передайте его админу. При первом
              входе он задаст свой.
            </p>
          </div>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-xl bg-[#17171b] p-4 text-sm">
            <dt className="text-blk-muted">Email</dt>
            <dd className="break-all">{created.email}</dd>
            <dt className="text-blk-muted">Пароль</dt>
            <dd className="font-mono text-base break-all select-all">
              {created.password}
            </dd>
          </dl>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => void copy()}
              className={secondaryButtonClass}
            >
              {copied ? (
                <Check className="size-4 text-emerald-300" />
              ) : (
                <Copy className="size-4" />
              )}
              {copied ? "Скопировано" : "Скопировать"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className={primaryButtonClass}
            >
              Готово
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} noValidate>
          <div className="flex flex-col gap-4 px-6 py-5">
            <Field label="Email" error={emailError ?? undefined}>
              <input
                autoFocus
                type="email"
                autoComplete="off"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@college.kz"
                className={fieldClass}
              />
            </Field>
            <Field label="ФИО (необязательно)">
              <input
                value={fullName}
                maxLength={200}
                onChange={(e) => setFullName(e.target.value)}
                className={fieldClass}
              />
            </Field>
            <p className="text-xs text-blk-muted">
              Аккаунт создаётся сразу, без письма. Временный пароль появится
              после создания — сохранить его будет нельзя.
            </p>
          </div>
          <ModalActions
            submitLabel="Создать"
            onCancel={onClose}
            pending={pending}
          />
        </form>
      )}
    </Modal>
  );
}
