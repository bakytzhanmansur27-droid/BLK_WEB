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
  slots,
  splitName,
  weekdayIndex,
  type Database,
} from "@/lib/data";
import { fetchAppStatus } from "@/components/app-status";
import {
  useDataApi,
  useDataStatusSource,
  useDatabase,
} from "@/lib/data/provider";
import type { LoginResponse } from "@/lib/auth/login";
import { requestPasswordReset } from "@/lib/auth/reset";
import {
  CAPTCHA_ERROR,
  captchaToken,
  prefetchCaptchaToken,
  preloadTurnstile,
} from "@/lib/auth/turnstile";
import {
  CHANGE_PASSWORD_PATH,
  MAINTENANCE_PATH,
  MFA_PATH,
  SUSPENDED_PATH,
} from "@/lib/dev/maintenance";
import {
  perfHeaders,
  perfMark,
  perfServer,
  perfStart,
} from "@/lib/perf/login-perf";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import {
  DEVELOPER_HOME,
  isPhoneUserAgent,
  roleHome,
  safeNext,
  signedInHome,
  type Role,
} from "@/lib/supabase/home";
import { WelcomeSplash } from "./welcome-splash";
import { loadBundle, locale, tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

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
    ? tr("auth.auth_card.dobro_pozhalovat_v_blvck_app", { start: slots()[first.slot].start })
    : tr("auth.auth_card.dobro_pozhalovat_v_blvck_app_2");
}

function teacherWelcome(db: Database, ids: SessionIds) {
  const teacher = db.teachers.find((t) => t.id === ids.teacherId);
  const { firstName } = splitName(teacher?.name ?? "");
  const count = todayLessons(db, (l) => l.teacherId === ids.teacherId).length;
  return tr("auth.auth_card.s_vozvrascheniem_v_blvck_app", { firstName, value: count ? tr("auth.auth_card.na_segodnya_u_vas", { pairsLabel: pairsLabel(count) }) : tr("auth.auth_card.segodnya_par_net") });
}

type FormValues = {
  identifier: string;
  password: string;
};

type Errors = Partial<Record<keyof FormValues, string>>;

/** Приветствие после входа — по фактической роли аккаунта (не выбирается в форме). */
const ROLE_META: Record<
  Role,
  {
    label: string;
    icon: LucideIcon;
    /** Текст приветствия — считается по расписанию в момент входа. */
    welcome: (db: Database, ids: SessionIds) => string;
  }
> = lazyMap(() => ({
  student: { label: tr("auth.auth_card.student"), icon: GraduationCap, welcome: studentWelcome },
  teacher: {
    label: valueLabel("Преподаватель"),
    icon: Presentation,
    welcome: teacherWelcome,
  },
  admin: {
    label: tr("auth.auth_card.admin"),
    icon: ShieldCheck,
    welcome: () =>
      tr("auth.auth_card.uspeshnyy_vhod_v_panel_upravleniya"),
  },
}));

/**
 * Демо (без Supabase): кабинет — по введённым данным, как роль аккаунта в
 * базе: ИИН или email студента из демо-данных — студент, email
 * преподавателя — преподаватель, остальное — админ.
 */
function demoRole(db: Database, identifier: string): Role {
  const v = identifier.trim().toLowerCase();
  if (/^\d{12}$/.test(v)) return "student";
  if (db.students.some((s) => s.email.toLowerCase() === v)) return "student";
  if (db.teachers.some((t) => t.email.toLowerCase() === v)) return "teacher";
  return "admin";
}

/**
 * Сколько показываем приветствие перед переходом в панель. Данные к этому
 * моменту уже загружены, а страница кабинета — у роутера (prefetch); было
 * 2,5 с — больше, чем весь остальной вход.
 */
const SPLASH_MS = 800;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOGIN_RE = /^[a-z0-9._-]{3,}$/i;

const emptyForm: FormValues = {
  identifier: "",
  password: "",
};

