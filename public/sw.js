/**
 * Service worker Blvck.App: только push-уведомления (без кеша и офлайна).
 * Регистрирует lib/push/client.ts; полезная нагрузка — PushPayload
 * (lib/push/shared.ts), её шлёт lib/push/server.ts.
 */

const ICON = "/icons/icon-192.png";
const BADGE = "/icons/badge-96.png";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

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
