"use client";

import { CalendarClock, Wrench, X } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { formatClock, formatShortDate } from "@/lib/data/calendar";
import {
  CHANGE_PASSWORD_PATH,
  MAINTENANCE_EVENT,
  MAINTENANCE_PATH,
  maintenanceOpen,
  MFA_PATH,
  SUSPENDED_PATH,
} from "@/lib/dev/maintenance";
import type { AppStatus } from "@/lib/dev/types";
import { createClient } from "@/lib/supabase/client";
import { bundleLoaded, tr } from "@/lib/i18n";
import { termsGateVisible } from "@/lib/legal/terms";
import { sectionRole } from "@/lib/supabase/home";

/** Экран соглашения — отдельный чанк: нужен один раз на аккаунт. */
const TermsGate = dynamic(
  () => import("@/components/legal/terms-gate").then((m) => m.TermsGate),
  { ssr: false },
);

/** Куда вернуть после технических работ (страница, на которой застал режим). */
export const MAINTENANCE_RETURN_KEY = "blk:maintenance-return";
/** Предупреждение о работах, которое пользователь закрыл (по notice_at). */
const NOTICE_DISMISSED_KEY = "blk:notice-dismissed";
const POLL_MS = 120_000;

const AppStatusContext = createContext<AppStatus | null>(null);

/** app_status() вошедшего; null — демо, не вошёл или ещё не загружено. */
export const useAppStatus = () => useContext(AppStatusContext);

/**
 * app_status() из браузера; null — нет сессии или база недоступна. Без
 * сессии запрос не отправляем: anon функцию вызвать не может (401), а
 * режим обслуживания невошедшим не нужен — вход открыт и в нём.
 */
export async function fetchAppStatus(): Promise<AppStatus | null> {
  const supabase = createClient();
  // getSession() читает сохранённую сессию, без запроса к серверу
  const { data: session } = await supabase.auth.getSession();
  const token = session.session?.access_token;
  if (!token) return null;
  // Вход, событие SIGNED_IN и открытие страницы спрашивали одно и то же
  // подряд — один запрос на ту же сессию за SHARE_MS
  if (shared?.token === token && performance.now() - shared.at < SHARE_MS)
    return shared.status;
  const status = Promise.resolve(supabase.rpc("app_status")).then(
    ({ data, error }) => (error ? null : ((data as AppStatus | null) ?? null)),
  );
  shared = { token, at: performance.now(), status };
  return status;
}

/** Общий ответ app_status() одной сессии (токен меняет вход и 2FA). */
const SHARE_MS = 1500;
let shared: {
  token: string;
  at: number;
  status: Promise<AppStatus | null>;
} | null = null;

function readSession(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Приватный режим — не запоминаем
  }
}

/**
 * Состояние платформы (app_settings): спрашивает app_status() при открытии,
 * возврате во вкладку, входе и раз в 2 минуты. Режим обслуживания включили,
 * а вошедший не разработчик — уводит на /maintenance (proxy делает то же
 * при следующей загрузке; здесь — для уже открытых вкладок и PWA). Учреждение
 * приостановлено — так же на /suspended; вход по временному паролю — сначала
 * /auth/change-password. Показывает предупреждение «плановые работы» и
 * разработчику — что режим включён.
 */
