"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { toast } from "sonner";
import type { InboxItem } from "@/lib/data";
import { PUSH_DEMO_ERROR } from "@/lib/data/api";
import { useDataApi } from "@/lib/data/provider";
import {
  disablePush,
  enablePush,
  pushSupport,
  currentSubscription,
  syncPush,
} from "@/lib/push/client";
import { INBOX_LINK_PREFIX, VAPID_PUBLIC_KEY } from "@/lib/push/shared";

/**
 * Состояние «Push на этом устройстве»: on / off — можно переключать;
 * остальное — почему нельзя (демо, сервер без ключей, браузер, iOS, запрет).
 */
export type PushState =
  | "loading"
  | "demo"
  | "no-server"
  | "unsupported"
  | "ios-old"
  | "ios-install"
  | "denied"
  | "off"
  | "on";

export const PUSH_HINT: Partial<Record<PushState, string>> = {
  demo: PUSH_DEMO_ERROR,
  "no-server":
    "Push пока не настроен на сервере — уведомления видны в колокольчике",
  unsupported: "Этот браузер не поддерживает push-уведомления",
  "ios-old":
    "Push на iPhone и iPad работает с iOS 16.4 — на этой версии не поддерживается",
  "ios-install":
    "На iPhone push приходит только приложению с экрана «Домой»: Поделиться → На экран «Домой», затем откройте BLK. с экрана",
  denied:
    "Уведомления запрещены для сайта в настройках браузера — разрешите их там и включите снова",
  on: "Уведомления приходят на это устройство, даже когда приложение закрыто",
  off: "Включите, чтобы уведомления приходили, даже когда приложение закрыто",
};

/**
 * При открытии кабинета (вызывает useInbox): service worker и подписка этого
 * браузера — за вошедшим, ключи свежие.
 */
export function usePushSync() {
  const api = useDataApi();
  useEffect(() => {
    if (api.source !== "supabase") return;
    syncPush(api).catch(() => {});
  }, [api]);
}

/** Переключатель push этого устройства. */
export function usePushDevice() {
  const api = useDataApi();
  const [state, setState] = useState<PushState>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async (): Promise<PushState> => {
      if (api.source !== "supabase") return "demo";
      if (!VAPID_PUBLIC_KEY) return "no-server";
      const support = pushSupport();
      if (support !== "ok") return support;
      if (Notification.permission === "denied") return "denied";
      return (await currentSubscription()) ? "on" : "off";
    })()
      .catch((): PushState => "off")
      .then((s) => {
        if (alive) setState(s);
      });
    return () => {
      alive = false;
    };
  }, [api]);

  const toggle = useCallback(async () => {
    if (state !== "on" && state !== "off" && state !== "denied") {
      const hint = PUSH_HINT[state];
      if (hint) toast.info(hint);
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      if (state === "on") {
        await disablePush(api);
        setState("off");
      } else if (await enablePush(api)) {
        setState("on");
        toast.success("Push включён на этом устройстве");
      } else if (Notification.permission === "denied") {
        setState("denied");
        toast.error(PUSH_HINT.denied);
      }
    } catch (e) {
      toast.error(
        state === "on"
          ? "Не удалось выключить push"
          : "Не удалось включить push",
        { description: (e as Error).message },
      );
    } finally {
      setBusy(false);
    }
  }, [api, busy, state]);

  return { state, busy, toggle };
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

const hashInboxId = () => {
  const hash = window.location.hash;
  return hash.startsWith(INBOX_LINK_PREFIX)
    ? decodeURIComponent(hash.slice(INBOX_LINK_PREFIX.length))
    : "";
};

/**
 * Клик по push: кабинет открывается на #n=<id> (новое окно) или получает
 * сообщение от service worker'а (окно уже было открыто). Уведомление
 * открывается тем же open, что и клик в ленте; если его ещё нет в снимке —
 * лента перечитывается, и open срабатывает, когда оно появится.
 */
export function useInboxLink(
  items: InboxItem[],
  open: (item: InboxItem) => void,
) {
  const api = useDataApi();
  const hashId = useSyncExternalStore(subscribeHash, hashInboxId, () => "");
  const [message, setMessage] = useState<{ id: string; at: number } | null>(
    null,
  );
  const handled = useRef<string | null>(null);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const data = e.data as { type?: unknown; id?: unknown } | null;
      if (data?.type === "blk:open-inbox" && typeof data.id === "string")
        setMessage({ id: data.id, at: Date.now() });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () =>
      navigator.serviceWorker.removeEventListener("message", onMessage);
  }, []);

  const id = message?.id ?? (hashId || null);
  const request = message ? `msg:${message.id}:${message.at}` : `hash:${id}`;

  useEffect(() => {
    if (!id || handled.current === request) return;
    const item = items.find((i) => i.id === id);
    if (!item) {
      api.refreshInbox().catch(() => {});
      return;
    }
    handled.current = request;
    if (window.location.hash.startsWith(INBOX_LINK_PREFIX))
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    openRef.current(item);
  }, [api, id, items, request]);
}
