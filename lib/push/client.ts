/**
 * Web Push в браузере: поддержка, service worker (public/sw.js), подписка
 * этого устройства. Сохраняет подписку DataApi (save_push_subscription).
 * Разрешение на уведомления спрашиваем только по нажатию «Push на этом
 * устройстве» — enablePush() вызывать из обработчика клика.
 */
import type { DataApi } from "@/lib/data/api";
import { VAPID_PUBLIC_KEY } from "./shared";

/**
 * ok — можно включать; unsupported — браузер не умеет; ios-old — iOS < 16.4;
 * ios-install — iOS умеет push только у приложения с экрана «Домой».
 */
export type PushSupport = "ok" | "unsupported" | "ios-old" | "ios-install";

/** Включал ли человек push на этом устройстве (подписку браузер может сбросить сам). */
const PUSH_FLAG = "blk:push";
const SW_URL = "/sw.js";

function isIos() {
  const ua = navigator.userAgent;
  // iPadOS притворяется Mac'ом — отличаем по сенсорному экрану
  return (
    /iPhone|iPad|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  );
}

/** Версия iOS: «OS 17_4» у iPhone, «Version/17.4» у iPad в режиме ПК. */
function iosVersion(): number | null {
  const ua = navigator.userAgent;
  const m = /OS (\d+)_(\d+)/.exec(ua) ?? /Version\/(\d+)\.(\d+)/.exec(ua);
  return m ? Number(m[1]) + Number(m[2]) / 100 : null;
}

function isStandalone() {
  return (
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches
  );
}

export function pushSupport(): PushSupport {
  const capable =
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window;
  if (isIos()) {
    const version = iosVersion();
    if (version !== null && version < 16.04) return "ios-old";
    if (!isStandalone()) return "ios-install";
  }
  return capable ? "ok" : "unsupported";
}

function registration() {
  return navigator.serviceWorker.register(SW_URL, {
    scope: "/",
    updateViaCache: "none",
  });
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ok") return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

function keyBytes(base64url: string) {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

/** Тот ли VAPID-ключ у подписки (ключи на сервере могли смениться). */
function sameKey(sub: PushSubscription) {
  const key = sub.options.applicationServerKey;
  if (!key) return true;
  const want = keyBytes(VAPID_PUBLIC_KEY);
  const have = new Uint8Array(key);
  return have.length === want.length && have.every((b, i) => b === want[i]);
}

function save(api: DataApi, sub: PushSubscription) {
  const json = sub.toJSON();
  return api.savePushSubscription({
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
    userAgent: navigator.userAgent,
  });
}

function setFlag(on: boolean) {
  try {
    if (on) localStorage.setItem(PUSH_FLAG, "1");
    else localStorage.removeItem(PUSH_FLAG);
  } catch {
    // Хранилище недоступно — флаг нужен только для автопереподписки
  }
}

function flag() {
  try {
    return localStorage.getItem(PUSH_FLAG) === "1";
  } catch {
    return false;
  }
}

async function subscribe(reg: ServiceWorkerRegistration) {
  return reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(VAPID_PUBLIC_KEY),
  });
}

/**
 * Включить push на этом устройстве (из обработчика нажатия): разрешение,
 * подписка, сохранение в базе. false — человек не разрешил уведомления.
 */
export async function enablePush(api: DataApi): Promise<boolean> {
  // Safari спрашивает разрешение только в ответ на жест — запрос первым делом
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return false;
  const reg = await registration();
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await subscribe(reg);
  await save(api, sub);
  setFlag(true);
  return true;
}

/**
 * Выключить push на этом устройстве: строка в базе и подписка браузера.
 * И перед выходом — устройство больше не получает push этого аккаунта.
 */
export async function disablePush(api: DataApi) {
  setFlag(false);
  const sub = await currentSubscription();
  if (!sub) return;
  await api.deletePushSubscription(sub.endpoint);
  await sub.unsubscribe();
}

/**
 * При открытии кабинета: service worker и подписка этого браузера — за
 * вошедшим (на общем компьютере мог быть другой аккаунт), ключи свежие.
 * Подписку, которую браузер сбросил сам, восстанавливаем, только если
 * человек включал push здесь и разрешение ещё действует.
 */
export async function syncPush(api: DataApi) {
  if (!VAPID_PUBLIC_KEY || pushSupport() !== "ok") return;
  const reg = await registration();
  if (Notification.permission !== "granted") return;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub)) {
    await sub.unsubscribe();
    sub = null;
  }
  if (!sub && flag()) {
    await navigator.serviceWorker.ready;
    sub = await subscribe(reg);
  }
  if (sub) await save(api, sub);
}
