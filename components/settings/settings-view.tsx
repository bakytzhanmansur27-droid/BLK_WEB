"use client";

import { GlassTab, GlassTabs } from "@/components/glass/tabs";
import {
  Bell,
  Building2,
  BellRing,
  Eye,
  EyeOff,
  FileBadge,
  GraduationCap,
  History,
  KeyRound,
  Languages,
  Info,
  LoaderCircle,
  Mail,
  Palette,
  RotateCcw,
  DatabaseZap,
  Save,
  ShieldCheck,
  UserRound,
  Volume2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { DataError } from "@/lib/data";
import { FEATURES } from "@/lib/features";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { LanguageRow } from "@/components/ui/language-switch";
import { tr, lazyMap, lazyList } from "@/lib/i18n";
import { TwoFactorRow } from "@/components/auth/two-factor-settings";
import { useActiveTabInView, useHashTab } from "@/components/ui/use-hash-tab";
import { LoginJournal } from "./login-journal";
import { AccentPicker } from "./accent-picker";
import { HelpRows } from "./help-rows";
import { SettingsCard as Card } from "./settings-card";
import { valueLabel } from "@/lib/i18n/values";

type Settings = {
  profile: { name: string; email: string; role: string };
  platform: { name: string; year: string; semester: "Осенний" | "Весенний" };
  notifications: { email: boolean; sounds: boolean; push: boolean };
  // 2FA — настоящая, в Supabase Auth (TwoFactorRow), здесь не хранится
  security: Record<string, never>;
};

type Section = keyof Settings;

type Passwords = { current: string; next: string; confirm: string };
type PasswordErrors = Partial<Record<keyof Passwords, string>>;

const initialSettings: Settings = lazyMap(() => ({
  profile: {
    name: tr("admin.settings_view.administrator_blk"),
    email: "admin@blk.edu",
    role: tr("admin.settings_view.superadmin"),
  },
  platform: { name: "Blvck.App", year: "2026–2027", semester: "Осенний" },
  notifications: { email: true, sounds: false, push: true },
  security: {},
}));

const ROLES = lazyList(() => [
  tr("admin.settings_view.superadmin"),
  tr("admin.dashboard_main.administrator"),
  tr("admin.settings_view.metodist"),
]);

const allTabs: { id: Section; label: string; icon: LucideIcon }[] = lazyList(
  () => [
    { id: "profile", label: tr("admin.settings_view.profil"), icon: UserRound },
    {
      id: "platform",
      label: tr("admin.settings_view.platforma"),
      icon: GraduationCap,
    },
    {
      id: "notifications",
      label: tr("common.notification_bell.uvedomleniya"),
      icon: Bell,
    },
    {
      id: "security",
      label: tr("admin.settings_view.bezopasnost"),
      icon: ShieldCheck,
    },
  ],
);

// «Уведомления» ни на что не влияют — скрыты до пилота (FEATURES.adminNotifySettings)
const tabs = lazyList(() =>
  allTabs.filter(
    (t) => t.id !== "notifications" || FEATURES.adminNotifySettings,
  ),
);

const TAB_IDS = tabs.map((t) => t.id);

/** Разделы настроек учреждения: сами настройки — только в /institution. */
const INSTITUTION_LINKS: { href: string; label: string; icon: LucideIcon }[] =
  lazyList(() => [
    {
      href: "/institution",
      label: tr("admin.settings_view.otkryt_nastroyki_uchrezhdeniya"),
      icon: Building2,
    },
    {
      href: "/institution#certificates",
      label: tr("admin.settings_view.shablon_spravki"),
      icon: FileBadge,
    },
    {
      href: "/institution#payment",
      label: tr("admin.settings_view.rekvizity_dlya_oplaty"),
      icon: Wallet,
    },
  ]);

const emptyPasswords: Passwords = { current: "", next: "", confirm: "" };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "?"
  );
}

function passwordStrength(pw: string) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[A-ZА-Я]/.test(pw) && /[a-zа-я]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-zА-Яа-я0-9]/.test(pw)) score++;
  if (score <= 2)
    return {
      level: 1,
      label: tr("admin.settings_view.slabyy"),
      color: "bg-[#ff5c6c]",
    };
  if (score <= 3)
    return {
      level: 2,
      label: tr("admin.settings_view.sredniy"),
      color: "bg-amber-300",
    };
  return {
    level: 3,
    label: tr("admin.settings_view.nadezhnyy"),
    color: "bg-emerald-300",
  };
}

