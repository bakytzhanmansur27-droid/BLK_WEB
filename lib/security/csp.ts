/**
 * Content-Security-Policy страниц: nonce на запрос (proxy.ts), Next.js сам
 * ставит его своим скриптам, boot-скриптам корневого layout — через
 * headers().get(NONCE_HEADER). Остальные заголовки безопасности — next.config.ts.
 */

import { TURNSTILE_ORIGIN, turnstileSiteKey } from "../auth/turnstile";
import { YOUTUBE_EMBED_ORIGIN, YOUTUBE_THUMB_ORIGIN } from "../data/modules";

/** Заголовок запроса с nonce для серверного рендера. */
export const NONCE_HEADER = "x-nonce";

/** Случайный nonce (base64, 128 бит) — новый на каждый запрос. */
export function createNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

/** https://<проект>.supabase.co и wss://… для Realtime; без Supabase — пусто. */
function supabaseSources(url: string | undefined) {
  if (!url) return { http: "", ws: "" };
  try {
    const { origin, host, protocol } = new URL(url);
    return {
      http: origin,
      ws: `${protocol === "http:" ? "ws" : "wss"}://${host}`,
    };
  } catch {
    return { http: "", ws: "" };
  }
}

/** Адрес приёма событий Sentry из DSN (https://<ключ>@o1.ingest.sentry.io/2 → https://o1.ingest.sentry.io); без DSN — пусто. */
export function sentrySource(dsn: string | undefined) {
  if (!dsn?.trim()) return "";
  try {
    const { protocol, host } = new URL(dsn.trim());
    return /^https?:$/.test(protocol) ? `${protocol}//${host}` : "";
  } catch {
    return "";
  }
}

/**
 * Cloudflare Turnstile (CAPTCHA входа): api.js и iframe проверки — только при
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY, без ключа политика прежняя.
 */
export function turnstileSource() {
  return turnstileSiteKey() ? TURNSTILE_ORIGIN : "";
}

export function contentSecurityPolicy({
  nonce,
  dev,
  https,
}: {
  nonce: string;
  /** next dev: React нужен eval для отладки, HMR — по ws */
  dev: boolean;
  /** Сайт открыт по https — подтягивать http-ресурсы на https */
  https: boolean;
}) {
  const supabase = supabaseSources(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const turnstile = turnstileSource();
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    // strict-dynamic: скрипты, загруженные доверенными (чанки Next.js,
    // pdfjs, jsqr, Turnstile), разрешены; inline без nonce — нет. Адрес
    // Turnstile — для браузеров без strict-dynamic
    "script-src": [
      "'self'",
      `'nonce-${nonce}'`,
      "'strict-dynamic'",
      turnstile,
      ...(dev ? ["'unsafe-eval'"] : []),
    ],
    // style="…" у React-элементов и стили sonner — атрибуты, nonce к ним не
    // применяется; скриптов через стили не запустить
    "style-src": ["'self'", "'unsafe-inline'"],
    // Аватары и логотипы — ссылки Storage; превью файлов — blob:/data:;
    // превью видео модулей — i.ytimg.com
    "img-src": [
      "'self'",
      "data:",
      "blob:",
      supabase.http,
      YOUTUBE_THUMB_ORIGIN,
    ],
    "font-src": ["'self'"],
    // REST, Storage (загрузка по подписанной ссылке), Realtime; события
    // Sentry — только его адрес из NEXT_PUBLIC_SENTRY_DSN
    "connect-src": [
      "'self'",
      supabase.http,
      supabase.ws,
      sentrySource(process.env.NEXT_PUBLIC_SENTRY_DSN),
      ...(dev ? ["ws:"] : []),
    ],
    // Воркер pdfjs (new Worker(new URL(…))) и service worker push
    "worker-src": ["'self'", "blob:"],
    "media-src": ["'self'", "blob:"],
    "manifest-src": ["'self'"],
    // Виджет Turnstile — iframe challenges.cloudflare.com (только с ключом);
    // видео модулей — плеер YouTube без cookies (iframe — по нажатию)
    "frame-src": [turnstile, YOUTUBE_EMBED_ORIGIN],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  const parts = Object.entries(directives).map(([name, values]) =>
    [name, ...values.filter(Boolean)].join(" "),
  );
  if (https && !dev) parts.push("upgrade-insecure-requests");
  return parts.join("; ");
}
