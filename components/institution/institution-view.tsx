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
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";
import { InviteLocaleSection } from "./invite-locale-section";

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
      toast.error(tr("admin.institution_view.nastroyki_ne_sohraneny"), {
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
      toast.success(tr("admin.institution_view.nastroyki_uchrezhdeniya_sohraneny"), {
        description: weightsChanged
          ? tr("admin.institution_view.itogi_pereschitany_po_novoy_formule", { completeGrades })
          : undefined,
      });
    } catch (e) {
      toast.error(tr("admin.institution_view.nastroyki_ne_sohraneny"), {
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
      toast.success(file ? tr("admin.institution_view.logotip_obnovlen") : tr("admin.institution_view.logotip_udalen"));
    } catch (e) {
      toast.error(tr("admin.institution_view.logotip_ne_sohranen"), {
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
        tr("admin.institution_view.pary_vyhodyat_za_polnoch_umenshite"),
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
            {tr("admin.institution_view.nastroyki_uchrezhdeniya")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {tr("admin.institution_view.nazvanie_oformlenie_zvonki_shkala_ocenok")}
          </p>
        </div>
      </header>

      <div
        role="tablist"
        aria-label={tr("admin.institution_view.razdely_nastroek")}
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
              {valueLabel(label)}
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
        <div className="mt-6 grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-6">
          {/* Основное */}
          <Section
            icon={Palette}
            title={tr("admin.institution_view.uchrezhdenie_i_oformlenie")}
            description={tr("admin.institution_view.pokazyvayutsya_v_shapke_adminki_u")}
            error={errors.name ?? errors.shortName}
          >
            <InviteLocaleSection />
            <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
              <Field label={tr("admin.institution_view.nazvanie")}>
                <input
                  value={draft.name}
                  onChange={(e) => patch({ name: e.target.value })}
                  placeholder={tr("admin.institution_view.naprimer_almatinskiy_kolledzh_svyazi")}
                  maxLength={200}
                  className={fieldClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.korotkoe_nazvanie")}>
                <input
                  value={draft.shortName}
                  onChange={(e) => patch({ shortName: e.target.value })}
                  placeholder={tr("admin.institution_view.aks")}
                  maxLength={40}
                  className={fieldClass}
                />
              </Field>
            </div>

            <div className="mt-5 flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#c9c9cf]">{tr("common.announcement_modal.tip")}</span>
              <Choice
                label={tr("admin.institution_view.tip_uchrezhdeniya")}
                value={draft.kind}
                onChange={(kind) => patch({ kind })}
                options={(Object.keys(KIND_LABEL) as InstitutionKind[]).map(
                  (id) => ({ id, label: KIND_LABEL[id] }),
                )}
              />
            </div>

            <div className="mt-5 flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#c9c9cf]">
                {tr("admin.institution_view.logotip_png_jpeg_ili_webp")}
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
                  {valueLabel(db.institution.logoPath ? tr("admin.certificate_template_section.zamenit") : tr("admin.institution_view.zagruzit"))}
                </button>
                {db.institution.logoPath && (
                  <button
                    type="button"
                    onClick={() => void setLogo(null)}
                    disabled={logoBusy}
                    className={`${secondaryButtonClass} disabled:opacity-60`}
                  >
                    <Trash2 className="size-4" />
                    {tr("admin.certificate_template_section.ubrat")}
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
                {tr("admin.institution_view.akcentnyy_cvet")}
              </span>
              <div
                role="radiogroup"
                aria-label={tr("admin.institution_view.akcentnyy_cvet")}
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
                      {valueLabel(ACCENTS[id].label)}
                    </button>
                  );
                })}
              </div>
            </div>
          </Section>

          {/* Звонки */}
          <Section
            icon={Clock}
            title={tr("admin.institution_view.raspisanie_zvonkov")}
            description={tr("admin.institution_view.vremya_par_dlya_raspisaniya_zhurnalov")}
            error={errors.bell ?? errors.slots}
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-blk-muted">{tr("admin.institution_view.presety")}</span>
              {(Object.keys(BELL_PRESETS) as InstitutionKind[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => applyPreset(k)}
                  className="rounded-full border border-blk-border bg-[#17171b] px-3 py-1 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-text"
                >
                  {tr("admin.institution_view.min_peremena_bolshaya", { value: KIND_LABEL[k], duration: BELL_PRESETS[k].duration, breakMin: BELL_PRESETS[k].breakMin, longBreak: BELL_PRESETS[k].longBreak })}
                </button>
              ))}
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <Field label={tr("admin.institution_view.nachalo_pervoy_pary")}>
                <input
                  type="time"
                  value={draft.bell.firstStart}
                  onChange={(e) => patchBell({ firstStart: e.target.value })}
                  className={numberClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.dlitelnost_pary_min")}>
                <input
                  inputMode="numeric"
                  value={show(draft.bell.duration)}
                  onChange={(e) => patchBell({ duration: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.kolichestvo_par")}>
                <input
                  inputMode="numeric"
                  value={show(draft.bell.count)}
                  onChange={(e) => patchBell({ count: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.peremena_min")}>
                <input
                  inputMode="numeric"
                  value={show(draft.bell.breakMin)}
                  onChange={(e) => patchBell({ breakMin: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.bolshaya_peremena_min")}>
                <input
                  inputMode="numeric"
                  value={show(draft.bell.longBreak)}
                  onChange={(e) =>
                    patchBell({ longBreak: num(e.target.value) })
                  }
                  className={numberClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.bolshaya_peremena_posle")}>
                <select
                  value={draft.bell.longBreakAfter}
                  onChange={(e) =>
                    patchBell({ longBreakAfter: Number(e.target.value) })
                  }
                  className={fieldClass}
                >
                  <option value={0}>{tr("admin.institution_view.net")}</option>
                  {Array.from(
                    { length: Math.max(0, (draft.bell.count || 1) - 1) },
                    (_, i) => (
                      <option key={i} value={i + 1}>
                        {tr("admin.institution_view.y_pary", { value: i + 1 })}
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
              {tr("admin.institution_view.sgenerirovat_pary")}
            </button>

            <div className="mt-5 text-xs font-medium text-[#c9c9cf]">
              {tr("admin.institution_view.pary_mozhno_popravit_vruchnuyu")}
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
                    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3 py-2">
                      <span className="w-14 text-sm font-medium">
                        {tr("admin.institution_view.para", { value: i + 1 })}
                      </span>
                      <input
                        type="time"
                        aria-label={tr("admin.institution_view.nachalo_y_pary", { value: i + 1 })}
                        value={s.start}
                        onChange={(e) => setSlot(i, "start", e.target.value)}
                        className="rounded-lg border border-blk-border bg-blk-card px-2 py-1 text-sm tabular-nums outline-none focus:border-blk-accent/60"
                      />
                      <span className="text-blk-muted">–</span>
                      <input
                        type="time"
                        aria-label={tr("admin.institution_view.konec_y_pary", { value: i + 1 })}
                        value={s.end}
                        onChange={(e) => setSlot(i, "end", e.target.value)}
                        className="rounded-lg border border-blk-border bg-blk-card px-2 py-1 text-sm tabular-nums outline-none focus:border-blk-accent/60"
                      />
                      <span className="ml-auto text-xs text-blk-muted tabular-nums">
                        {length !== null && length > 0 ? tr("admin.institution_view.min", { length }) : ""}
                      </span>
                    </div>
                    {gap !== null && (
                      <div className="py-1 pl-[4.25rem] text-[11px] text-blk-muted">
                        {gap < 0
                          ? tr("admin.institution_view.peresekaetsya_so_sleduyuschey")
                          : gap > draft.bell.breakMin
                            ? tr("admin.institution_view.bolshaya_peremena_min_2", { gap })
                            : tr("admin.institution_view.peremena_min_2", { gap })}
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
                {tr("admin.institution_view.dobavit_paru")}
              </button>
              <button
                type="button"
                onClick={() => patch({ slots: draft.slots.slice(0, -1) })}
                disabled={draft.slots.length <= Math.max(1, used)}
                title={
                  used >= draft.slots.length
                    ? tr("admin.institution_view.na_posledney_pare_est_zanyatiya")
                    : undefined
                }
                className={`${secondaryButtonClass} disabled:opacity-50`}
              >
                <Minus className="size-4" />
                {tr("admin.institution_view.ubrat_poslednyuyu")}
              </button>
            </div>
          </Section>

          {/* Шкала */}
          <Section
            icon={Table2}
            title={tr("admin.institution_view.shkala_ocenok")}
            description={tr("admin.institution_view.itog_ot_balla_bukva_gpa")}
            error={errors.scale ?? errors.thresholds}
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-blk-muted">
                    <th className="pb-2 font-medium">{tr("admin.institution_view.ot_balla")}</th>
                    <th className="pb-2 font-medium">{tr("admin.institution_view.diapazon")}</th>
                    <th className="pb-2 font-medium">{tr("admin.institution_view.bukva")}</th>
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
                            aria-label={tr("admin.institution_view.ot_balla_stroka", { value: i + 1 })}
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
                            aria-label={tr("admin.institution_view.bukva_stroka", { value: i + 1 })}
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
                            aria-label={tr("admin.institution_view.gpa_stroka", { value: i + 1 })}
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
                            aria-label={tr("admin.institution_view.udalit_stroku", { value: i + 1 })}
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
                {tr("admin.institution_view.dobavit_stroku")}
              </button>
              <button
                type="button"
                onClick={() => patch({ scale: DEFAULT_SCALE })}
                className={secondaryButtonClass}
              >
                <RotateCcw className="size-4" />
                {tr("admin.institution_view.kazahstanskaya_shkala_a_f")}
              </button>
            </div>
            <div className="mt-5 border-t border-blk-border pt-4">
              <h3 className="text-sm font-medium">{tr("admin.institution_view.porogi_analitiki")}</h3>
              <p className="mt-0.5 text-xs text-blk-muted">
                {tr("admin.institution_view.prohodnoy_ball_nizhnyaya_granica_bukvy", { value: draft.scale.filter((r) => r.points > 0).at(-1)?.min ?? "—" })}
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label={tr("admin.institution_view.kachestvo_znaniy_itog_ot_ballov")}>
                  <input
                    inputMode="numeric"
                    value={show(draft.qualityScore)}
                    onChange={(e) =>
                      patch({ qualityScore: num(e.target.value) })
                    }
                    className={numberClass}
                  />
                </Field>
                <Field label={tr("admin.institution_view.gruppa_riska_poseschaemost_nizhe")}>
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
                {tr("admin.institution_view.kachestvo_dlya_analitiki_otchetov_i")}
              </p>
            </div>
          </Section>

          {/* Итог */}
          <Section
            icon={Sigma}
            title={tr("admin.institution_view.formula_itoga")}
            description={tr("admin.institution_view.itog_discipliny_iz_rk1_rk2")}
            error={errors.weights}
          >
            <Choice
              label={tr("admin.institution_view.formula_itoga")}
              value={draft.formula}
              onChange={setFormula}
              options={[
                { id: "weighted", label: tr("admin.institution_view.doli_rk1_rk2_i_ekzamena") },
                { id: "admission", label: tr("admin.institution_view.reyting_dopuska_ekzamen") },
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
                <Field label={tr("admin.institution_view.reyting_dopuska_rk1_rk2_2")}>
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
                <Field label={tr("admin.institution_view.ekzamen")}>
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
                {tr("admin.institution_view.summa", { value: Number.isNaN(weightSum) ? "—" : `${weightSum}%` })}
              </span>
              {exampleFinal !== null && (
                <span className="text-blk-muted">
                  {tr("admin.institution_view.primer_rk1_rk2_ekzamen_itog", { rk1: example.rk1, rk2: example.rk2, exam: example.exam })}{" "}
                  <b className="text-blk-text tabular-nums">{exampleFinal}</b>
                </span>
              )}
            </div>
            {completeGrades > 0 && (
              <p className="mt-3 text-xs text-blk-muted">
                {tr("admin.institution_view.itog_hranitsya_v_vedomosti_i", { completeGrades })}
              </p>
            )}
          </Section>

          {/* Учебный год */}
          <Section
            icon={CalendarRange}
            title={valueLabel("Учебный год")}
            description={tr("admin.institution_view.semestry_i_nedeli_rubezhnyh_kontroley")}
            error={errors.year}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              {([0, 1] as const).map((k) => (
                <div key={k} className="grid grid-cols-2 gap-3">
                  <Field label={tr("admin.institution_view.semestr_nachalo", { value: k + 1 })}>
                    <input
                      type="date"
                      value={draft.semesters[k].start}
                      onChange={(e) => setSemester(k, "start", e.target.value)}
                      className={fieldClass}
                    />
                  </Field>
                  <Field label={tr("admin.institution_view.konec")}>
                    <input
                      type="date"
                      value={draft.semesters[k].end}
                      onChange={(e) => setSemester(k, "end", e.target.value)}
                      className={fieldClass}
                    />
                  </Field>
                </div>
              ))}
              <Field label={tr("admin.institution_view.nedelya_rk1")}>
                <input
                  inputMode="numeric"
                  value={show(draft.rk1Week)}
                  onChange={(e) => patch({ rk1Week: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
              <Field label={tr("admin.institution_view.nedelya_rk2")}>
                <input
                  inputMode="numeric"
                  value={show(draft.rk2Week)}
                  onChange={(e) => patch({ rk2Week: num(e.target.value) })}
                  className={numberClass}
                />
              </Field>
            </div>
            <p className="mt-3 text-xs text-blk-muted">
              {tr("admin.institution_view.1_semestr_rk1_nedeli_1", { value: show(draft.rk1Week) || "?", rkDate: rkDate(draft.rk1Week), value2: Number.isInteger(draft.rk1Week) ? draft.rk1Week + 1 : "?", value3: show(draft.rk2Week) || "?", rkDate2: rkDate(draft.rk2Week) })}
            </p>
          </Section>
        </div>

        {/* Сохранение */}
        <div className="fixed right-0 bottom-0 left-14 z-20 border-t border-blk-border bg-[#0e0e11]/95 px-4 py-3 backdrop-blur md:left-60 md:px-8">
          <div className="flex max-w-4xl flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <span className="text-sm text-blk-muted">
              {dirty
                ? hasErrors
                  ? tr("admin.institution_view.est_oshibki_ispravte_pered_sohraneniem")
                  : tr("admin.institution_view.est_nesohranennye_izmeneniya")
                : db.institution.updatedAt
                  ? tr("admin.institution_view.sohraneno", { formatShortDate: formatShortDate(db.institution.updatedAt) })
                  : tr("admin.institution_view.znacheniya_po_umolchaniyu")}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDraft(null)}
                disabled={!dirty || saving}
                className={`${secondaryButtonClass} disabled:opacity-50`}
              >
                {tr("admin.certificate_template_section.otmenit_izmeneniya")}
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
                {tr("common.avatar_cropper.sohranit")}
              </button>
            </div>
          </div>
        </div>

        {confirm !== null && (
          <Modal title={tr("admin.institution_view.pereschitat_itogi")} onClose={() => setConfirm(null)}>
            <div className="px-6 py-5 text-sm text-[#d4d4da]">
              {weightsChanged ? (
                <p>
                  {tr("admin.institution_view.itog_v_vedomosti_schitaetsya_po")}{" "}
                  <b className="text-blk-text">{confirm}</b>{" "}{tr("admin.institution_view.zapisey_s_vystavlennymi_rk1_rk2")}
                </p>
              ) : null}
              {scaleChanged && (
                <p className={weightsChanged ? "mt-3" : ""}>
                  {tr("admin.institution_view.novaya_shkala_srazu_izmenit_bukvy", { confirm })}
                </p>
              )}
              <p className="mt-3 text-blk-muted">
                {tr("admin.institution_view.pereschet_ne_schitaetsya_novoy_ocenkoy")}
              </p>
            </div>
            <div className="flex justify-end gap-3 border-t border-blk-border px-6 py-4">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className={secondaryButtonClass}
              >
                {tr("common.modal.otmena")}
              </button>
              <button
                type="button"
                onClick={() => void save()}
                disabled={saving}
                className={`${primaryButtonClass} disabled:opacity-80`}
              >
                {saving && <LoaderCircle className="size-4 animate-spin" />}
                {tr("admin.institution_view.sohranit_i_pereschitat")}
              </button>
            </div>
          </Modal>
        )}
      </div>
    </main>
  );
}
