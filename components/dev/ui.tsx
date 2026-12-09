"use client";

import { LoaderCircle, RefreshCw, type LucideIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { formatClock, formatShortDate } from "@/lib/data/calendar";

/** Загрузка раздела: data / error / loading + reload (повтор — по кнопке). */
export function useDevQuery<T>(load: () => Promise<T>) {
  const loadRef = useRef(load);
  const [state, setState] = useState<{
    data: T | null;
    error: string | null;
    loading: boolean;
  }>({ data: null, error: null, loading: true });

  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await loadRef.current();
      setState({ data, error: null, loading: false });
    } catch (e) {
      setState((s) => ({
        ...s,
        error: (e as Error).message,
        loading: false,
      }));
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void reload(), 0);
    return () => clearTimeout(first);
  }, [reload]);

  return { ...state, reload };
}

export function DevCard({
  title,
  icon: Icon,
  action,
  children,
  className = "",
}: {
  title: string;
  icon?: LucideIcon;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl border border-blk-border bg-blk-card p-5 ${className}`}
    >
      <div className="mb-4 flex items-center gap-2">
        {Icon && <Icon className="size-4 text-blk-accent" />}
        <h2 className="flex-1 text-sm font-medium">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Плитка: подпись, крупное число, пояснение. */
export function Stat({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className="min-w-0 rounded-xl bg-(--blk-surface) p-3.5">
      <div className="truncate text-xs text-blk-muted">{label}</div>
      <div
        className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${TONE_TEXT[tone]}`}
      >
        {value}
      </div>
      {hint && <div className="mt-0.5 text-xs text-blk-muted">{hint}</div>}
    </div>
  );
}

export type Tone = "default" | "good" | "warn" | "bad" | "muted";

export const TONE_TEXT: Record<Tone, string> = {
  default: "text-blk-text",
  good: "text-emerald-300",
  warn: "text-amber-300",
  bad: "text-[#ff8a94]",
  muted: "text-blk-muted",
};

const TONE_BADGE: Record<Tone, string> = {
  default: "bg-(--blk-track) text-[#c9c9cf]",
  good: "bg-emerald-400/10 text-emerald-300",
  warn: "bg-amber-400/10 text-amber-300",
  bad: "bg-[#ff5c6c]/10 text-[#ff8a94]",
  muted: "bg-(--blk-surface-2) text-blk-muted",
};

export function Badge({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE_BADGE[tone]}`}
    >
      {children}
    </span>
  );
}

/** Кнопка «Обновить» в шапке карточки. */
export function ReloadButton({
  onClick,
  loading,
}: {
  onClick: () => void;
  loading: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      title="Обновить"
      aria-label="Обновить"
      className="rounded-lg p-1.5 text-blk-muted transition-colors hover:bg-(--blk-surface-2) hover:text-blk-text disabled:opacity-60"
    >
      <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} />
    </button>
  );
}

/** Состояние раздела до данных: спиннер или ошибка с «Повторить». */
export function QueryState({
  loading,
  error,
  onRetry,
}: {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  if (error)
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#ff5c6c]/30 bg-[#ff5c6c]/5 px-6 py-10 text-center">
        <p className="text-sm text-[#ff8a94]">{error}</p>
        <button
          type="button"
          onClick={onRetry}
          className="rounded-xl border border-blk-border px-4 py-2 text-sm hover:border-blk-accent/40"
        >
          Повторить
        </button>
      </div>
    );
  if (loading)
    return (
      <div className="flex justify-center py-16">
        <LoaderCircle className="size-5 animate-spin text-blk-muted" />
      </div>
    );
  return null;
}

/** «12 окт, 14:05» по времени вуза. */
export const formatWhen = (iso: string | null) =>
  iso ? `${formatShortDate(iso)}, ${formatClock(iso)}` : "—";

/** Число с пробелами-разделителями. */
export const formatInt = (n: number | null | undefined) =>
  n === null || n === undefined ? "—" : n.toLocaleString("ru-RU");

export function formatBytes(bytes: number) {
  const mb = bytes / 1024 / 1024;
  return mb >= 1024
    ? `${(mb / 1024).toFixed(1)} ГБ`
    : `${mb.toFixed(mb >= 10 ? 0 : 1)} МБ`;
}

export const formatMs = (ms: number | null | undefined) =>
  ms === null || ms === undefined
    ? "—"
    : ms >= 1000
      ? `${(ms / 1000).toFixed(1)} с`
      : `${Math.round(ms)} мс`;

/** Пустое значение таблицы/карточки. */
export function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-blk-border px-4 py-6 text-center text-sm text-blk-muted">
      {children}
    </p>
  );
}
