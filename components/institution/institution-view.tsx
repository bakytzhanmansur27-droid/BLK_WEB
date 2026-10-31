"use client";

import {
  CalendarRange,
  Check,
  FileBadge,
  Settings2,
  Wallet,
  Clock,
  ImagePlus,
  LoaderCircle,
  Minus,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Sigma,
  Table2,
  Trash2,
  Wand2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { applyAccent } from "@/components/institution-sync";
import { InstitutionLogo } from "@/components/ui/institution-badge";
import { useHashTab } from "@/components/ui/use-hash-tab";
import { PaymentDetailsSection } from "./payment-details-section";
import { CertificateTemplateSection } from "./certificate-template-section";
import {
  Field,
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  ACCENT_IDS,
  ACCENTS,
  addDays,
  BELL_PRESETS,
  clockOf,
  DEFAULT_SCALE,
  formatShortDate,
  generateSlots,
  institutionErrors,
  KIND_LABEL,
  LOGO_TYPES,
  MAX_SCALE_ROWS,
  MAX_SLOTS,
  parseIsoDate,
  toMinutes,
  weightedFinal,
  type BellParams,
  type Institution,
  type InstitutionInput,
  type InstitutionKind,
  type ScaleRow,
} from "@/lib/data";
import { usedSlotCount } from "@/lib/data/api";
import { useDataApi, useDatabase } from "@/lib/data/provider";

function toInput(i: Institution): InstitutionInput {
  return {
    name: i.name,
    shortName: i.shortName,
    accent: i.accent,
    kind: i.kind,
    bell: i.bell,
    slots: i.slots,
    scale: i.scale,
    weights: i.weights,
    formula: i.formula,
    semesters: i.semesters,
    rk1Week: i.rk1Week,
    rk2Week: i.rk2Week,
    qualityScore: i.qualityScore,
    attendanceMin: i.attendanceMin,
  };
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Число из поля: пусто — NaN (проверка покажет ошибку). */
const num = (v: string) =>
  v.trim() === "" ? NaN : Number(v.replace(",", "."));
const show = (v: number) => (Number.isNaN(v) ? "" : String(v));

function Section({
  icon: Icon,
  title,
  description,
  error,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="border-b border-blk-border px-6 py-4">
        <h2 className="flex items-center gap-2 text-base font-medium">
          <Icon className="size-4 text-blk-accent" />
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-blk-muted">{description}</p>
      </div>
      <div className="px-6 py-5">
        {children}
        {error && (
          <p role="alert" className="mt-4 text-sm text-[#ff8fae]">
            {error}
          </p>
        )}
      </div>
    </section>
  );
}

/** Вкладки экрана: #certificates — шаблон справки, #payment — реквизиты для оплаты. */
const TABS = [
  { id: "main", label: "Основное", icon: Settings2 },
  { id: "certificates", label: "Справки", icon: FileBadge },
  { id: "payment", label: "Оплата", icon: Wallet },
] as const;
type TabId = (typeof TABS)[number]["id"];
const TAB_IDS = TABS.map((t) => t.id);

function Choice<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = o.id === value;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.id)}
            className={`rounded-xl border px-3.5 py-2 text-sm transition-colors ${
              active
                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                : "border-blk-border bg-[#17171b] text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

const numberClass = `${fieldClass} tabular-nums`;

export function InstitutionView() {
  const db = useDatabase();
  const api = useDataApi();
  const saved = toInput(db.institution);
  const [draftState, setDraft] = useState<InstitutionInput | null>(null);
  // Нет правок — форма показывает сохранённое (в т.ч. изменения из другой вкладки)
  const draft = draftState ?? saved;
  const dirty = draftState !== null && !same(draftState, saved);
  const used = usedSlotCount(db);
  const errors = institutionErrors(draft, used);
  const hasErrors = Object.keys(errors).length > 0;
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useHashTab<TabId>(TAB_IDS, "main");
  // «Справки» загружают шаблон при первом открытии и дальше остаются смонтированными
  const [certificatesShown, setCertificatesShown] = useState(false);
  if (tab === "certificates" && !certificatesShown) setCertificatesShown(true);
  const [paymentShown, setPaymentShown] = useState(false);
  if (tab === "payment" && !paymentShown) setPaymentShown(true);

  // Предпросмотр акцента сразу; уход со страницы без сохранения — вернуть свой
  const savedAccent = db.institution.accent;
  const savedAccentRef = useRef(savedAccent);
  useEffect(() => {
    savedAccentRef.current = savedAccent;
  }, [savedAccent]);
  useEffect(() => {
    applyAccent(draft.accent);
  }, [draft.accent]);
  useEffect(() => {
    const ref = savedAccentRef;
    return () => applyAccent(ref.current);
  }, []);

  function patch(p: Partial<InstitutionInput>) {
    setDraft({ ...draft, ...p });
  }
  function patchBell(p: Partial<BellParams>) {
    patch({ bell: { ...draft.bell, ...p } });
  }

  // Строки ведомости с тремя оценками — у них пересчитается итог
  const completeGrades = db.grades.filter(
    (g) => g.rk1 !== null && g.rk2 !== null && g.exam !== null,
  ).length;
  const weightsChanged = !same(
    [draft.weights, draft.formula],
    [saved.weights, saved.formula],
  );
  const scaleChanged = !same(draft.scale, saved.scale);

  function requestSave() {
    if (hasErrors) {
      toast.error("Настройки не сохранены", {
        description: Object.values(errors)[0],
      });
      return;
    }
    if ((weightsChanged || scaleChanged) && completeGrades > 0)
      setConfirm(completeGrades);
    else void save();
  }

  async function save() {
    setSaving(true);
    try {
      await api.updateInstitution(draft);
      setDraft(null);
      setConfirm(null);
      toast.success("Настройки учреждения сохранены", {
        description: weightsChanged
          ? `Итоги пересчитаны по новой формуле (${completeGrades})`
          : undefined,
      });
    } catch (e) {
      toast.error("Настройки не сохранены", {
        description: (e as Error).message,
      });
    } finally {
      setSaving(false);
    }
  }

  async function setLogo(file: File | null) {
    setLogoBusy(true);
    try {
      await api.setInstitutionLogo(file);
      toast.success(file ? "Логотип обновлён" : "Логотип удалён");
    } catch (e) {
      toast.error("Логотип не сохранён", {
        description: (e as Error).message,
      });
    } finally {
      setLogoBusy(false);
    }
  }

  // ─── Звонки ───
  function applyPreset(kind: InstitutionKind) {
    const bell = BELL_PRESETS[kind];
    const slots = generateSlots(bell);
    patch({ bell, ...(slots ? { slots } : {}) });
  }
  function generate() {
    const slots = generateSlots(draft.bell);
    if (!slots) {
      toast.error(
        "Пары выходят за полночь — уменьшите количество или длительность",
      );
      return;
    }
    patch({ slots });
  }
  function setSlot(i: number, key: "start" | "end", value: string) {
    patch({
      slots: draft.slots.map((s, k) => (k === i ? { ...s, [key]: value } : s)),
    });
  }
  function addSlot() {
    const last = draft.slots.at(-1);
    const start = last
      ? toMinutes(last.end) + draft.bell.breakMin
      : 8 * 60 + 30;
    const end = start + draft.bell.duration;
    if (end >= 24 * 60) return;
    patch({
      slots: [...draft.slots, { start: clockOf(start), end: clockOf(end) }],
    });
  }

  // ─── Шкала ───
  function setRow(i: number, p: Partial<ScaleRow>) {
    patch({ scale: draft.scale.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  }

  // ─── Итог ───
  const w = draft.weights;
  const weightSum = w.rk1 + w.rk2 + w.exam;
  function setFormula(formula: InstitutionInput["formula"]) {
    // Допуск: РК1 и РК2 поровну — (РК1 + РК2) / 2 × доля допуска
    const weights =
      formula === "admission"
        ? { rk1: (100 - w.exam) / 2, rk2: (100 - w.exam) / 2, exam: w.exam }
        : w;
    patch({ formula, weights });
  }
  const example = { rk1: 80, rk2: 70, exam: 90 };
  const exampleFinal =
    !errors.weights && !Number.isNaN(weightSum)
      ? weightedFinal(example, w)
      : null;

  // ─── Учебный год ───
  const s1 = draft.semesters[0];
  const rkDate = (week: number) =>
    s1.start && Number.isInteger(week) && week > 0
      ? formatShortDate(
          addDays(parseIsoDate(s1.start), week * 7 - 1).toISOString(),
        )
      : "—";
  function setSemester(k: 0 | 1, key: "start" | "end", value: string) {
    const next = [...draft.semesters] as InstitutionInput["semesters"];
    next[k] = { ...next[k], [key]: value };
    patch({ semesters: next });
  }

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7 pb-28">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            Настройки учреждения
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            Название, оформление, звонки, шкала оценок, учебный год, справки и
            реквизиты для оплаты — для всех кабинетов. Каждое изменение пишется
            в журнал действий.
          </p>
        </div>
      </header>

      <div
        role="tablist"
        aria-label="Разделы настроек"
        className="mt-6 flex w-fit max-w-full gap-1 overflow-x-auto rounded-2xl border border-blk-border bg-blk-card p-1.5"
      >
        {TABS.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              id={`tab-${id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`panel-${id}`}
              onClick={() => setTab(id)}
              className={`flex shrink-0 items-center gap-2 rounded-xl px-4 py-2.5 text-sm transition-colors ${
                active
                  ? "bg-[#1f1f24] text-blk-text shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
                  : "text-blk-muted hover:bg-[#17171b] hover:text-blk-text"
              }`}
            >
              <Icon className={`size-4 ${active ? "text-blk-accent" : ""}`} />
              {label}
            </button>
          );
        })}
      </div>

      <div
        id="panel-certificates"
        role="tabpanel"
        aria-labelledby="tab-certificates"
        hidden={tab !== "certificates"}
        className="mt-6 max-w-4xl"
      >
        {certificatesShown && <CertificateTemplateSection />}
      </div>

      <div
        id="panel-payment"
        role="tabpanel"
        aria-labelledby="tab-payment"
        hidden={tab !== "payment"}
        className="mt-6 max-w-4xl"
      >
        {paymentShown && <PaymentDetailsSection />}
      </div>

      <div
        id="panel-main"
        role="tabpanel"
        aria-labelledby="tab-main"
        hidden={tab === "certificates" || tab === "payment"}
      >
        <div className="mt-6 grid max-w-4xl gap-6">
          {/* Основное */}
          <Section
            icon={Palette}
            title="Учреждение и оформление"
            description="Показываются в шапке админки, у преподавателя и на студенческом билете"
            error={errors.name ?? errors.shortName}
          >
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <Field label="Название">
                <input
                  value={draft.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder="Например, Алматинский колледж связи"
                  maxLength={200}
                  className={fieldClass}
                />
              </Field>
              <Field label="Короткое название">
                <input
                  value={draft.shortName}
                  onChange={(e) => patch({ shortName: e.target.value })}
                  placeholder="АКС"
                  maxLength={40}
                  className={fieldClass}
                />
              </Field>
            </div>

            <div className="mt-5 flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#c9c9cf]">Тип</span>
              <Choice
                label="Тип учреждения"
                value={draft.kind}
                onChange={(kind) => patch({ kind })}
                options={(Object.keys(KIND_LABEL) as InstitutionKind[]).map(
                  (id) => ({ id, label: KIND_LABEL[id] }),
                )}
              />
            </div>

            <div className="mt-5 flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#c9c9cf]">
                Логотип · PNG, JPEG или WebP до 1 МБ, сохраняется сразу
              </span>
              <div className="flex flex-wrap items-center gap-3">
                <InstitutionLogo path={db.institution.logoPath} />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={logoBusy}
                  className={`${secondaryButtonClass} disabled:opacity-60`}
                >
                  {logoBusy ? (
                    <LoaderCircle className="size-4 animate-spin" />
                  ) : (
                    <ImagePlus className="size-4 text-blk-accent" />
                  )}
                  {db.institution.logoPath ? "Заменить" : "Загрузить"}
                </button>
                {db.institution.logoPath && (
                  <button
                    type="button"
                    onClick={() => void setLogo(null)}
                    disabled={logoBusy}
                    className={`${secondaryButtonClass} disabled:opacity-60`}
                  >
                    <Trash2 className="size-4" />
                    Убрать
                  </button>
                )}
                <input
                  ref={fileRef}
                  type="file"
                  accept={LOGO_TYPES.join(",")}
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void setLogo(file);
                  }}
                />
              </div>
            </div>

            <div className="mt-5 flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#c9c9cf]">
                Акцентный цвет
              </span>
              <div
                role="radiogroup"
                aria-label="Акцентный цвет"
                className="flex flex-wrap gap-2"
              >
                {ACCENT_IDS.map((id) => {
                  const active = draft.accent === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => patch({ accent: id })}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-colors ${
                        active
                          ? "border-blk-text/40 bg-[#1f1f24] text-blk-text"
                          : "border-blk-border bg-[#17171b] text-[#c9c9cf] hover:border-[#34343b]"
                      }`}
                    >
                      <span
                        className="flex size-5 items-center justify-center rounded-full"
                        style={{ background: ACCENTS[id].accent }}
                      >
                        {active && <Check className="size-3 text-[#1a1014]" />}
                      </span>
                      {ACCENTS[id].label}
                    </button>
                  );
                })}
              </div>
            </div>
          </Section>

          {/* Звонки */}
          <Section
            icon={Clock}
            title="Расписание звонков"
            description="Время пар — для расписания, журналов, мобилки и QR-отметки (окна открытия, «опоздал», автозакрытие)"
            error={errors.bell ?? errors.slots}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-blk-muted">Пресеты:</span>
              {(Object.keys(BELL_PRESETS) as InstitutionKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => applyPreset(k)}
                  className="rounded-full border border-blk-border bg-[#17171b] px-3 py-1 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-text"
                >
                  {KIND_LABEL[k]} · {BELL_PRESETS[k].duration} мин, перемена{" "}
                  {BELL_PRESETS[k].breakMin}, большая{" "}
                  {BELL_PRESETS[k].longBreak}
                </button>
              ))}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Field label="Начало первой пары">
                <input
                  type="time"
                  value={draft.bell.firstStart}
                  onChange={(e) => patchBell({ firstStart: e.target.value })}
                  className={numberClass}
                />
              </Field>
              <Field label="Длительность пары, мин">
                <input
                  inputMode="numeric"
                  value={show(draft.bell.duration)}
                  onChange={(e) => patchBell({ duration: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label="Количество пар">
                <input
                  inputMode="numeric"
                  value={show(draft.bell.count)}
                  onChange={(e) => patchBell({ count: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label="Перемена, мин">
                <input
                  inputMode="numeric"
                  value={show(draft.bell.breakMin)}
                  onChange={(e) => patchBell({ breakMin: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label="Большая перемена, мин">
                <input
                  inputMode="numeric"
                  value={show(draft.bell.longBreak)}
                  onChange={(e) =>
                    patchBell({ longBreak: num(e.target.value) })
                  }
                  className={numberClass}
                />
              </Field>
              <Field label="Большая перемена после">
                <select
                  value={draft.bell.longBreakAfter}
                  onChange={(e) =>
                    patchBell({ longBreakAfter: Number(e.target.value) })
                  }
                  className={fieldClass}
                >
                  <option value={0}>— нет</option>
                  {Array.from(
                    { length: Math.max(0, (draft.bell.count || 1) - 1) },
                    (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}-й пары
                      </option>
                    ),
                  )}
                </select>
              </Field>
            </div>
            <button
              type="button"
              onClick={generate}
              disabled={Boolean(errors.bell)}
              className={`${secondaryButtonClass} mt-4 disabled:opacity-50`}
            >
              <Wand2 className="size-4 text-blk-accent" />
              Сгенерировать пары
            </button>

            <div className="mt-5 text-xs font-medium text-[#c9c9cf]">
              Пары — можно поправить вручную
            </div>
            <ol className="mt-2 flex flex-col">
              {draft.slots.map((s, i) => {
                const next = draft.slots[i + 1];
                const gap =
                  next &&
                  /^\d\d:\d\d$/.test(s.end) &&
                  /^\d\d:\d\d$/.test(next.start)
                    ? toMinutes(next.start) - toMinutes(s.end)
                    : null;
                const length =
                  /^\d\d:\d\d$/.test(s.start) && /^\d\d:\d\d$/.test(s.end)
                    ? toMinutes(s.end) - toMinutes(s.start)
                    : null;
                return (
                  <li key={i}>
                    <div className="flex items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3 py-2">
                      <span className="w-14 text-sm font-medium">
                        {i + 1} пара
                      </span>
                      <input
                        type="time"
                        aria-label={`Начало ${i + 1}-й пары`}
                        value={s.start}
                        onChange={(e) => setSlot(i, "start", e.target.value)}
                        className="rounded-lg border border-blk-border bg-blk-card px-2 py-1 text-sm tabular-nums outline-none focus:border-blk-accent/60"
                      />
                      <span className="text-blk-muted">–</span>
                      <input
                        type="time"
                        aria-label={`Конец ${i + 1}-й пары`}
                        value={s.end}
                        onChange={(e) => setSlot(i, "end", e.target.value)}
                        className="rounded-lg border border-blk-border bg-blk-card px-2 py-1 text-sm tabular-nums outline-none focus:border-blk-accent/60"
                      />
                      <span className="ml-auto text-xs text-blk-muted tabular-nums">
                        {length !== null && length > 0 ? `${length} мин` : ""}
                      </span>
                    </div>
                    {gap !== null && (
                      <div className="py-1 pl-[4.25rem] text-[11px] text-blk-muted">
                        {gap < 0
                          ? "пересекается со следующей"
                          : gap > draft.bell.breakMin
                            ? `большая перемена ${gap} мин`
                            : `перемена ${gap} мин`}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={addSlot}
                disabled={draft.slots.length >= MAX_SLOTS}
                className={`${secondaryButtonClass} disabled:opacity-50`}
              >
                <Plus className="size-4" />
                Добавить пару
              </button>
              <button
                type="button"
                onClick={() => patch({ slots: draft.slots.slice(0, -1) })}
                disabled={draft.slots.length <= Math.max(1, used)}
                title={
                  used >= draft.slots.length
                    ? "На последней паре есть занятия в расписании"
                    : undefined
                }
                className={`${secondaryButtonClass} disabled:opacity-50`}
              >
                <Minus className="size-4" />
                Убрать последнюю
              </button>
            </div>
          </Section>

          {/* Шкала */}
          <Section
            icon={Table2}
            title="Шкала оценок"
            description="Итог от балла → буква → GPA. Буквы и GPA везде считаются по текущей шкале"
            error={errors.scale ?? errors.thresholds}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-blk-muted">
                    <th className="pb-2 font-medium">От балла</th>
                    <th className="pb-2 font-medium">Диапазон</th>
                    <th className="pb-2 font-medium">Буква</th>
                    <th className="pb-2 font-medium">GPA</th>
                    <th className="pb-2" />
                  </tr>
                </thead>
                <tbody>
                  {draft.scale.map((r, i) => {
                    const max = i === 0 ? 100 : draft.scale[i - 1].min - 1;
                    return (
                      <tr key={i} className="border-t border-blk-border">
                        <td className="py-1.5 pr-2">
                          <input
                            inputMode="numeric"
                            aria-label={`От балла, строка ${i + 1}`}
                            value={show(r.min)}
                            onChange={(e) =>
                              setRow(i, { min: num(e.target.value) })
                            }
                            className="w-20 rounded-lg border border-blk-border bg-[#17171b] px-2 py-1 tabular-nums outline-none focus:border-blk-accent/60"
                          />
                        </td>
                        <td className="py-1.5 pr-2 text-blk-muted tabular-nums">
                          {Number.isNaN(r.min) ? "—" : `${r.min}–${max}`}
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            aria-label={`Буква, строка ${i + 1}`}
                            value={r.letter}
                            maxLength={3}
                            onChange={(e) =>
                              setRow(i, { letter: e.target.value })
                            }
                            className="w-16 rounded-lg border border-blk-border bg-[#17171b] px-2 py-1 font-semibold outline-none focus:border-blk-accent/60"
                          />
                        </td>
                        <td className="py-1.5 pr-2">
                          <input
                            inputMode="decimal"
                            aria-label={`GPA, строка ${i + 1}`}
                            value={show(r.points)}
                            onChange={(e) =>
                              setRow(i, { points: num(e.target.value) })
                            }
                            className="w-20 rounded-lg border border-blk-border bg-[#17171b] px-2 py-1 tabular-nums outline-none focus:border-blk-accent/60"
                          />
                        </td>
                        <td className="py-1.5 text-right">
                          <button
                            type="button"
                            aria-label={`Удалить строку ${i + 1}`}
                            onClick={() =>
                              patch({
                                scale: draft.scale.filter((_, k) => k !== i),
                              })
                            }
                            disabled={draft.scale.length <= 2}
                            className="rounded-lg p-1.5 text-blk-muted transition-colors hover:bg-[#1c1c21] hover:text-[#ff8fae] disabled:opacity-30"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const last = draft.scale.at(-1);
                  patch({
                    scale: [
                      ...draft.scale.slice(0, -1),
                      {
                        letter: "",
                        min: Math.max(1, (last?.min ?? 0) + 1),
                        points: 0.5,
                      },
                      ...(last ? [last] : []),
                    ],
                  });
                }}
                disabled={draft.scale.length >= MAX_SCALE_ROWS}
                className={`${secondaryButtonClass} disabled:opacity-50`}
              >
                <Plus className="size-4" />
                Добавить строку
              </button>
              <button
                type="button"
                onClick={() => patch({ scale: DEFAULT_SCALE })}
                className={secondaryButtonClass}
              >
                <RotateCcw className="size-4" />
                Казахстанская шкала (A…F)
              </button>
            </div>
            <div className="mt-5 border-t border-blk-border pt-4">
              <h3 className="text-sm font-medium">Пороги аналитики</h3>
              <p className="mt-0.5 text-xs text-blk-muted">
                Проходной балл — нижняя граница буквы с GPA больше 0 (сейчас{" "}
                {draft.scale.filter((r) => r.points > 0).at(-1)?.min ?? "—"}).
                Ниже него — задолженность.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Качество знаний — итог от, баллов">
                  <input
                    inputMode="numeric"
                    value={show(draft.qualityScore)}
                    onChange={(e) =>
                      patch({ qualityScore: num(e.target.value) })
                    }
                    className={numberClass}
                  />
                </Field>
                <Field label="Группа риска — посещаемость ниже, %">
                  <input
                    inputMode="numeric"
                    value={show(draft.attendanceMin)}
                    onChange={(e) =>
                      patch({ attendanceMin: num(e.target.value) })
                    }
                    className={numberClass}
                  />
                </Field>
              </div>
              <p className="mt-2 text-xs text-blk-muted">
                Качество — для «Аналитики», отчетов и бейджа «Хорошист»;
                посещаемость 0 — не учитывать в группах риска.
              </p>
            </div>
          </Section>

          {/* Итог */}
          <Section
            icon={Sigma}
            title="Формула итога"
            description="Итог дисциплины из РК1, РК2 и экзамена — для ведомости, GPA, калькулятора и подсказок «что нужно на экзамене»"
            error={errors.weights}
          >
            <Choice
              label="Формула итога"
              value={draft.formula}
              onChange={setFormula}
              options={[
                { id: "weighted", label: "Доли РК1, РК2 и экзамена" },
                { id: "admission", label: "Рейтинг допуска + экзамен" },
              ]}
            />
            {draft.formula === "weighted" ? (
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {(["rk1", "rk2", "exam"] as const).map((k) => (
                  <Field
                    key={k}
                    label={`${{ rk1: "РК1", rk2: "РК2", exam: "Экзамен" }[k]}, %`}
                  >
                    <input
                      inputMode="decimal"
                      value={show(w[k])}
                      onChange={(e) =>
                        patch({ weights: { ...w, [k]: num(e.target.value) } })
                      }
                      className={numberClass}
                    />
                  </Field>
                ))}
              </div>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Field label="Рейтинг допуска ((РК1 + РК2) / 2), %">
                  <input
                    inputMode="decimal"
                    value={show(w.rk1 + w.rk2)}
                    onChange={(e) => {
                      const v = num(e.target.value);
                      patch({
                        weights: { rk1: v / 2, rk2: v / 2, exam: w.exam },
                      });
                    }}
                    className={numberClass}
                  />
                </Field>
                <Field label="Экзамен, %">
                  <input
                    inputMode="decimal"
                    value={show(w.exam)}
                    onChange={(e) =>
                      patch({ weights: { ...w, exam: num(e.target.value) } })
                    }
                    className={numberClass}
                  />
                </Field>
              </div>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span
                className={
                  weightSum === 100 ? "text-emerald-300" : "text-amber-300"
                }
              >
                Сумма: {Number.isNaN(weightSum) ? "—" : `${weightSum}%`}
              </span>
              {exampleFinal !== null && (
                <span className="text-blk-muted">
                  Пример: РК1 {example.rk1}, РК2 {example.rk2}, экзамен{" "}
                  {example.exam} → итог{" "}
                  <b className="text-blk-text tabular-nums">{exampleFinal}</b>
                </span>
              )}
            </div>
            {completeGrades > 0 && (
              <p className="mt-3 text-xs text-blk-muted">
                Итог хранится в ведомости и считается по текущим долям: после
                сохранения новых долей пересчитаются {completeGrades} записей с
                выставленными РК1, РК2 и экзаменом (это попадёт в журнал
                действий).
              </p>
            )}
          </Section>

          {/* Учебный год */}
          <Section
            icon={CalendarRange}
            title="Учебный год"
            description="Семестры и недели рубежных контролей — периоды подсказок в ведомости и «Динамике» студента"
            error={errors.year}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {([0, 1] as const).map((k) => (
                <div key={k} className="grid grid-cols-2 gap-3">
                  <Field label={`${k + 1} семестр — начало`}>
                    <input
                      type="date"
                      value={draft.semesters[k].start}
                      onChange={(e) => setSemester(k, "start", e.target.value)}
                      className={fieldClass}
                    />
                  </Field>
                  <Field label="конец">
                    <input
                      type="date"
                      value={draft.semesters[k].end}
                      onChange={(e) => setSemester(k, "end", e.target.value)}
                      className={fieldClass}
                    />
                  </Field>
                </div>
              ))}
              <Field label="Неделя РК1">
                <input
                  inputMode="numeric"
                  value={show(draft.rk1Week)}
                  onChange={(e) => patch({ rk1Week: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label="Неделя РК2">
                <input
                  inputMode="numeric"
                  value={show(draft.rk2Week)}
                  onChange={(e) => patch({ rk2Week: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
            </div>
            <p className="mt-3 text-xs text-blk-muted">
              1 семестр: РК1 — недели 1–{show(draft.rk1Week) || "?"} (до{" "}
              {rkDate(draft.rk1Week)}), РК2 — недели{" "}
              {Number.isInteger(draft.rk1Week) ? draft.rk1Week + 1 : "?"}–
              {show(draft.rk2Week) || "?"} (до {rkDate(draft.rk2Week)}). Во 2
              семестре недели считаются от его начала.
            </p>
          </Section>
        </div>

        {/* Сохранение */}
        <div className="fixed right-0 bottom-0 left-60 z-20 border-t border-blk-border bg-[#0e0e11]/95 px-8 py-3 backdrop-blur">
          <div className="flex max-w-4xl items-center justify-between gap-4">
            <span className="text-sm text-blk-muted">
              {dirty
                ? hasErrors
                  ? "Есть ошибки — исправьте перед сохранением"
                  : "Есть несохранённые изменения"
                : db.institution.updatedAt
                  ? `Сохранено ${formatShortDate(db.institution.updatedAt)}`
                  : "Значения по умолчанию"}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={!dirty || saving}
                className={`${secondaryButtonClass} disabled:opacity-50`}
              >
                Отменить изменения
              </button>
              <button
                type="button"
                onClick={requestSave}
                disabled={!dirty || saving}
                className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
              >
                {saving ? (
                  <LoaderCircle className="size-4 animate-spin" />
                ) : (
                  <Save className="size-4" />
                )}
                Сохранить
              </button>
            </div>
          </div>
        </div>

        {confirm !== null && (
          <Modal title="Пересчитать итоги?" onClose={() => setConfirm(null)}>
            <div className="px-6 py-5 text-sm text-[#d4d4da]">
              {weightsChanged ? (
                <p>
                  Итог в ведомости считается по текущим долям. После сохранения{" "}
                  <b className="text-blk-text">{confirm}</b> записей с
                  выставленными РК1, РК2 и экзаменом получат итог по новой
                  формуле — у студентов изменятся буквы и GPA. Сами баллы РК и
                  экзамена не меняются.
                </p>
              ) : null}
              {scaleChanged && (
                <p className={weightsChanged ? "mt-3" : ""}>
                  Новая шкала сразу изменит буквы и GPA у {confirm} записей с
                  итогом.
                </p>
              )}
              <p className="mt-3 text-blk-muted">
                Пересчёт не считается «новой оценкой» и попадёт в журнал
                действий одной записью.
              </p>
            </div>
            <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className={secondaryButtonClass}
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className={`${primaryButtonClass} disabled:opacity-80`}
              >
                {saving && <LoaderCircle className="size-4 animate-spin" />}
                Сохранить и пересчитать
              </button>
            </div>
          </Modal>
        )}
      </div>
    </main>
  );
}
