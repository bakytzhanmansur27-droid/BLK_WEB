"use client";

import {
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  GraduationCap,
  IdCard,
  LoaderCircle,
  LockKeyhole,
  Mail,
  Presentation,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import {
  CURRENT_STUDENT_ID,
  CURRENT_TEACHER_ID,
  pairsLabel,
  SLOTS,
  splitName,
  weekdayIndex,
  type Database,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured, SITE_URL } from "@/lib/supabase/env";
import {
  isPhoneUserAgent,
  roleHome,
  safeNext,
  signedInHome,
} from "@/lib/supabase/home";
import { WelcomeSplash } from "./welcome-splash";

/** Сегодняшние пары, отсортированные по времени. */
function todayLessons(
  db: Database,
  match: (l: Database["lessons"][number]) => boolean,
) {
  const day = weekdayIndex(new Date());
  return db.lessons
    .filter((l) => l.day === day && match(l))
    .sort((a, b) => a.slot - b.slot);
}

/** Кто вошёл: id записей преподавателя/студента (для приветствия). */
type SessionIds = { teacherId: string | null; studentId: string | null };

const DEMO_IDS: SessionIds = {
  teacherId: CURRENT_TEACHER_ID,
  studentId: CURRENT_STUDENT_ID,
};

function studentWelcome(db: Database, ids: SessionIds) {
  const group = db.students.find((s) => s.id === ids.studentId)?.group;
  const first = todayLessons(db, (l) => l.group === group)[0];
  return first
    ? `Добро пожаловать в Blvck.App! Твоя первая пара начинается в ${SLOTS[first.slot].start}.`
    : "Добро пожаловать в Blvck.App! Сегодня пар нет — хорошего дня.";
}

function teacherWelcome(db: Database, ids: SessionIds) {
  const teacher = db.teachers.find((t) => t.id === ids.teacherId);
  const { firstName } = splitName(teacher?.name ?? "");
  const count = todayLessons(db, (l) => l.teacherId === ids.teacherId).length;
  return `С возвращением в Blvck.App, ${firstName}! Желаем продуктивного дня. ${
    count ? `На сегодня у вас ${pairsLabel(count)}.` : "Сегодня пар нет."
  }`;
}

type Mode = "login" | "register";
type Role = "student" | "teacher" | "admin";

type FormValues = {
  name: string;
  identifier: string;
  password: string;
  confirm: string;
};

type Errors = Partial<Record<keyof FormValues, string>>;

const roles: {
  id: Role;
  label: string;
  icon: LucideIcon;
  identifierLabel: string;
  placeholder: string;
  /** Текст приветствия — считается по расписанию в момент входа. */
  welcome: (db: Database, ids: SessionIds) => string;
}[] = [
  {
    id: "student",
    label: "Студент",
    icon: GraduationCap,
    identifierLabel: "Email или ИИН",
    placeholder: "student@blk.edu или 040512345678",
    welcome: studentWelcome,
  },
  {
    id: "teacher",
    label: "Преподаватель",
    icon: Presentation,
    identifierLabel: "Email или логин",
    placeholder: "teacher@blk.edu",
    welcome: teacherWelcome,
  },
  {
    id: "admin",
    label: "Админ",
    icon: ShieldCheck,
    identifierLabel: "Логин или email",
    placeholder: "admin",
    welcome: () =>
      "Успешный вход в панель управления Blvck.App. Все системы работают штатно.",
  },
];

/** Сколько показываем приветствие перед переходом в панель. */
const SPLASH_MS = 2500;

const modes: { id: Mode; label: string }[] = [
  { id: "login", label: "Вход" },
  { id: "register", label: "Регистрация" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGIN_RE = /^[a-z0-9._-]{3,}$/i;

const emptyForm: FormValues = {
  name: "",
  identifier: "",
  password: "",
  confirm: "",
};

function identifierIcon(value: string): LucideIcon {
  if (/^\d+$/.test(value)) return IdCard;
  if (value.includes("@")) return Mail;
  return AtSign;
}

function validateIdentifier(value: string, role: Role): string | undefined {
  const v = value.trim();
  if (!v) return "Заполните поле";
  if (/^\d+$/.test(v)) {
    if (role !== "student") return "Вход по ИИН доступен только студентам";
    return v.length === 12 ? undefined : "ИИН должен содержать 12 цифр";
  }
  if (v.includes("@"))
    return EMAIL_RE.test(v) ? undefined : "Некорректный email";
  if (role === "student") return "Введите email или ИИН (12 цифр)";
  return LOGIN_RE.test(v)
    ? undefined
    : "Логин: от 3 символов, латиница и цифры";
}

const inputClass =
  "w-full rounded-xl border border-zinc-800/80 bg-[#0f0f12]/80 py-3 pr-3.5 pl-10 text-sm text-blk-text outline-none transition placeholder:text-[#5c5c66] focus:border-blk-accent/70 focus:ring-4 focus:ring-blk-accent/10";

function InputField({
  label,
  icon: Icon,
  error,
  trailing,
  aside,
  ...inputProps
}: {
  label: string;
  icon: LucideIcon;
  error?: string;
  trailing?: ReactNode;
  aside?: ReactNode;
} & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between text-xs font-medium text-[#c9c9cf]">
        {label}
        {aside}
      </span>
      <span className="relative">
        <Icon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-blk-muted" />
        <input
          {...inputProps}
          aria-invalid={Boolean(error)}
          className={`${inputClass} ${trailing ? "pr-11" : ""} ${
            error
              ? "border-[#ff5c8a]/60 focus:border-[#ff5c8a]/70 focus:ring-[#ff5c8a]/10"
              : ""
          }`}
        />
        {trailing}
      </span>
      {error && <span className="text-xs text-[#ff5c8a]">{error}</span>}
    </label>
  );
}

function PasswordToggle({
  visible,
  onToggle,
}: {
  visible: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-blk-muted transition-colors hover:text-blk-text"
    >
      {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );
}

/** Страница, с которой отправили на вход (?next=…), например /m/attend. */
/** Вход с телефона — студента ведём в мобильную версию. */
function isPhone() {
  return isPhoneUserAgent(navigator.userAgent);
}

function returnTo() {
  return safeNext(new URLSearchParams(window.location.search).get("next"));
}

export function AuthCard() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("login");
  const [role, setRole] = useState<Role>("admin");
  const [values, setValues] = useState<FormValues>(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const db = useDatabase();
  const api = useDataApi();
  /** Приветствие; null — экран не показан. Роль — фактическая, из профиля. */
  const [splash, setSplash] = useState<{ role: Role; message: string } | null>(
    null,
  );
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  /** Пользователь уже начал вход — проверка «уже вошли» больше не нужна. */
  const signInStartedRef = useRef(false);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  // Уже вошли — в свой кабинет. Обычно это делает proxy, а здесь — для
  // страницы из кеша роутера (например, «Назад» после входа).
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    void signedInHome(createClient(), isPhone()).then((home) => {
      if (active && home && !signInStartedRef.current)
        router.replace(returnTo() ?? home);
    });
    return () => {
      active = false;
    };
  }, [router]);

  const roleMeta = roles.find((r) => r.id === role)!;
  const isLogin = mode === "login";
  /** С Supabase вход настоящий (email + пароль), без него — демо. */
  const remote = isSupabaseConfigured;
  const IdentifierIcon = identifierIcon(values.identifier.trim());

  function update(key: keyof FormValues, value: string) {
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function switchMode(next: Mode) {
    setMode(next);
    setErrors({});
    setValues((prev) => ({ ...emptyForm, identifier: prev.identifier }));
  }

  function switchRole(next: Role) {
    setRole(next);
    setErrors((prev) => ({ ...prev, identifier: undefined }));
  }

  function validate(): Errors {
    const next: Errors = {};
    const idError = validateIdentifier(values.identifier, role);
    if (idError) next.identifier = idError;

    if (isLogin) {
      if (values.password.length < 6) next.password = "Минимум 6 символов";
    } else {
      if (values.name.trim().split(/\s+/).length < 2)
        next.name = "Укажите фамилию и имя";
      if (values.password.length < 8) next.password = "Минимум 8 символов";
      if (values.confirm !== values.password)
        next.confirm = "Пароли не совпадают";
    }
    return next;
  }

  function showWelcome(as: Role, snapshot: Database, ids: SessionIds) {
    const meta = roles.find((r) => r.id === as)!;
    setSplash({ role: as, message: meta.welcome(snapshot, ids) });
    timersRef.current.push(
      setTimeout(
        () => router.push(returnTo() ?? roleHome(as, isPhone())),
        SPLASH_MS,
      ),
    );
  }

  /**
   * Вход через Supabase: Auth → роль из profiles → привязанная запись
   * преподавателя/студента → данные → приветствие и кабинет своей роли.
   */
  async function signInRemote(email: string) {
    signInStartedRef.current = true;
    setSubmitting(true);
    const supabase = createClient();
    const fail = async (title: string, description: string) => {
      await supabase.auth.signOut();
      setSubmitting(false);
      toast.error(title, { description });
    };

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password: values.password,
    });
    if (error || !data.user) {
      setSubmitting(false);
      if (error?.code === "invalid_credentials")
        setErrors({ password: "Неверный email или пароль" });
      else if (error?.code === "email_not_confirmed")
        setErrors({ identifier: "Email не подтверждён — проверьте почту" });
      else
        toast.error("Не удалось войти", {
          description: error?.message ?? "Попробуйте ещё раз",
        });
      return;
    }

    const uid = data.user.id;
    const [{ data: profile }, { data: teacher }, { data: student }] =
      await Promise.all([
        supabase.from("profiles").select("role").eq("id", uid).maybeSingle(),
        supabase
          .from("teachers")
          .select("id")
          .eq("profile_id", uid)
          .maybeSingle(),
        supabase
          .from("students")
          .select("id")
          .eq("profile_id", uid)
          .maybeSingle(),
      ]);
    const actual = (profile?.role ?? "student") as Role;
    const ids: SessionIds = {
      teacherId: teacher?.id ?? null,
      studentId: student?.id ?? null,
    };
    if (actual === "teacher" && !ids.teacherId)
      return fail(
        "Учётная запись не привязана к преподавателю",
        "Email должен совпадать с указанным в карточке преподавателя",
      );
    if (actual === "student" && !ids.studentId)
      return fail(
        "Учётная запись не привязана к студенту",
        "Email должен совпадать с указанным в карточке студента",
      );

    // Кабинет выбираем по фактической роли, а не по вкладке формы
    if (actual !== role)
      toast(
        `Вы вошли как ${roles.find((r) => r.id === actual)!.label.toLowerCase()}`,
      );
    try {
      await api.reload();
    } catch {
      // Кабинет сам покажет ошибку загрузки с кнопкой «Повторить»
    }
    showWelcome(actual, api.getSnapshot(), ids);
  }

  /** Регистрация через Supabase: письмо с подтверждением, привязка — по email. */
  async function signUpRemote(email: string) {
    setSubmitting(true);
    const { data, error } = await createClient().auth.signUp({
      email,
      password: values.password,
      options: {
        data: { full_name: values.name.trim().replace(/\s+/g, " ") },
        emailRedirectTo: `${SITE_URL}/login`,
      },
    });
    setSubmitting(false);
    if (error) {
      toast.error("Не удалось зарегистрироваться", {
        description: error.message,
      });
      return;
    }
    if (!data.session) {
      toast.success("Подтвердите email", {
        description: `Письмо со ссылкой отправлено на ${email}. После подтверждения учётная запись привяжется к карточке с этим email.`,
      });
      switchMode("login");
      return;
    }
    await signInRemote(email);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const next = validate();
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    if (remote) {
      const email = values.identifier.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) {
        setErrors({ identifier: "Для входа укажите email" });
        return;
      }
      if (isLogin) void signInRemote(email);
      else if (role === "admin")
        toast.error("Регистрация администраторов закрыта", {
          description: "Учётную запись администратора создают в Supabase",
        });
      else void signUpRemote(email);
      return;
    }

    setSubmitting(true);
    // Демо: имитация запроса к API авторизации → приветствие → переход в панель
    timersRef.current.push(
      setTimeout(() => showWelcome(role, db, DEMO_IDS), 700),
    );
  }

  function handleForgotPassword() {
    const idError = validateIdentifier(values.identifier, role);
    if (idError) {
      setErrors((prev) => ({
        ...prev,
        identifier: `Укажите ${roleMeta.identifierLabel.toLowerCase()}, чтобы восстановить пароль`,
      }));
      return;
    }
    toast.success("Инструкция отправлена", {
      description: `Ссылка для сброса пароля отправлена на ${values.identifier.trim()}`,
    });
  }

  return (
    <>
      <div className="w-full max-w-[440px] rounded-3xl border border-zinc-800/50 bg-blk-card/70 p-7 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl sm:p-8">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            {isLogin ? "С возвращением" : "Создайте аккаунт"}
          </h1>
          <p className="mt-1.5 text-sm text-blk-muted">
            {isLogin
              ? "Войдите, чтобы продолжить работу в Blvck.App"
              : "Регистрация займёт меньше минуты"}
          </p>
        </div>

        {/* Mode tabs */}
        <div
          role="tablist"
          aria-label="Вход или регистрация"
          className="relative mt-6 grid grid-cols-2 rounded-xl border border-zinc-800/60 bg-[#0f0f12]/80 p-1"
        >
          <span
            aria-hidden
            className={`absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-blk-accent shadow-[0_6px_20px_-8px_rgba(226,168,184,0.8)] transition-transform duration-300 ease-out ${
              isLogin ? "translate-x-0" : "translate-x-full"
            }`}
          />
          {modes.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={mode === m.id}
              onClick={() => switchMode(m.id)}
              className={`relative z-10 rounded-lg py-2 text-sm font-medium transition-colors ${
                mode === m.id
                  ? "text-[#1a1014]"
                  : "text-blk-muted hover:text-blk-text"
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Role selector */}
        <div className="mt-5">
          <span className="text-xs font-medium text-[#c9c9cf]">Роль</span>
          <div
            role="radiogroup"
            aria-label="Роль"
            className="mt-1.5 grid grid-cols-3 gap-1.5"
          >
            {roles.map(({ id, label, icon: Icon }) => {
              const active = role === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => switchRole(id)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs transition-colors ${
                    active
                      ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                      : "border-zinc-800/60 text-blk-muted hover:border-zinc-700 hover:text-blk-text"
                  }`}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="mt-5 flex flex-col gap-4"
        >
          {!isLogin && (
            <InputField
              label="ФИО"
              icon={UserRound}
              error={errors.name}
              value={values.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="Фамилия Имя"
              autoComplete="name"
            />
          )}

          <InputField
            label={roleMeta.identifierLabel}
            icon={IdentifierIcon}
            error={errors.identifier}
            value={values.identifier}
            onChange={(e) => update("identifier", e.target.value)}
            placeholder={roleMeta.placeholder}
            autoComplete="username"
            autoFocus
          />

          <InputField
            label="Пароль"
            icon={LockKeyhole}
            error={errors.password}
            type={showPassword ? "text" : "password"}
            value={values.password}
            onChange={(e) => update("password", e.target.value)}
            placeholder={isLogin ? "••••••••" : "Минимум 8 символов"}
            autoComplete={isLogin ? "current-password" : "new-password"}
            trailing={
              <PasswordToggle
                visible={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
              />
            }
          />

          {!isLogin && (
            <InputField
              label="Повторите пароль"
              icon={LockKeyhole}
              error={errors.confirm}
              type={showPassword ? "text" : "password"}
              value={values.confirm}
              onChange={(e) => update("confirm", e.target.value)}
              placeholder="Повторите пароль"
              autoComplete="new-password"
            />
          )}

          {isLogin && (
            <div className="flex items-center justify-between text-sm">
              <label className="flex cursor-pointer items-center gap-2 text-[#c9c9cf] select-none">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(e) => setRemember(e.target.checked)}
                  className="size-4 cursor-pointer accent-blk-accent"
                />
                Запомнить меня
              </label>
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-blk-accent/90 transition-colors hover:text-blk-accent hover:underline"
              >
                Забыли пароль?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="group mt-1 flex items-center justify-center gap-2 rounded-xl bg-blk-accent py-3 text-sm font-semibold text-[#1a1014] shadow-[0_10px_30px_-10px_rgba(226,168,184,0.8)] transition hover:bg-[#ecbac8] disabled:cursor-wait disabled:opacity-80"
          >
            {submitting ? (
              <>
                <LoaderCircle className="size-4 animate-spin" />
                {isLogin ? "Выполняем вход..." : "Создаём аккаунт..."}
              </>
            ) : (
              <>
                {isLogin ? "Войти в систему" : "Создать аккаунт"}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-blk-muted">
          {isLogin ? "Нет аккаунта? " : "Уже есть аккаунт? "}
          <button
            type="button"
            onClick={() => switchMode(isLogin ? "register" : "login")}
            className="font-medium text-blk-accent/90 transition-colors hover:text-blk-accent"
          >
            {isLogin ? "Зарегистрируйтесь" : "Войдите"}
          </button>
        </p>

        <p className="mt-4 rounded-lg border border-dashed border-zinc-800/80 px-3 py-2 text-center text-[11px] text-[#6b6b74]">
          {remote
            ? "Вход через Supabase: email и пароль учётной записи"
            : "Демо-режим: подойдут любые корректные данные"}
        </p>
      </div>

      {/* Вне карточки: её backdrop-blur стал бы containing block для fixed-оверлея */}
      {splash && (
        <WelcomeSplash
          roleLabel={roles.find((r) => r.id === splash.role)!.label}
          icon={roles.find((r) => r.id === splash.role)!.icon}
          message={splash.message}
          durationMs={SPLASH_MS}
        />
      )}
    </>
  );
}
