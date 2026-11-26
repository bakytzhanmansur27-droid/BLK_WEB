"use client";

import { ChevronDown, type LucideIcon } from "lucide-react";
import {
  useCallback,
  useId,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/**
 * Свёрнут / раскрыт раздел настроек — на этом устройстве (localStorage).
 * Ключ без префикса «blk:»: это не данные аккаунта, выход его не стирает.
 * Нет хранилища (приватный режим, запрет) — всё работает со значениями по
 * умолчанию, выбор живёт до перезагрузки.
 */
export const SECTIONS_KEY = "blk-settings-sections";

type OpenMap = Record<string, boolean>;

let memory: OpenMap = {};
let cachedRaw: string | null | undefined;
let cached: OpenMap = {};
const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return localStorage.getItem(SECTIONS_KEY);
  } catch {
    return null;
  }
}

/** Разбор сохранённого: только булевы значения, мусор — как пусто. */
export function parseOpenMap(raw: string | null): OpenMap {
  if (!raw) return {};
  try {
    const value: unknown = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).filter(
        (e): e is [string, boolean] => typeof e[1] === "boolean",
      ),
    );
  } catch {
    return {};
  }
}

function snapshot(): OpenMap {
  const raw = readRaw();
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cached = { ...parseOpenMap(raw), ...memory };
  }
  return cached;
}

const EMPTY: OpenMap = {};
const serverSnapshot = () => EMPTY;

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SECTIONS_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Раскрыть раздел (переход к нему по ссылке, например «Blink запомнил»). */
export function openSection(id: string) {
  store(id, true);
}

function store(id: string, open: boolean) {
  const next = { ...snapshot(), [id]: open };
  memory = { ...memory, [id]: open };
  try {
    localStorage.setItem(SECTIONS_KEY, JSON.stringify(next));
  } catch {
    // Хранилище недоступно — помним до перезагрузки
  }
  cachedRaw = undefined;
  for (const listener of listeners) listener();
}

/** Раскрыт ли раздел id: выбор на устройстве, иначе defaultOpen. */
export function useSectionOpen(id: string, defaultOpen: boolean) {
  const map = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const open = map[id] ?? defaultOpen;
  const toggle = useCallback(() => store(id, !open), [id, open]);
  return [open, toggle] as const;
}

/**
 * Раздел настроек: заголовок (иконка, название, шеврон) — кнопка, содержимое
 * сворачивается плавно (до 200 мс, без анимации при reduced-motion). Одна
 * карточка на раздел — тот же материал, что у карточек кабинета (bg-blk-card
 * в зоне стекла). compact — мобилка (поля 16 px), иначе веб (24 px).
 */
export function CollapsibleSection({
  id,
  icon: Icon,
  title,
  description,
  defaultOpen = false,
  compact = false,
  bodyClassName,
  children,
}: {
  /** Ключ на устройстве: «роль.раздел», один на раздел */
  id: string;
  icon?: LucideIcon;
  title: string;
  description?: string;
  defaultOpen?: boolean;
  compact?: boolean;
  /** Поля содержимого; по умолчанию — как у карточек настроек */
  bodyClassName?: string;
  children: ReactNode;
}) {
  const [open, toggle] = useSectionOpen(id, defaultOpen);
  const uid = useId();
  const headerId = `${uid}-h`;
  const bodyId = `${uid}-b`;
  const pad = compact ? "px-4" : "px-6";

  return (
    <section
      data-settings-section={id}
      className={`rounded-2xl bg-blk-card ${compact ? "" : "border border-blk-border"}`}
    >
      <h2 className="text-base font-medium">
        <button
          type="button"
          id={headerId}
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={toggle}
          className={`flex min-h-11 w-full items-center gap-3 rounded-2xl ${pad} ${compact ? "py-3" : "py-4"} text-left outline-none focus-visible:ring-2 focus-visible:ring-blk-accent/70 focus-visible:ring-inset`}
        >
          {Icon && (
            <Icon aria-hidden className="size-4 shrink-0 text-blk-accent" />
          )}
          <span
            className={`min-w-0 flex-1 ${compact ? "text-sm" : "text-base"} font-medium`}
          >
            {title}
          </span>
          <ChevronDown
            aria-hidden
            strokeWidth={1.5}
            className={`size-5 shrink-0 text-blk-muted transition-transform duration-200 ease-out motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
          />
        </button>
      </h2>
      <div
        id={bodyId}
        role="region"
        aria-labelledby={headerId}
        className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
      >
        <div className="min-h-0 overflow-hidden" inert={!open}>
          <div className="border-t border-blk-border">
            {/* Описание — внутри раздела: в имени заголовка только название */}
            {description && (
              <p className={`${pad} pt-4 text-sm text-blk-muted`}>
                {description}
              </p>
            )}
            <div
              className={
                bodyClassName ?? `${pad} pb-5 ${description ? "pt-4" : "pt-5"}`
              }
            >
              {children}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
