/**
 * Web Push (центр уведомлений, этап 2): общее для сервера, браузера и
 * service worker'а. Отправка — lib/push/server.ts, подписка — lib/push/client.ts,
 * показ и клик — public/sw.js.
 */
import { isPhoneUserAgent, roleHome, type Role } from "@/lib/supabase/home";

/** Публичный VAPID-ключ (base64url). Пусто — push не настроен. */
export const VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim() ?? "";

export const PUSH_DISPATCH_PATH = "/api/push/dispatch";

/** Заголовок с PUSH_DISPATCH_SECRET (pg_net из базы, внешние вызовы). */
export const PUSH_SECRET_HEADER = "x-push-secret";

/**
 * Адреса push-сервисов браузеров (Chrome/Edge/Opera — FCM, Firefox — Mozilla,
 * Safari — Apple, старый Edge — WNS). Тот же список — push_endpoint_ok() в базе.
 */
const PUSH_ENDPOINT =
  /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)(:443)?\//;

export const isPushEndpoint = (endpoint: string) =>
  endpoint.length <= 1000 && PUSH_ENDPOINT.test(endpoint);

/** Ссылка из push: #n=<id уведомления> — кабинет откроет его, как клик в ленте. */
export const INBOX_LINK_PREFIX = "#n=";

/** Что получает service worker. */
export type PushPayload = {
  /** id строки inbox */
  id: string;
  title: string;
  body: string;
  /** Куда вести по клику: кабинет + #n=<id> */
  url: string;
  /** Тот же ключ (merge) — новое уведомление заменяет прежнее на устройстве */
  tag: string;
  urgent: boolean;
};

/**
 * Кабинет для клика по push: по роли и устройству подписки (телефон —
 * мобильная версия, как после входа).
 */
export function pushUrl(role: string, userAgent: string, id: string) {
  const r: Role =
    role === "teacher" || role === "admin" || role === "student"
      ? role
      : "student";
  return `${roleHome(r, isPhoneUserAgent(userAgent))}${INBOX_LINK_PREFIX}${id}`;
}
