import { tr } from "@/lib/i18n";

/**
 * Cloudflare Turnstile (невидимая CAPTCHA) перед запросами Supabase Auth,
 * которые она защищает: вход (/api/auth/login), проверка текущего пароля
 * при смене (/api/auth/password), «Забыли пароль?» (resetPasswordForEmail).
 * Токен проверяет сам Supabase (Authentication → Attack Protection), мы его
 * только передаём как captchaToken; он одноразовый и живёт 5 мин — поэтому
 * каждый запрос получает свой: новый или взятый впрок, пока пользователь
 * вводил данные (prefetchCaptchaToken), не старше 4 мин.
 *
 * Без NEXT_PUBLIC_TURNSTILE_SITE_KEY — captchaToken() отдаёт undefined и
 * всё работает как раньше (Supabase без CAPTCHA токен не спрашивает).
 */

export const TURNSTILE_ORIGIN = "https://challenges.cloudflare.com";
const TURNSTILE_SCRIPT = `${TURNSTILE_ORIGIN}/turnstile/v0/api.js?render=explicit`;
/** Невидимый режим отвечает за 1–2 с; запас — на «Managed» с галочкой. */
const TOKEN_TIMEOUT_MS = 60_000;

export const CAPTCHA_ERROR = () => tr("common.auth_turnstile.ne_udalos_proyti_proverku_bezopasnosti");

/**
 * Supabase требует CAPTCHA, а ключа сайта нет — токена не будет ни у одной
 * попытки, обновление страницы не поможет (`captchaNotConfigured()`).
 */
export const CAPTCHA_SETUP_ERROR = () => tr("common.auth_turnstile.vhod_vremenno_nedostupen_ne_nastroena");

/** Для лога сервера: что не так и где чинить (без значений ключей). */
export const CAPTCHA_SETUP_LOG = () => "Supabase требует CAPTCHA (Authentication → Attack Protection), а NEXT_PUBLIC_TURNSTILE_SITE_KEY не задан — задайте ключ сайта Turnstile (и хост в виджете Cloudflare) или выключите CAPTCHA в Supabase";

/** Публичный ключ сайта; читается при вызове (тесты CSP меняют env). */
export function turnstileSiteKey() {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
}

/** Для аналитики Cloudflare: [a-z0-9_-], до 32 символов. */
export type TurnstileAction = "login" | "password" | "reset";

export class CaptchaError extends Error {
  constructor() {
    super(CAPTCHA_ERROR());
    this.name = "CaptchaError";
  }
}

type TurnstileApi = {
  render(el: HTMLElement, options: Record<string, unknown>): string | undefined;
  remove(id: string): void;
};

let loading: Promise<TurnstileApi> | null = null;

/** api.js грузится один раз, нашим же скриптом — CSP strict-dynamic его пускает. */
function loadTurnstile(): Promise<TurnstileApi> {
  const ready = (window as { turnstile?: TurnstileApi }).turnstile;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TURNSTILE_SCRIPT;
    script.async = true;
    script.onload = () => {
      const api = (window as { turnstile?: TurnstileApi }).turnstile;
      if (api) resolve(api);
      else reject(new CaptchaError());
    };
    script.onerror = () => {
      // Следующая попытка загрузит заново (например, после обрыва сети)
      loading = null;
      script.remove();
      reject(new CaptchaError());
    };
    document.head.appendChild(script);
  });
  return loading;
}

/** Загрузить api.js заранее (при открытии формы), чтобы вход не ждал его. */
export function preloadTurnstile() {
  if (turnstileSiteKey()) loadTurnstile().catch(() => undefined);
}

/**
 * Токен впрок: Turnstile отвечает 1–2 с, и «Войти» ждало его до запроса
 * входа. Форма просит токен, как только в неё начали вводить; captchaToken()
 * отдаёт его один раз (токен одноразовый), если он моложе PREFETCH_TTL_MS
 * (Turnstile — 5 мин), иначе получает новый, как раньше.
 */
const PREFETCH_TTL_MS = 4 * 60_000;
let prefetched: {
  action: TurnstileAction;
  at: number;
  token: Promise<string | undefined>;
} | null = null;

export function prefetchCaptchaToken(action: TurnstileAction) {
  if (!turnstileSiteKey()) return;
  if (
    prefetched?.action === action &&
    Date.now() - prefetched.at < PREFETCH_TTL_MS
  )
    return;
  const token = renderToken(action);
  // Сбой впрок — не ошибка: captchaToken() попробует заново
  token.catch(() => {
    if (prefetched?.token === token) prefetched = null;
  });
  prefetched = { action, at: Date.now(), token };
}

/**
 * Свежий токен Turnstile или undefined без ключа сайта (взятый впрок —
 * prefetchCaptchaToken — один раз, пока не устарел). Сбой — CaptchaError.
 */
export async function captchaToken(
  action: TurnstileAction,
): Promise<string | undefined> {
  const ready = prefetched;
  prefetched = null;
  if (ready?.action === action && Date.now() - ready.at < PREFETCH_TTL_MS) {
    const token = await ready.token.catch(() => undefined);
    if (token) return token;
  }
  return renderToken(action);
}

/**
 * Новый токен Turnstile или undefined без ключа сайта. Виджет создаётся на
 * время запроса в фиксированном контейнере у body (не внутри карточек с
 * backdrop-blur и модалок): в невидимом режиме его не видно, в «Managed»
 * галочка появляется, только если Cloudflare попросит. Сбой — CaptchaError.
 */
async function renderToken(
  action: TurnstileAction,
): Promise<string | undefined> {
  const sitekey = turnstileSiteKey();
  if (!sitekey) return undefined;
  const turnstile = await loadTurnstile();

  const box = document.createElement("div");
  box.dataset.blkTurnstile = action;
  box.style.cssText =
    "position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:2147483000";
  document.body.appendChild(box);
  let id: string | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        reject(new CaptchaError());
      };
      const timer = setTimeout(fail, TOKEN_TIMEOUT_MS);
      try {
        id = turnstile.render(box, {
          sitekey,
          action,
          theme: "dark",
          appearance: "interaction-only",
          retry: "never",
          "refresh-expired": "never",
          callback: (token: string) => {
            clearTimeout(timer);
            resolve(token);
          },
          // true — ошибка обработана, Turnstile не пишет её в консоль сам
          "error-callback": () => (fail(), true),
          "expired-callback": fail,
          "timeout-callback": fail,
        });
      } catch {
        fail();
      }
    });
  } finally {
    if (id) {
      try {
        turnstile.remove(id);
      } catch {}
    }
    box.remove();
  }
}

/**
 * captchaToken из тела запроса к нашим маршрутам: строка до 2048 символов,
 * иначе undefined (проверяет его Supabase; без CAPTCHA он не нужен).
 */
export function bodyCaptchaToken(value: unknown): string | undefined {
  return typeof value === "string" && value && value.length <= 2048
    ? value
    : undefined;
}

/** Ошибка Supabase Auth «CAPTCHA не пройдена» (код captcha_failed). */
export function isCaptchaFailure(
  error: { code?: string; message?: string } | null | undefined,
) {
  return (
    !!error &&
    (error.code === "captcha_failed" || /captcha/i.test(error.message ?? ""))
  );
}

/**
 * Отказ CAPTCHA при пустом ключе сайта — ошибка настройки, а не попытки:
 * CAPTCHA включили в Supabase раньше, чем задали ключ (или ключа нет в
 * локальном .env.local).
 */
export function captchaNotConfigured() {
  return !turnstileSiteKey();
}