function identifierIcon(value: string): LucideIcon {
  if (/^\d+$/.test(value)) return IdCard;
  if (value.includes("@")) return Mail;
  return AtSign;
}

function validateIdentifier(value: string): string | undefined {
  const v = value.trim();
  if (!v) return tr("auth.auth_card.zapolnite_pole");
  if (/^\d+$/.test(v))
    return v.length === 12 ? undefined : tr("auth.auth_card.iin_dolzhen_soderzhat_12_cifr");
  if (v.includes("@"))
    return EMAIL_RE.test(v) ? undefined : tr("auth.auth_card.nekorrektnyy_email");
  return LOGIN_RE.test(v)
    ? undefined
    : tr("auth.auth_card.login_ot_3_simvolov_latinica");
}

const inputClass =
  "w-full rounded-xl border border-zinc-800/80 bg-(--blk-surface-deep)/80 py-3 pr-3.5 pl-10 text-sm text-blk-text outline-none transition placeholder:text-[#5c5c66] focus:border-blk-accent/70 focus:ring-4 focus:ring-blk-accent/10";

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
      {error && (
        <span data-selectable className="text-xs text-[#ff5c8a]">
          {error}
        </span>
      )}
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
      aria-label={visible ? tr("auth.accept_invite.skryt_parol") : tr("auth.accept_invite.pokazat_parol")}
      className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-blk-muted transition-colors hover:text-blk-text"
    >
      {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
    </button>
  );
}

/** Роль и привязанные записи аккаунта — если загрузка данных не удалась. */
async function accountOf(
  supabase: ReturnType<typeof createClient>,
  uid: string,
): Promise<{
  role: Role | "developer";
  teacherId: string | null;
  studentId: string | null;
}> {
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
  return {
    role: (profile?.role ?? "student") as Role,
    teacherId: teacher?.id ?? null,
    studentId: student?.id ?? null,
  };
}

/** Вход с телефона — студента ведём в мобильную версию. */
function isPhone() {
  return isPhoneUserAgent(navigator.userAgent);
}

/** Страница, с которой отправили на вход (?next=…), например /m/attend. */
function returnTo() {
  return safeNext(new URLSearchParams(window.location.search).get("next"));
}

