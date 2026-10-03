"use client";

import {
  Bell,
  BellRing,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Laptop,
  LoaderCircle,
  LogOut,
  Mail,
  Monitor,
  RotateCcw,
  DatabaseZap,
  Save,
  ShieldCheck,
  Smartphone,
  UserRound,
  Volume2,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { DataError } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";

type Settings = {
  profile: { name: string; email: string; role: string };
  platform: { name: string; year: string; semester: "Осенний" | "Весенний" };
  notifications: { email: boolean; sounds: boolean; push: boolean };
  security: { twoFactor: boolean };
};

type Section = keyof Settings;

type Passwords = { current: string; next: string; confirm: string };
type PasswordErrors = Partial<Record<keyof Passwords, string>>;

type Session = {
  id: number;
  device: string;
  icon: LucideIcon;
  location: string;
  ip: string;
  lastActive: string;
  current?: boolean;
};

const initialSettings: Settings = {
  profile: {
    name: "Администратор BLK",
    email: "admin@blk.edu",
    role: "Суперадмин",
  },
  platform: { name: "BLK. EdTech", year: "2026–2027", semester: "Осенний" },
  notifications: { email: true, sounds: false, push: true },
  security: { twoFactor: false },
};

const ROLES = ["Суперадмин", "Администратор", "Методист"];
const ACADEMIC_YEARS = ["2025–2026", "2026–2027", "2027–2028"];
const SEMESTERS = ["Осенний", "Весенний"] as const;

const demoSessions: Session[] = [
  {
    id: 1,
    device: "Chrome · Windows 11",
    icon: Monitor,
    location: "Алматы, KZ",
    ip: "95.56.12.84",
    lastActive: "Сейчас",
    current: true,
  },
  {
    id: 2,
    device: "Safari · iPhone 15",
    icon: Smartphone,
    location: "Алматы, KZ",
    ip: "95.56.12.91",
    lastActive: "2 часа назад",
  },
  {
    id: 3,
    device: "Firefox · macOS",
    icon: Laptop,
    location: "Астана, KZ",
    ip: "178.89.40.17",
    lastActive: "Вчера, 21:14",
  },
];

const tabs: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Профиль", icon: UserRound },
  { id: "platform", label: "Платформа", icon: GraduationCap },
  { id: "notifications", label: "Уведомления", icon: Bell },
  { id: "security", label: "Безопасность", icon: ShieldCheck },
];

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
  if (score <= 2) return { level: 1, label: "Слабый", color: "bg-[#ff5c8a]" };
  if (score <= 3) return { level: 2, label: "Средний", color: "bg-amber-300" };
  return { level: 3, label: "Надежный", color: "bg-emerald-300" };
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
          ? "border-blk-accent/60 bg-blk-accent/80 shadow-[0_0_14px_-2px_rgba(226,168,184,0.6)]"
          : "border-blk-border bg-[#1f1f24]"
      }`}
    >
      <span
        className={`size-[18px] rounded-full shadow transition-transform ${
          checked
            ? "translate-x-[22px] bg-[#1a1014]"
            : "translate-x-[3px] bg-[#8a8a93]"
        }`}
      />
    </button>
  );
}

function Card({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="border-b border-blk-border px-6 py-4">
        <h2 className="text-base font-medium">{title}</h2>
        {description && (
          <p className="mt-0.5 text-sm text-blk-muted">{description}</p>
        )}
      </div>
      <div className="px-6 py-5">{children}</div>
    </section>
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
        aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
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
    toast.success("Демо-данные восстановлены", {
      description:
        "Студенты, преподаватели, расписание и журнал — как при первом запуске",
    });
  }

  return (
    <Card
      title={remote ? "База данных" : "Демо-данные"}
      description={
        remote
          ? "Данные хранятся в Supabase и общие для всех администраторов"
          : "Изменения сохраняются в этом браузере (localStorage)"
      }
    >
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
          <DatabaseZap className="size-5" />
        </div>
        <div className="min-w-0 flex-1 text-sm text-blk-muted">
          Студентов: {db.students.length} · преподавателей: {db.teachers.length}{" "}
          · занятий: {db.lessons.length} · отметок в журнале:{" "}
          {db.attendance.length}
        </div>
        {remote ? null : confirming ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className={secondaryButtonClass}
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={reset}
              className="flex items-center gap-2 rounded-xl border border-[#ff5c8a]/40 px-4 py-2.5 text-sm text-[#ff8fae] transition-colors hover:bg-[#ff5c8a]/10"
            >
              Сбросить всё
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={secondaryButtonClass}
          >
            <RotateCcw className="size-4" />
            Сбросить к исходным
          </button>
        )}
      </div>
    </Card>
  );
}

export function SettingsView() {
  const [tab, setTab] = useState<Section>("profile");
  const [saved, setSaved] = useState<Settings>(initialSettings);
  const [draft, setDraft] = useState<Settings>(initialSettings);
  const [passwords, setPasswords] = useState<Passwords>(emptyPasswords);
  const [passwordErrors, setPasswordErrors] = useState<PasswordErrors>({});
  const [sessions, setSessions] = useState<Session[]>(demoSessions);
  const [saving, setSaving] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const passwordTouched = Object.values(passwords).some(Boolean);
  const dirtySections = new Set(
    tabs.map((t) => t.id).filter((id) => !isEqual(draft[id], saved[id])),
  );
  if (passwordTouched) dirtySections.add("profile");
  const isDirty = dirtySections.size > 0;

  const nameError = !draft.profile.name.trim() ? "Укажите ФИО" : undefined;
  const emailError = !EMAIL_RE.test(draft.profile.email.trim())
    ? "Некорректный email"
    : undefined;
  const platformNameError = !draft.platform.name.trim()
    ? "Укажите название"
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
    if (!passwords.current) errors.current = "Введите текущий пароль";
    if (passwords.next.length < 8) errors.next = "Минимум 8 символов";
    else if (passwords.next === passwords.current)
      errors.next = "Новый пароль совпадает с текущим";
    if (passwords.confirm !== passwords.next)
      errors.confirm = "Пароли не совпадают";
    return errors;
  }

  function handleSave() {
    if (!isDirty || saving) return;

    const errors = validatePasswords();
    setPasswordErrors(errors);

    const profileInvalid =
      Boolean(nameError || emailError) || Object.keys(errors).length > 0;
    if (profileInvalid || platformNameError) {
      setTab(profileInvalid ? "profile" : "platform");
      toast.error("Не удалось сохранить", {
        description: "Проверьте поля, отмеченные ошибками",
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

    saveTimerRef.current = setTimeout(() => {
      setSaved(next);
      setDraft(next);
      setPasswords(emptyPasswords);
      setSaving(false);
      toast.success("Изменения сохранены", {
        description: passwordChanged
          ? "Настройки обновлены, пароль изменен"
          : "Настройки системы обновлены",
      });
    }, 900);
  }

  function handleReset() {
    setDraft(saved);
    setPasswords(emptyPasswords);
    setPasswordErrors({});
  }

  function endSession(session: Session) {
    setSessions((prev) => prev.filter((s) => s.id !== session.id));
    toast.success("Сессия завершена", { description: session.device });
  }

  function endOtherSessions() {
    const count = sessions.filter((s) => !s.current).length;
    setSessions((prev) => prev.filter((s) => s.current));
    toast.success("Остальные сессии завершены", {
      description: `Отключено устройств: ${count}`,
    });
  }

  const strength = passwords.next ? passwordStrength(passwords.next) : null;

  return (
    <main className="flex min-w-0 flex-1 flex-col px-8 py-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
            Настройки системы
          </h1>
          <p className="mt-1 text-sm text-blk-muted">
            Профиль, параметры платформы, уведомления и безопасность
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
              Отменить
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
            {saving ? "Сохранение..." : "Сохранить изменения"}
          </button>
        </div>
      </header>

      <div className="mt-7 grid grid-cols-1 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        {/* Tabs */}
        <nav
          role="tablist"
          aria-label="Разделы настроек"
          aria-orientation="vertical"
          className="flex gap-1 overflow-x-auto rounded-2xl border border-blk-border bg-blk-card p-2 lg:sticky lg:top-7 lg:flex-col"
        >
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                  active
                    ? "bg-[#1f1f24] text-blk-text"
                    : "text-[#c9c9cf] hover:bg-[#17171b] hover:text-blk-text"
                }`}
              >
                <Icon
                  className={`size-4 ${active ? "text-blk-accent" : "text-blk-muted"}`}
                />
                <span className="flex-1">{label}</span>
                {dirtySections.has(id) && (
                  <span
                    title="Есть несохраненные изменения"
                    className="size-1.5 rounded-full bg-blk-accent"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Content */}
        <div className="flex min-w-0 flex-col gap-6" role="tabpanel">
          {tab === "profile" && (
            <>
              <Card
                title="Профиль администратора"
                description="Отображается в шапке и в истории действий"
              >
                <div className="mb-6 flex items-center gap-4">
                  <div className="flex size-16 items-center justify-center rounded-full bg-linear-to-br from-[#f7e1e7] to-[#b98796] text-lg font-semibold text-[#1a1014]">
                    {initials(draft.profile.name)}
                  </div>
                  <div>
                    <div className="font-medium">
                      {draft.profile.name.trim() || "Без имени"}
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-sm text-blk-muted">
                      {draft.profile.email}
                      <span className="rounded-full bg-blk-accent/10 px-2 py-0.5 text-[11px] font-medium text-blk-accent">
                        {draft.profile.role}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Field label="ФИО" error={nameError}>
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
                  <Field label="Роль">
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

              <Card
                title="Смена пароля"
                description="Оставьте поля пустыми, если не хотите менять пароль"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
                    <Field
                      label="Текущий пароль"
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
                  <Field label="Новый пароль" error={passwordErrors.next}>
                    <PasswordInput
                      value={passwords.next}
                      onChange={(v) => updatePassword("next", v)}
                      placeholder="Минимум 8 символов"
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
                                  : "bg-[#26262c]"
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
                    label="Повторите пароль"
                    error={passwordErrors.confirm}
                  >
                    <PasswordInput
                      value={passwords.confirm}
                      onChange={(v) => updatePassword("confirm", v)}
                      placeholder="Повторите новый пароль"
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
                title="Параметры вуза и платформы"
                description="Влияют на расписание, отчеты и шапку писем"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <Field label="Название платформы" error={platformNameError}>
                      <input
                        value={draft.platform.name}
                        onChange={(e) =>
                          update("platform", "name", e.target.value)
                        }
                        className={fieldClass}
                      />
                    </Field>
                  </div>
                  <Field label="Академический год">
                    <select
                      value={draft.platform.year}
                      onChange={(e) =>
                        update("platform", "year", e.target.value)
                      }
                      className={fieldClass}
                    >
                      {ACADEMIC_YEARS.map((y) => (
                        <option key={y}>{y}</option>
                      ))}
                    </select>
                  </Field>
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-[#c9c9cf]">
                      Семестр
                    </span>
                    <div
                      role="radiogroup"
                      aria-label="Семестр"
                      className="grid grid-cols-2 gap-2"
                    >
                      {SEMESTERS.map((s) => {
                        const active = draft.platform.semester === s;
                        return (
                          <button
                            key={s}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => update("platform", "semester", s)}
                            className={`rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                              active
                                ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                                : "border-blk-border bg-[#17171b] text-[#c9c9cf] hover:border-[#34343b] hover:text-blk-text"
                            }`}
                          >
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </Card>
              <DemoDataCard />
            </>
          )}

          {tab === "notifications" && (
            <Card
              title="Уведомления"
              description="Как платформа сообщает вам о событиях"
            >
              <div className="divide-y divide-blk-border">
                <ToggleRow
                  icon={Mail}
                  title="Email-уведомления"
                  description="Итоги импорта, новые студенты и отчеты на admin-почту"
                  checked={draft.notifications.email}
                  onChange={(v) => update("notifications", "email", v)}
                />
                <ToggleRow
                  icon={Volume2}
                  title="Системные звуки"
                  description="Звуковой сигнал при завершении операций и ошибках"
                  checked={draft.notifications.sounds}
                  onChange={(v) => update("notifications", "sounds", v)}
                />
                <ToggleRow
                  icon={BellRing}
                  title="Push-уведомления"
                  description="Всплывающие уведомления в браузере о срочных событиях"
                  checked={draft.notifications.push}
                  onChange={(v) => update("notifications", "push", v)}
                />
              </div>
            </Card>
          )}

          {tab === "security" && (
            <>
              <Card
                title="Двухфакторная аутентификация"
                description="Дополнительная защита входа в админ-панель"
              >
                <div className="flex items-center gap-4">
                  <div
                    className={`flex size-10 shrink-0 items-center justify-center rounded-xl ${
                      draft.security.twoFactor
                        ? "bg-emerald-400/10 text-emerald-300"
                        : "bg-[#1f1f24] text-blk-muted"
                    }`}
                  >
                    <KeyRound className="size-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-medium">
                      2FA через приложение-аутентификатор
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          draft.security.twoFactor
                            ? "bg-emerald-400/10 text-emerald-300"
                            : "bg-[#1f1f24] text-blk-muted"
                        }`}
                      >
                        {draft.security.twoFactor ? "Включена" : "Выключена"}
                      </span>
                    </div>
                    <div className="text-sm text-blk-muted">
                      При входе потребуется 6-значный код из Google
                      Authenticator или аналога
                    </div>
                  </div>
                  <Switch
                    checked={draft.security.twoFactor}
                    onChange={(v) => update("security", "twoFactor", v)}
                    label="Двухфакторная аутентификация"
                  />
                </div>
              </Card>

              <Card
                title="Активные сессии"
                description="Завершение сессии применяется сразу, без сохранения"
              >
                <ul className="divide-y divide-blk-border">
                  {sessions.map((s) => {
                    const Icon = s.icon;
                    return (
                      <li
                        key={s.id}
                        className="flex items-center gap-4 py-3.5 first:pt-0 last:pb-0"
                      >
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#1f1f24] text-[#c9c9cf]">
                          <Icon className="size-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 text-sm font-medium">
                            {s.device}
                            {s.current && (
                              <span className="rounded-full bg-blk-accent/10 px-2 py-0.5 text-[11px] font-medium text-blk-accent">
                                Текущая
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-blk-muted">
                            {s.location} · {s.ip} · {s.lastActive}
                          </div>
                        </div>
                        {!s.current && (
                          <button
                            type="button"
                            onClick={() => endSession(s)}
                            className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-blk-muted transition-colors hover:bg-[#ff5c8a]/10 hover:text-[#ff8fae]"
                          >
                            <LogOut className="size-4" />
                            Завершить
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {sessions.some((s) => !s.current) && (
                  <button
                    type="button"
                    onClick={endOtherSessions}
                    className="mt-5 flex items-center gap-2 rounded-xl border border-[#ff5c8a]/30 px-4 py-2.5 text-sm text-[#ff8fae] transition-colors hover:bg-[#ff5c8a]/10"
                  >
                    <LogOut className="size-4" />
                    Завершить все остальные сессии
                  </button>
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
