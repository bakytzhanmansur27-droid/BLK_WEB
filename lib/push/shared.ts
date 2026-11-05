/**
 * Web Push (центр уведомлений, этап 2): общее для сервера, браузера и
 * service worker'а. Отправка — lib/push/server.ts, подписка — lib/push/client.ts,
 * показ и клик — public/sw.js.
 */
import { isPhoneUserAgent, roleHome, type Role } from "@/lib/supabase/home";
import { tr } from "@/lib/i18n";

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

/** Уведомления с баллом — на экране блокировки без цифр (pushHideContent). */
const SCORE_KINDS = new Set(["grade", "lesson_score", "submission_reviewed"]);
/** Оплата обучения: суммы и причины — только в приложении. */
const PAYMENT_KINDS = new Set(["payment", "payment_due", "payment_review"]);

/**
 * Текст push: при pushHideContent (по умолчанию) оценка — «Новая оценка по
 * <дисциплина>» без балла и подробностей; «Работа на доработке» — без
 * комментария; оплата («Оплата подтверждена», «Скоро платёж») — без суммы и
 * причины. Остальное — как в ленте.
 */
export function lockScreenText(item: {
  kind: string;
  title: string;
  body: string;
  subject: string | null;
  hideContent: boolean;
}): { title: string; body: string } {
  if (item.hideContent && PAYMENT_KINDS.has(item.kind))
    return { title: item.title, body: "" };
  if (!item.hideContent || !SCORE_KINDS.has(item.kind))
    return { title: item.title, body: item.body };
  if (item.kind === "submission_reviewed" && /доработк/i.test(item.title))
    return {
      title: item.subject
        ? tr("errors.shared.rabota_na_dorabotke", { subject: item.subject })
        : tr("errors.inbox.rabota_na_dorabotke"),
      body: "",
    };
  return {
    title: item.subject ? tr("errors.shared.novaya_ocenka_po", { subject: item.subject }) : tr("errors.shared.novaya_ocenka"),
    body: "",
  };
}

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

/** Чеки на проверке — сразу в «Оплату» админки (у админа нет ленты). */
export const ADMIN_PAYMENTS_URL = "/payments";

/**
 * Кабинет для клика по push: по роли и устройству подписки (телефон —
 * мобильная версия, как после входа). Админу о чеках — раздел «Оплата».
 */
export function pushUrl(
  role: string,
  userAgent: string,
  id: string,
  kind?: string,
) {
  if (role === "admin" && kind === "payment_review") return ADMIN_PAYMENTS_URL;
  const r: Role =
    role === "teacher" || role === "admin" || role === "student"
      ? role
      : "student";
  return `${roleHome(r, isPhoneUserAgent(userAgent))}${INBOX_LINK_PREFIX}${id}`;
}