export function AuthCard() {
  const router = useRouter();
  const [values, setValues] = useState<FormValues>(emptyForm);
  const [errors, setErrors] = useState<Errors>({});
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [resetting, setResetting] = useState(false);
  const db = useDatabase();
  const api = useDataApi();
  const dataStatus = useDataStatusSource();
  /** Приветствие; null — экран не показан. Роль — фактическая, из профиля. */
  const [splash, setSplash] = useState<{ role: Role; message: string } | null>(
    null,
  );
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const localeChanged = useRef(false);

  // Первому экрану хватает малого словаря; остальное — редкие сообщения —
  // после загрузки страницы, не отнимая канал у первого экрана
  useEffect(() => {
    const load = () => void loadBundle("base");
    if (document.readyState === "complete") load();
    else window.addEventListener("load", load, { once: true });
    return () => window.removeEventListener("load", load);
  }, []);
  /** Пользователь уже начал вход — проверка «уже вошли» больше не нужна. */
  const signInStartedRef = useRef(false);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  // Turnstile (если задан ключ) — заранее, чтобы «Войти» не ждало загрузки
  useEffect(() => {
    if (isSupabaseConfigured) preloadTurnstile();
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

  /** С Supabase вход настоящий (email + пароль), без него — демо. */
  const remote = isSupabaseConfigured;
  const IdentifierIcon = identifierIcon(values.identifier.trim());

  function update(key: keyof FormValues, value: string) {
    // Токен CAPTCHA — впрок, пока вводят данные (вход его не ждёт)
    if (remote) prefetchCaptchaToken("login");
    setValues((prev) => ({ ...prev, [key]: value }));
    if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
  }

  function validate(): Errors {
    const next: Errors = {};
    const idError = validateIdentifier(values.identifier);
    if (idError) next.identifier = idError;

    if (!values.password) next.password = tr("auth.auth_card.vvedite_parol");
    return next;
  }

  function showWelcome(as: Role, snapshot: Database, ids: SessionIds) {
    setSplash({ role: as, message: ROLE_META[as].welcome(snapshot, ids) });
    perfMark("splash");
    // Словарь роли — до перехода; другой язык профиля — только с документом
    const dictionary = loadBundle(as);
    const target = returnTo() ?? roleHome(as, isPhone());
    timersRef.current.push(
      setTimeout(() => {
        if (localeChanged.current) window.location.assign(target);
        else void dictionary.then(() => router.push(target));
      }, SPLASH_MS),
    );
  }

  /**
   * Вход через Supabase: Auth → роль из profiles → привязанная запись
   * преподавателя/студента → данные → приветствие и кабинет своей роли.
   */
  async function signInRemote(email: string) {
    signInStartedRef.current = true;
    perfStart();
    setSubmitting(true);
    const supabase = createClient();
    const fail = async (title: string, description: string) => {
      // local — не выкидывать этот аккаунт на других устройствах
      await supabase.auth.signOut({ scope: "local" });
      setSubmitting(false);
      toast.error(title, { description });
    };

    // Невидимая CAPTCHA (без ключа сайта — undefined): токен одноразовый,
    // поэтому берём свежий на каждую попытку
    let captcha: string | undefined;
    try {
      captcha = await captchaToken("login");
      perfMark("captcha");
    } catch {
      setSubmitting(false);
      toast.error(tr("auth.auth_card.ne_udalos_voyti"), { description: CAPTCHA_ERROR() });
      return;
    }

    // Пароль проверяет сервер (лимит попыток по IP и email), сессию ставим здесь
    let result: LoginResponse | null = null;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...perfHeaders() },
        body: JSON.stringify({
          email,
          password: values.password,
          captchaToken: captcha,
        }),
      });
      result = (await res.json().catch(() => null)) as LoginResponse | null;
      perfServer(res.headers.get("server-timing"));
      perfMark("clickToResponse");
    } catch {
      result = null;
    }
    if (!result || "error" in result) {
      setSubmitting(false);
      if (result?.code === "invalid_credentials" || result?.code === "invalid")
        setErrors({ password: tr("common.route.nevernyy_email_ili_parol") });
      else if (result?.code === "email_not_confirmed")
        setErrors({ identifier: result.error });
      else
        toast.error(tr("auth.auth_card.ne_udalos_voyti"), {
          description: result?.error ?? tr("auth.auth_card.net_soedineniya_poprobuyte_esche_raz"),
        });
      return;
    }
    const { data, error } = await supabase.auth.setSession(result);
    localeChanged.current = !!result.locale && result.locale !== locale();
    perfMark("setSession");
    if (error || !data.user) {
      setSubmitting(false);
      toast.error(tr("auth.auth_card.ne_udalos_voyti"), { description: tr("auth.auth_card.poprobuyte_esche_raz") });
      return;
    }

    // Сразу и параллельно: данные кабинета и состояние платформы. Раньше шли
    // подряд — app_status, профиль, затем снимок (и ещё раз — по SIGNED_IN).
    // reload() — до первого await: загрузка по событию SIGNED_IN увидит
    // идущую и не задвоится. Студенту и преподавателю снимок просится сразу.
    // Админу и разработчику 2FA обязательна: их сессия без кода базе закрыта
    const role = result.role ?? null;
    const reload = () => api.reload({ role }).catch(() => undefined);
    // Роли нет (база не ответила — обычно аккаунту нужна 2FA) — сначала
    // app_status, загрузка — после проверок
    const early = role === "student" || role === "teacher" ? reload() : null;

    // Технические работы: войти может только разработчик, остальным — заглушка
    // (сессия остаётся — после работ кабинет откроется сам)
    const status = await fetchAppStatus().catch(() => null);
    perfMark("status");
    if (status?.maintenance && !status.developer) {
      window.location.replace(MAINTENANCE_PATH);
      return;
    }
    // Учреждение приостановлено — заглушка «Доступ приостановлен»
    if (status?.suspended) {
      window.location.replace(SUSPENDED_PATH);
      return;
    }
    // 2FA: админ и разработчик — всегда, остальные — если подключили
    if (status && !status.mfa_ok) {
      const next = returnTo();
      window.location.replace(
        next ? `${MFA_PATH}?next=${encodeURIComponent(next)}` : MFA_PATH,
      );
      return;
    }
    // Временный пароль (аккаунт создан в панели) — сначала сменить
    if (status?.must_change_password) {
      window.location.replace(CHANGE_PASSWORD_PATH);
      return;
    }
    // Разработчик платформы — вне учреждения, только панель /dev
    if (status?.developer) {
      window.location.replace(DEVELOPER_HOME);
      return;
    }

    // Кабинет готовим, пока идёт загрузка: страница уже будет у роутера
    if (role === "student" || role === "teacher" || role === "admin")
      router.prefetch(returnTo() ?? roleHome(role, isPhone()));

    await (early ?? reload());
    // Кто вошёл — из загрузки данных (профиль и привязки — тем же кругом);
    // загрузка не удалась — отдельными запросами, как раньше
    const loaded = dataStatus.getStatus();
    const account =
      loaded.state === "ready" && loaded.user?.id === data.user.id
        ? loaded.user
        : await accountOf(supabase, data.user.id);
    // Кабинет — по роли аккаунта в базе (в форме роль не выбирается)
    const actual = account.role as Role;
    const ids: SessionIds = {
      teacherId: account.teacherId,
      studentId: account.studentId,
    };
    if (actual === "teacher" && !ids.teacherId)
      return fail(
        tr("auth.auth_card.uchetnaya_zapis_ne_privyazana_k"),
        tr("auth.auth_card.email_dolzhen_sovpadat_s_ukazannym"),
      );
    if (actual === "student" && !ids.studentId)
      return fail(
        tr("auth.auth_card.uchetnaya_zapis_ne_privyazana_k_2"),
        tr("auth.auth_card.email_dolzhen_sovpadat_s_ukazannym_2"),
      );

    // Загрузка не удалась — кабинет сам покажет ошибку с кнопкой «Повторить»
    perfMark("loaded");
    showWelcome(actual, api.getSnapshot(), ids);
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
        setErrors({ identifier: tr("auth.auth_card.dlya_vhoda_ukazhite_email") });
        return;
      }
      void signInRemote(email);
      return;
    }

    setSubmitting(true);
    // Демо: имитация запроса к API авторизации → приветствие → переход в панель
    timersRef.current.push(
      setTimeout(
        () => showWelcome(demoRole(db, values.identifier), db, DEMO_IDS),
        700,
      ),
    );
  }

  /**
   * «Забыли пароль?»: письмо со ссылкой на /auth/confirm → /auth/accept, там задаётся новый
   * пароль. Ответ одинаковый, есть такой email или нет (не раскрываем базу).
   */
  async function handleForgotPassword() {
    const email = values.identifier.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) {
      setErrors((prev) => ({
        ...prev,
        identifier: tr("auth.auth_card.ukazhite_email_chtoby_vosstanovit_parol"),
      }));
      return;
    }
    if (remote) {
      setResetting(true);
      // Ответ не должен раскрывать, есть ли такой email: подробности — нет
      const error = await requestPasswordReset(email);
      setResetting(false);
      if (error) {
        toast.error(tr("auth.auth_card.pismo_ne_otpravleno"), { description: error });
        return;
      }
    }
    toast.success(tr("auth.email_link_error.proverte_pochtu"), {
      description: tr("auth.auth_card.esli_zaregistrirovan_na_nego_pridet", { email }),
    });
  }

  return (
    <>
      <div className="w-full max-w-[440px] rounded-3xl border border-zinc-800/50 bg-blk-card/70 p-7 shadow-[0_30px_80px_-30px_rgba(0,0,0,0.9),inset_0_1px_0_rgba(255,255,255,0.04)] backdrop-blur-xl sm:p-8">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">
            {tr("auth.auth_card.s_vozvrascheniem")}
          </h1>
          <p className="mt-1.5 text-sm text-blk-muted">
            {tr("auth.auth_card.voydite_chtoby_prodolzhit_rabotu_v")}
          </p>
        </div>

        {/* Одна форма для всех: кабинет выбирается по роли аккаунта после входа */}
        <form
          onSubmit={handleSubmit}
          onFocus={() => remote && prefetchCaptchaToken("login")}
          noValidate
          className="mt-6 flex flex-col gap-4"
        >
          <InputField
            label={tr("auth.auth_card.login_ili_email")}
            icon={IdentifierIcon}
            error={errors.identifier}
            value={values.identifier}
            onChange={(e) => update("identifier", e.target.value)}
            placeholder={tr("auth.auth_card.login_ili_email")}
            // name/id + autocomplete — iOS/Android предлагают сохранённый пароль
            id="username"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
          />

          <InputField
            label={tr("auth.auth_card.parol")}
            icon={LockKeyhole}
            error={errors.password}
            type={showPassword ? "text" : "password"}
            value={values.password}
            onChange={(e) => update("password", e.target.value)}
            placeholder="••••••••"
            id="password"
            name="password"
            autoComplete="current-password"
            trailing={
              <PasswordToggle
                visible={showPassword}
                onToggle={() => setShowPassword((v) => !v)}
              />
            }
          />

          <div className="flex items-center justify-between text-sm">
            <label className="flex cursor-pointer items-center gap-2 text-[#c9c9cf] select-none">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="size-4 cursor-pointer accent-blk-accent"
              />
              {tr("auth.auth_card.zapomnit_menya")}
            </label>
            <button
              type="button"
              onClick={() => void handleForgotPassword()}
              disabled={resetting}
              className="flex items-center gap-1.5 text-blk-accent/90 transition-colors hover:text-blk-accent hover:underline disabled:opacity-60"
            >
              {resetting && <LoaderCircle className="size-3.5 animate-spin" />}
              {tr("auth.auth_card.zabyli_parol")}
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="group mt-1 flex items-center justify-center gap-2 rounded-xl bg-blk-accent py-3 text-sm font-semibold text-[#1a1014] shadow-[0_10px_30px_-10px_color-mix(in_srgb,var(--color-blk-accent)_80%,transparent)] transition hover:bg-(--blk-accent-hover) disabled:cursor-wait disabled:opacity-80"
          >
            {submitting ? (
              <>
                <LoaderCircle className="size-4 animate-spin" />
                {tr("auth.auth_card.vypolnyaem_vhod")}
              </>
            ) : (
              <>
                {tr("auth.auth_card.voyti_v_sistemu")}
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </>
            )}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-blk-muted">
          {tr("auth.auth_card.net_akkaunta_ego_sozdaet_administrator")}
        </p>

        {!remote && (
          <p className="mt-4 rounded-lg border border-dashed border-zinc-800/80 px-3 py-2 text-center text-[11px] text-[#6b6b74]">
            {tr("auth.auth_card.demo_rezhim_email_studenta_ili")}
          </p>
        )}
      </div>

      {/* Вне карточки: её backdrop-blur стал бы containing block для fixed-оверлея */}
      {splash && (
        <WelcomeSplash
          roleLabel={ROLE_META[splash.role].label}
          icon={ROLE_META[splash.role].icon}
          message={splash.message}
          durationMs={SPLASH_MS}
        />
      )}
    </>
  );
}