export function AppStatusProvider({
  enabled,
  children,
}: {
  /** Supabase подключён (в демо режима обслуживания нет) */
  enabled: boolean;
  children: ReactNode;
}) {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const pathname = usePathname();

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setStatus(await fetchAppStatus().catch(() => null));
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    // Первый запрос — вне синхронной части эффекта
    const first = setTimeout(() => void refresh(), 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onMaintenance = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(MAINTENANCE_EVENT, onMaintenance);
    const { data } = createClient().auth.onAuthStateChange((event) => {
      if (
        event === "SIGNED_IN" ||
        event === "SIGNED_OUT" ||
        event === "MFA_CHALLENGE_VERIFIED"
      )
        setTimeout(() => void refresh(), 0);
    });
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(MAINTENANCE_EVENT, onMaintenance);
      data.subscription.unsubscribe();
    };
  }, [enabled, refresh]);

  const blockedBy =
    status?.maintenance && !status.developer
      ? MAINTENANCE_PATH
      : status?.suspended
        ? SUSPENDED_PATH
        : null;
  useEffect(() => {
    if (!blockedBy || maintenanceOpen(pathname) || pathname === "/login")
      return;
    writeSession(
      MAINTENANCE_RETURN_KEY,
      window.location.pathname + window.location.search + window.location.hash,
    );
    window.location.replace(blockedBy);
  }, [blockedBy, pathname]);

  // Сессия без кода 2FA, а он нужен — сначала /auth/mfa (база отвечает
  // такой сессии только app_status)
  const needsMfa = status?.mfa_ok === false;
  useEffect(() => {
    if (!needsMfa || blockedBy) return;
    if (pathname.startsWith("/auth/") || pathname === "/login") return;
    window.location.replace(
      `${MFA_PATH}?next=${encodeURIComponent(window.location.pathname + window.location.search + window.location.hash)}`,
    );
  }, [needsMfa, blockedBy, pathname]);

  const mustChangePassword = Boolean(status?.must_change_password);
  useEffect(() => {
    if (!mustChangePassword || blockedBy || needsMfa) return;
    if (pathname.startsWith("/auth/") || pathname === "/login") return;
    window.location.replace(CHANGE_PASSWORD_PATH);
  }, [mustChangePassword, blockedBy, needsMfa, pathname]);

  // Пользовательское соглашение: после 2FA и временного пароля, только в
  // кабинетах ролей учреждения (правила — termsGateVisible)
  // Экран — только со словарём роли: пришли без него (переход без
  // перезагрузки) — RoleGate перезагрузит страницу, а пустой текст не мелькнёт
  const role = sectionRole(pathname);
  const showTerms =
    termsGateVisible(status, pathname) && role !== null && bundleLoaded(role);

  return (
    <AppStatusContext.Provider value={status}>
      {/* Под экраном соглашения кабинет недоступен (фокус, клики, чтение) */}
      <div className="contents" inert={showTerms}>
        {children}
      </div>
      {showTerms && (
        <TermsGate
          onAccepted={(result) =>
            setStatus((s) => (s ? { ...s, ...result } : s))
          }
        />
      )}
      {status && <StatusBanners status={status} pathname={pathname} />}
    </AppStatusContext.Provider>
  );
}

function StatusBanners({
  status,
  pathname,
}: {
  status: AppStatus;
  pathname: string;
}) {
  const [dismissed, setDismissed] = useState(() =>
    readSession(NOTICE_DISMISSED_KEY),
  );
  const devMaintenance =
    status.maintenance && status.developer && pathname !== MAINTENANCE_PATH;
  const notice =
    !status.maintenance &&
    status.notice_at &&
    dismissed !== status.notice_at &&
    pathname !== MAINTENANCE_PATH
      ? status.notice_at
      : null;
  if (!devMaintenance && !notice) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-[60] flex flex-col items-center gap-2 px-4">
      {devMaintenance && (
        <Link
          href="/dev#maintenance"
          className="pointer-events-auto flex items-center gap-2 rounded-full border border-[#ff5c6c]/40 bg-[#1a0f13]/95 px-3.5 py-1.5 text-xs font-medium text-[#ff8a94] shadow-lg shadow-black/40 backdrop-blur"
        >
          <Wrench className="size-3.5" />
          {tr("common.app_status.rezhim_obsluzhivaniya_vklyuchen_polzovat")}
        </Link>
      )}
      {notice && (
        <div
          role="status"
          className="pointer-events-auto flex w-full max-w-md items-start gap-3 rounded-2xl border border-amber-300/30 bg-[#17150f]/95 p-3.5 shadow-lg shadow-black/40 backdrop-blur"
        >
          <CalendarClock className="mt-0.5 size-4 shrink-0 text-amber-300" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-medium text-blk-text">
              {tr("common.app_status.planovye_tehnicheskie_raboty_v", {
                formatShortDate: formatShortDate(notice),
                formatClock: formatClock(notice),
              })}
            </p>
            {status.notice_text && (
              <p className="mt-0.5 text-blk-muted">{status.notice_text}</p>
            )}
          </div>
          <button
            type="button"
            aria-label={tr("common.app_status.skryt")}
            onClick={() => {
              writeSession(NOTICE_DISMISSED_KEY, notice);
              setDismissed(notice);
            }}
            className="-m-1 rounded-lg p-1 text-blk-muted hover:text-blk-text"
          >
            <X className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}
