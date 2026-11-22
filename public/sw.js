/**
 * Service worker Blvck.App: push-уведомления и кеш неизменяемой статики
 * (/_next/static — имена файлов с хэшем, сервер отдаёт их с immutable).
 * Страницы, данные и API не кешируются и не перехватываются (офлайна нет).
 * Регистрируют lib/push/client.ts (push) и мобилка /m (static-cache.tsx);
 * полезная нагрузка push — PushPayload (lib/push/shared.ts), её шлёт
 * lib/push/server.ts.
 */

/** Иконки — scripts/make-icons.mjs (APP_ICONS в lib/pwa.ts). */
const ICON = "/icons/icon-v3-192.png";
const BADGE = "/icons/badge-v3-96.png";

/** Новая версия кеша — сменить суффикс: старые удалятся при activate. */
const STATIC_CACHE = "blk-static-v1";
/** Сколько файлов держать (старые — вон; одна сборка — ~150 чанков). */
const STATIC_MAX = 400;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith("blk-static-") && key !== STATIC_CACHE)
          await caches.delete(key);
      await self.clients.claim();
    })(),
  ),
);

/**
 * Статика сборки: сначала из кеша, иначе из сети (и в кеш — только ответ
 * своего сайта с Cache-Control: immutable, т. е. не dev-сервер). Остальные
 * запросы worker не трогает — их обрабатывает браузер, как без него.
 */
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith("/_next/static/")) return;
  event.respondWith(cacheFirst(request));
});

async function cacheFirst(request) {
  const cache = await caches.open(STATIC_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (
    response.ok &&
    response.type === "basic" &&
    /immutable/.test(response.headers.get("cache-control") || "")
  )
    cache
      .put(request, response.clone())
      .then(() => trim(cache))
      .catch(() => {});
  return response;
}

async function trim(cache) {
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - STATIC_MAX)))
    await cache.delete(key);
}

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Blvck.App";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: ICON,
      badge: BADGE,
      // Тот же ключ (обновлённые «Новые работы: …») — заменяет прежнее
      tag: data.tag || data.id,
      renotify: Boolean(data.tag),
      requireInteraction: Boolean(data.urgent),
      data: { id: data.id, url: data.url || "/" },
    }),
  );
});

/**
 * Клик: открытая вкладка того же кабинета — фокус и сообщение «открой
 * уведомление» (кабинет переходит в раздел, как по клику в ленте); другая
 * вкладка сайта — переход по ссылке; иначе — новое окно.
 */
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { id, url } = event.notification.data || {};
  // Только свой сайт: путь с одним «/», без управляющих символов и «\»
  let target = new URL("/", self.location.origin);
  if (typeof url === "string" && /^\/(?!\/)[^\x00-\x20\x7f\\]*$/.test(url)) {
    const parsed = new URL(url, self.location.origin);
    if (parsed.origin === self.location.origin) target = parsed;
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const same = windows.find(
        (c) => new URL(c.url).pathname === target.pathname,
      );
      if (same) {
        await same.focus();
        same.postMessage({ type: "blk:open-inbox", id });
        return;
      }
      const any = windows.find(
        (c) => new URL(c.url).origin === self.location.origin,
      );
      if (any && "navigate" in any) {
        try {
          const moved = await any.navigate(target.href);
          if (moved) {
            await moved.focus();
            return;
          }
        } catch {
          // Вкладка не под управлением worker'а — откроем новую
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});