function isEqual<T>(a: T, b: T) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blk-accent ${
        checked
          ? "border-blk-accent/60 bg-blk-accent/80 shadow-[0_0_14px_-2px_color-mix(in_srgb,var(--color-blk-accent)_60%,transparent)]"
          : "border-blk-border bg-(--blk-surface-2)"
      }`}
    >
      <span
        className={`size-[18px] rounded-full shadow transition-transform ${
          checked
            ? "translate-x-[22px] bg-(--blk-on-accent)"
            : "translate-x-[3px] bg-[#8a8a93]"
        }`}
      />
    </button>
  );
}

function ToggleRow({
  icon: Icon,
  title,
  description,
  checked,
  onChange,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-4 py-4 first:pt-0 last:pb-0">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
        <Icon className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        <div className="text-sm text-blk-muted">{description}</div>
      </div>
      <Switch checked={checked} onChange={onChange} label={title} />
    </div>
  );
}

function PasswordInput({
  value,
  onChange,
  placeholder,
  autoComplete,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  autoComplete: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className={`${fieldClass} pr-10`}
      />
      <button
        type="button"
        aria-label={
          visible
            ? tr("admin.settings_view.skryt_parol")
            : tr("admin.settings_view.pokazat_parol")
        }
        onClick={() => setVisible((v) => !v)}
        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-blk-muted transition-colors hover:text-blk-text"
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

/**
 * Откуда данные. localStorage — сброс к исходным демо-данным;
 * Supabase — только сводка (перезаливка — через supabase/seed.sql).
 */
function DemoDataCard() {
  const db = useDatabase();
  const api = useDataApi();
  const [confirming, setConfirming] = useState(false);
  const remote = api.source === "supabase";

  async function reset() {
    try {
      await api.resetDemoData();
    } catch (e) {
      setConfirming(false);
      if (e instanceof DataError) toast.error(e.message);
      else throw e;
      return;
    }
    setConfirming(false);
    toast.success(tr("admin.settings_view.demo_dannye_vosstanovleny"), {
      description: tr(
        "admin.settings_view.studenty_prepodavateli_raspisanie_i_zhur",
      ),
    });
  }

  return (
    <Card
      id="admin.data"
      icon={DatabaseZap}
      title={
        remote
          ? tr("admin.settings_view.baza_dannyh")
          : tr("admin.settings_view.demo_dannye")
      }
      description={
        remote
          ? tr("admin.settings_view.dannye_hranyatsya_v_supabase_i")
          : tr("admin.settings_view.izmeneniya_sohranyayutsya_v_etom_brauzer")
      }
    >
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
          <DatabaseZap className="size-5" />
        </div>
        <div className="min-w-0 flex-1 text-sm text-blk-muted">
          {tr("admin.settings_view.studentov_prepodavateley_zanyatiy_otmeto", {
            count: db.students.length,
            count2: db.teachers.length,
            count3: db.lessons.length,
            count4: db.attendance.length,
          })}
        </div>
        {remote ? null : confirming ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={secondaryButtonClass}
            >
              {tr("common.modal.otmena")}
            </button>
            <button
              type="button"
              onClick={reset}
              className="flex items-center gap-2 rounded-xl border border-[#ff5c6c]/40 px-4 py-2.5 text-sm text-[#ff8a94] transition-colors hover:bg-[#ff5c6c]/10"
            >
              {tr("admin.settings_view.sbrosit_vse")}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={secondaryButtonClass}
          >
            <RotateCcw className="size-4" />
            {tr("admin.settings_view.sbrosit_k_ishodnym")}
          </button>
        )}
      </div>
    </Card>
  );
}

export function SettingsView() {
  // Раздел — в адресе (/settings#security: прямая ссылка, перезагрузка)
  const [hashTab, setTab] = useHashTab<Section>(TAB_IDS, "profile");
  const tab = hashTab ?? "profile";
  const tabsRef = useRef<HTMLDivElement>(null);
  useActiveTabInView(tabsRef, hashTab);
  const [saved, setSaved] = useState<Settings>(initialSettings);
  const [draft, setDraft] = useState<Settings>(initialSettings);
  const [passwords, setPasswords] = useState<Passwords>(emptyPasswords);
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [saving, setSaving] = useState(false);
  const api = useDataApi();

  const passwordTouched = Object.values(passwords).some(Boolean);
  const dirtySections = new Set(
    tabs.map((t) => t.id).filter((id) => !isEqual(draft[id], saved[id])),
  );
  if (passwordTouched) dirtySections.add("profile");
  const isDirty = dirtySections.size > 0;

  const nameError = !draft.profile.name.trim()
    ? tr("admin.settings_view.ukazhite_fio")
    : undefined;
  const emailError = !EMAIL_RE.test(draft.profile.email.trim())
    ? tr("admin.student_modal.nekorrektnyy_email")
    : undefined;
  const platformNameError = !draft.platform.name.trim()
    ? tr("admin.settings_view.ukazhite_nazvanie")
    : undefined;

  function update<S extends Section, K extends keyof Settings[S]>(
    section: S,
    key: K,
    value: Settings[S][K],
  ) {
    setDraft((prev) => ({
      ...prev,
      [section]: { ...prev[section], [key]: value },
    }));
  }

  function updatePassword(key: keyof Passwords, value: string) {
    setPasswords((prev) => ({ ...prev, [key]: value }));
    setPasswordErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function validatePasswords(): PasswordErrors {
    if (!passwordTouched) return {};
    const errors: PasswordErrors = {};
    if (!passwords.current)
      errors.current = tr("admin.settings_view.vvedite_tekuschiy_parol");
    if (passwords.next.length < 8)
      errors.next = tr("admin.settings_view.minimum_8_simvolov");
    else if (passwords.next === passwords.current)
      errors.next = tr("admin.settings_view.novyy_parol_sovpadaet_s_tekuschim");
    if (passwords.confirm !== passwords.next)
      errors.confirm = tr("admin.settings_view.paroli_ne_sovpadayut");
    return errors;
  }

  async function handleSave() {
    if (!isDirty || saving) return;

    const errors = validatePasswords();
    setPasswordErrors(errors);

    const profileInvalid =
      Boolean(nameError || emailError) || Object.keys(errors).length > 0;
    if (profileInvalid || platformNameError) {
      setTab(profileInvalid ? "profile" : "platform");
      toast.error(tr("admin.settings_view.ne_udalos_sohranit"), {
        description: tr(
          "admin.settings_view.proverte_polya_otmechennye_oshibkami",
        ),
      });
      return;
    }

    setSaving(true);
    const passwordChanged = passwordTouched;
    const next: Settings = {
      ...draft,
      profile: {
        ...draft.profile,
        name: draft.profile.name.trim(),
        email: draft.profile.email.trim().toLowerCase(),
      },
      platform: { ...draft.platform, name: draft.platform.name.trim() },
    };

    // Пароль меняет сервер (проверка текущего, правила passwordError())
    if (passwordChanged)
      try {
        await api.changePassword(passwords.current, passwords.next);
      } catch (e) {
        setSaving(false);
        setTab("profile");
        toast.error(tr("admin.settings_view.parol_ne_izmenen"), {
          description: (e as Error).message,
        });
        return;
      }
    setSaved(next);
    setDraft(next);
    setPasswords(emptyPasswords);
    setSaving(false);
    toast.success(tr("admin.students_view.izmeneniya_sohraneny"), {
      description: passwordChanged
        ? tr("admin.settings_view.nastroyki_obnovleny_parol_izmenen")
        : tr("admin.settings_view.nastroyki_sistemy_obnovleny"),
    });
  }

  function handleReset() {
    setDraft(saved);
    setPasswords(emptyPasswords);
    setPasswordErrors({});
  }

  const strength = passwords.next ? passwordStrength(passwords.next) : null;

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            {tr("admin.settings_view.nastroyki_sistemy")}
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            {valueLabel(
              FEATURES.adminNotifySettings
                ? tr(
                    "admin.settings_view.profil_parametry_platformy_uvedomleniya",
                  )
                : tr(
                    "admin.settings_view.profil_parametry_platformy_i_bezopasnost",
                  ),
            )}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {isDirty && !saving && (
            <button
              type="button"
              onClick={handleReset}
              className={secondaryButtonClass}
            >
              <RotateCcw className="size-4" />
              {tr("admin.students_view.otmenit")}
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={!isDirty || saving}
            className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`}
          >
            {saving ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <Save className="size-4" />
            )}
            {valueLabel(
              saving
                ? tr("admin.settings_view.sohranenie")
                : tr("admin.settings_view.sohranit_izmeneniya"),
            )}
          </button>
        </div>
      </header>

      <div className="mt-7 grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Tabs */}
        <GlassTabs
          ref={tabsRef}
          vertical
          label={tr("admin.institution_view.razdely_nastroek")}
        >
          {tabs.map(({ id, label, icon }) => (
            <GlassTab
              key={id}
              active={tab === id}
              icon={icon}
              onClick={() => setTab(id)}
            >
              <span className="flex-1 text-left">{label}</span>
              {dirtySections.has(id) && (
                <span
                  title={tr("admin.settings_view.est_nesohranennye_izmeneniya")}
                  className="size-1.5 rounded-full bg-blk-accent"
                />
              )}
            </GlassTab>
          ))}
        </GlassTabs>

        {/* Content */}
        <div className="flex min-w-0 flex-col gap-6" role="tabpanel">
          {tab === "profile" && (
            <>
              {/* ФИО, email и роль в базу не сохраняются — скрыты до пилота
                  (FEATURES.adminProfileFields); остаётся смена пароля */}
              {FEATURES.adminProfileFields && (
                <Card
                  id="admin.profile"
                  icon={UserRound}
                  defaultOpen
                  title={tr("admin.settings_view.profil_administratora")}
                  description={tr(
                    "admin.settings_view.otobrazhaetsya_v_shapke_i_v",
                  )}
                >
                  <div className="mb-6 flex items-center gap-4">
                    <div className="flex size-16 items-center justify-center rounded-full bg-linear-to-br from-[#f59bd8] to-[#e05aae] text-lg font-semibold text-(--blk-on-accent)">
                      {initials(draft.profile.name)}
                    </div>
                    <div>
                      <div className="font-medium">
                        {draft.profile.name.trim() ||
                          tr("admin.settings_view.bez_imeni")}
                      </div>
                      <div
                        data-selectable
                        className="mt-0.5 flex items-center gap-2 text-sm text-blk-muted"
                      >
                        {draft.profile.email}
                        <span className="rounded-full bg-blk-accent/10 px-2 py-0.5 text-[11px] font-medium text-blk-accent">
                          {draft.profile.role}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Field label={valueLabel("ФИО")} error={nameError}>
                        <input
                          value={draft.profile.name}
                          onChange={(e) =>
                            update("profile", "name", e.target.value)
                          }
                          className={fieldClass}
                        />
                      </Field>
                    </div>
                    <Field label="Email" error={emailError}>
                      <input
                        type="email"
                        value={draft.profile.email}
                        onChange={(e) =>
                          update("profile", "email", e.target.value)
                        }
                        className={fieldClass}
                      />
                    </Field>
                    <Field label={tr("admin.settings_view.rol")}>
                      <select
                        value={draft.profile.role}
                        onChange={(e) =>
                          update("profile", "role", e.target.value)
                        }
                        className={fieldClass}
                      >
                        {ROLES.map((r) => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </Field>
                  </div>
                </Card>
              )}

              <Card
                id="admin.password"
                icon={KeyRound}
                defaultOpen={!FEATURES.adminProfileFields}
                title={tr("admin.settings_view.smena_parolya")}
                description={tr(
                  "admin.settings_view.ostavte_polya_pustymi_esli_ne",
                )}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
                    <Field
                      label={tr("common.value.ff9fr9")}
                      error={passwordErrors.current}
                    >
                      <PasswordInput
                        value={passwords.current}
                        onChange={(v) => updatePassword("current", v)}
                        placeholder="••••••••"
                        autoComplete="current-password"
                      />
                    </Field>
                  </div>
                  <Field
                    label={tr("common.value.1c1fyny")}
                    error={passwordErrors.next}
                  >
                    <PasswordInput
                      value={passwords.next}
                      onChange={(v) => updatePassword("next", v)}
                      placeholder={tr("admin.settings_view.minimum_8_simvolov")}
                      autoComplete="new-password"
                    />
                    {strength && (
                      <div className="flex items-center gap-2">
                        <div className="flex flex-1 gap-1">
                          {[1, 2, 3].map((i) => (
                            <span
                              key={i}
                              className={`h-1 flex-1 rounded-full ${
                                i <= strength.level
                                  ? strength.color
                                  : "bg-(--blk-track)"
                              }`}
                            />
                          ))}
                        </div>
                        <span className="text-xs text-blk-muted">
                          {strength.label}
                        </span>
                      </div>
                    )}
                  </Field>
                  <Field
                    label={tr("admin.settings_view.povtorite_parol")}
                    error={passwordErrors.confirm}
                  >
                    <PasswordInput
                      value={passwords.confirm}
                      onChange={(v) => updatePassword("confirm", v)}
                      placeholder={tr(
                        "admin.settings_view.povtorite_novyy_parol",
                      )}
                      autoComplete="new-password"
                    />
                  </Field>
                </div>
              </Card>
            </>
          )}

          {tab === "platform" && (
            <>
              <Card
                id="admin.institution"
                icon={Building2}
                defaultOpen
                title={tr("common.verify_view.uchrezhdenie")}
                description={tr(
                  "admin.settings_view.nazvanie_logotip_akcentnyy_cvet_zvonki",
                )}
              >
                <div className="flex flex-wrap gap-3">
                  {INSTITUTION_LINKS.map(({ href, label, icon: Icon }) => (
                    <Link
                      key={href}
                      href={href}
                      className={secondaryButtonClass}
                    >
                      <Icon className="size-4 text-blk-accent" />
                      {label}
                    </Link>
                  ))}
                </div>
              </Card>
              <DemoDataCard />
            </>
          )}

          {FEATURES.adminNotifySettings && tab === "notifications" && (
            <Card
              id="admin.notifications"
              icon={Bell}
              defaultOpen
              title={tr("common.notification_bell.uvedomleniya")}
              description={tr(
                "admin.settings_view.kak_platforma_soobschaet_vam_o",
              )}
            >
              <div className="divide-y divide-blk-border">
                <ToggleRow
                  icon={Mail}
                  title={tr("admin.settings_view.email_uvedomleniya")}
                  description={tr(
                    "admin.settings_view.itogi_importa_novye_studenty_i",
                  )}
                  checked={draft.notifications.email}
                  onChange={(v) => update("notifications", "email", v)}
                />
                <ToggleRow
                  icon={Volume2}
                  title={tr("admin.settings_view.sistemnye_zvuki")}
                  description={tr(
                    "admin.settings_view.zvukovoy_signal_pri_zavershenii_operaciy",
                  )}
                  checked={draft.notifications.sounds}
                  onChange={(v) => update("notifications", "sounds", v)}
                />
                <ToggleRow
                  icon={BellRing}
                  title={tr("admin.settings_view.push_uvedomleniya")}
                  description={tr(
                    "admin.settings_view.vsplyvayuschie_uvedomleniya_v_brauzere_o",
                  )}
                  checked={draft.notifications.push}
                  onChange={(v) => update("notifications", "push", v)}
                />
              </div>
            </Card>
          )}

          {tab === "security" && (
            <>
              <Card
                id="admin.mfa"
                icon={ShieldCheck}
                defaultOpen
                title={tr("admin.settings_view.dvuhfaktornaya_autentifikaciya")}
                description={tr(
                  "admin.settings_view.obyazatelna_dlya_administratora_posle_pa",
                )}
              >
                <TwoFactorRow
                  required
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-blk-border px-4 py-3 text-left text-sm transition-colors hover:bg-(--blk-surface)"
                />
              </Card>

              <Card
                id="admin.logins"
                icon={History}
                title={tr("admin.settings_view.zhurnal_vhodov")}
                description={tr("admin.settings_view.kto_kogda_i_s_kakogo")}
              >
                <LoginJournal />
              </Card>
            </>
          )}

          <Card
            id="admin.language"
            icon={Languages}
            title={tr("common.language.title")}
          >
            <LanguageRow className="justify-start" />
          </Card>

          <Card
            id="admin.accent"
            icon={Palette}
            title={tr("common.accent_picker.title")}
            description={tr("common.accent_picker.description")}
          >
            <AccentPicker />
          </Card>

          <Card
            id="admin.about"
            icon={Info}
            title={tr("common.student_settings_screen.o_prilozhenii")}
            flush
          >
            <div className="divide-y divide-blk-border">
              <HelpRows />
            </div>
          </Card>
        </div>
      </div>
    </main>
  );
}
