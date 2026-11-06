"use client";

import {
  CalendarClock,
  LoaderCircle,
  Save,
  TriangleAlert,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { useNow } from "@/components/ui/use-now";
import {
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { devApi } from "@/lib/dev/client";
import { MAINTENANCE_EVENT } from "@/lib/dev/maintenance";
import type { AppStatus } from "@/lib/dev/types";
import { Badge, DevCard, QueryState, useDevQuery } from "./ui";

/** Аварийное отключение — то же в CLAUDE.md («Панель разработчика»). */
export const EMERGENCY_SQL = `-- 1. Выключить режим обслуживания
update public.app_settings set maintenance = false where id;

-- 2. Если PostgREST отвечает ошибкой на всё (сломалась check_request)
alter role authenticator reset pgrst.db_pre_request;
notify pgrst, 'reload config';`;

/** ISO → значение <input type="datetime-local"> в поясе браузера. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function MaintenanceForm({
  initial,
  onSaved,
}: {
  initial: AppStatus;
  onSaved: (status: AppStatus) => void;
}) {
  const [on, setOn] = useState(initial.maintenance);
  const [message, setMessage] = useState(initial.message);
  const [noticeAt, setNoticeAt] = useState(toLocalInput(initial.notice_at));
  const [noticeText, setNoticeText] = useState(initial.notice_text);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const now = useNow();

  const noticeIso = noticeAt ? new Date(noticeAt).toISOString() : null;
  const noticeInPast =
    noticeIso !== null &&
    now !== null &&
    Date.parse(noticeIso) <= now.getTime();
  const turningOn = on && !initial.maintenance;

  async function save() {
    if (turningOn && !confirming) {
      setConfirming(true);
      return;
    }
    setSaving(true);
    try {
      const next = await devApi.setMaintenance({
        on,
        message,
        noticeAt: noticeIso,
        noticeText,
      });
      setConfirming(false);
      onSaved(next);
      // Баннеры AppStatus в этой вкладке — сразу
      window.dispatchEvent(new Event(MAINTENANCE_EVENT));
      toast.success(
        next.maintenance ? "Режим обслуживания включён" : "Настройки сохранены",
        {
          description: next.maintenance
            ? "Пользователи увидят заглушку в течение 15 секунд — вы продолжаете работать"
            : undefined,
        },
      );
    } catch (e) {
      toast.error("Не сохранено", { description: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (!noticeInPast) void save();
      }}
    >
      <DevCard
        title="Режим обслуживания"
        icon={Wrench}
        action={
          initial.maintenance ? (
            <Badge tone="bad">включён</Badge>
          ) : (
            <Badge tone="good">выключен</Badge>
          )
        }
      >
        <label className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => {
              setOn(e.target.checked);
              setConfirming(false);
            }}
            className="mt-0.5 size-4 accent-(--color-blk-accent)"
          />
          <span className="text-sm">
            Закрыть платформу для всех, кроме разработчика
            <span className="mt-0.5 block text-xs text-blk-muted">
              Веб и мобилка показывают «Идут технические работы», API и база
              отвечают 503. Вход остаётся открытым — вы сможете войти.
            </span>
          </span>
        </label>
        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-xs font-medium text-[#c9c9cf]">
            Текст на заглушке (необязательно)
          </span>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value.slice(0, 500))}
            rows={2}
            maxLength={500}
            placeholder="Например: обновляем расписание, вернёмся к 22:00"
            className={`${fieldClass} resize-y`}
          />
        </label>
      </DevCard>

      <DevCard title="Предупреждение о плановых работах" icon={CalendarClock}>
        <p className="mb-3 text-xs text-blk-muted">
          Баннер «Плановые технические работы … в HH:MM» у всех — без
          блокировки. Пропадает, когда время наступило.
        </p>
        <div className="grid gap-3 sm:grid-cols-[220px_minmax(0,1fr)]">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">Когда</span>
            <input
              type="datetime-local"
              value={noticeAt}
              onChange={(e) => setNoticeAt(e.target.value)}
              className={fieldClass}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">
              Пояснение (необязательно)
            </span>
            <input
              value={noticeText}
              onChange={(e) => setNoticeText(e.target.value.slice(0, 300))}
              maxLength={300}
              placeholder="Около 30 минут приложение будет недоступно"
              className={fieldClass}
            />
          </label>
        </div>
        {noticeInPast && (
          <p className="mt-2 text-xs text-[#ff8fae]">
            Время уже прошло — укажите будущее или очистите поле
          </p>
        )}
        {noticeAt && (
          <button
            type="button"
            onClick={() => setNoticeAt("")}
            className="mt-2 text-xs text-blk-muted hover:text-blk-text"
          >
            Убрать предупреждение
          </button>
        )}
      </DevCard>

      {confirming && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#ff5c8a]/40 bg-[#ff5c8a]/5 p-4 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[#ff8fae]" />
          <p className="flex-1">
            Все пользователи, кроме вас, сразу потеряют доступ. Включить?
          </p>
        </div>
      )}
      <div className="flex justify-end gap-3">
        {confirming && (
          <button
            type="button"
            onClick={() => setConfirming(false)}
            className={secondaryButtonClass}
          >
            Отмена
          </button>
        )}
        <button
          type="submit"
          disabled={saving || noticeInPast}
          className={`${primaryButtonClass} disabled:opacity-50`}
        >
          {saving ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {confirming ? "Да, включить" : "Сохранить"}
        </button>
      </div>
    </form>
  );
}

export function MaintenanceSection() {
  const q = useDevQuery(devApi.appStatus);
  const [saved, setSaved] = useState<AppStatus | null>(null);
  const status = saved ?? q.data;
  if (!status)
    return (
      <QueryState loading={q.loading} error={q.error} onRetry={q.reload} />
    );

  return (
    <div className="flex flex-col gap-5">
      <MaintenanceForm
        key={JSON.stringify(status)}
        initial={status}
        onSaved={setSaved}
      />
      <details className="rounded-2xl border border-blk-border bg-blk-card p-5">
        <summary className="cursor-pointer text-sm font-medium">
          Аварийное отключение (SQL Editor)
        </summary>
        <p className="mt-3 text-xs text-blk-muted">
          Если панель или вход недоступны — выполнить в Supabase → SQL Editor.
        </p>
        <pre className="mt-2 overflow-x-auto rounded-xl bg-(--blk-surface) p-3 font-mono text-xs leading-relaxed text-[#c9c9cf]">
          {EMERGENCY_SQL}
        </pre>
      </details>
    </div>
  );
}
