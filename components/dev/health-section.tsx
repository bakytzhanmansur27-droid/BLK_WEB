"use client";

import {
  BellRing,
  CircleCheck,
  CircleX,
  Clock,
  Database,
  Globe,
  LoaderCircle,
  Server,
  Sparkles,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { secondaryButtonClass } from "@/components/ui/modal";
import { devApi } from "@/lib/dev/client";
import {
  DEV_ENV_KEYS,
  DEV_ENV_REQUIRED,
  type CronJob,
  type GeminiPingResponse,
} from "@/lib/dev/types";
import {
  Badge,
  DevCard,
  Empty,
  formatBytes,
  formatInt,
  formatMs,
  formatWhen,
  QueryState,
  ReloadButton,
  Stat,
  useDevQuery,
  type Tone,
} from "./ui";

const latencyTone = (ms: number | null): Tone =>
  ms === null ? "bad" : ms < 150 ? "good" : ms < 500 ? "warn" : "bad";

function cronTone(job: CronJob): Tone {
  if (!job.active) return "muted";
  if (job.last_status === "failed") return "bad";
  if (job.failed_24h > 0) return "warn";
  if (job.last_status === "succeeded") return "good";
  return "default";
}

const CRON_STATUS: Record<string, string> = {
  succeeded: "успешно",
  failed: "ошибка",
  running: "идёт",
  starting: "запуск",
};

function netTone(code: string): Tone {
  const n = Number(code);
  if (n >= 200 && n < 300) return "good";
  if (n >= 400 && n < 500) return "warn";
  return "bad";
}

function GeminiPing() {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<GeminiPingResponse | null>(null);

  async function ping() {
    setPending(true);
    try {
      setResult(await devApi.pingGemini());
    } catch (e) {
      toast.error("Проверка не удалась", { description: (e as Error).message });
    } finally {
      setPending(false);
    }
  }

  return (
    <DevCard title="Gemini" icon={Sparkles}>
      <p className="text-xs text-blk-muted">
        Один короткий запрос к основной и запасной модели — тратит квоту,
        поэтому только по кнопке и в журнал ИИ не пишется.
      </p>
      <button
        type="button"
        onClick={() => void ping()}
        disabled={pending}
        className={`${secondaryButtonClass} mt-3`}
      >
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          <Zap className="size-4 text-blk-accent" />
        )}
        Проверить доступность
      </button>
      {result && !result.available && (
        <p className="mt-3 text-sm text-[#ff8fae]">
          GEMINI_API_KEY не задан — ИИ работает в демо-режиме
        </p>
      )}
      {result?.available && (
        <ul className="mt-3 flex flex-col gap-1.5">
          {result.models.map((m) => (
            <li key={m.model} className="flex items-center gap-2 text-sm">
              {m.ok ? (
                <CircleCheck className="size-4 shrink-0 text-emerald-300" />
              ) : (
                <CircleX className="size-4 shrink-0 text-[#ff8fae]" />
              )}
              <span className="min-w-0 flex-1 truncate font-mono text-xs">
                {m.model}
              </span>
              <Badge tone={m.ok ? "good" : m.status === 429 ? "warn" : "bad"}>
                {typeof m.status === "number" ? `HTTP ${m.status}` : m.status}
              </Badge>
              <span className="w-14 text-right text-xs text-blk-muted tabular-nums">
                {formatMs(m.latencyMs)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </DevCard>
  );
}

export function HealthSection() {
  const db = useDevQuery(devApi.health);
  const server = useDevQuery(devApi.serverHealth);
  const loading = db.loading || server.loading;
  const reload = () => {
    void db.reload();
    void server.reload();
  };

  const h = db.data;
  const s = server.data;
  if (!h || !s)
    return (
      <QueryState
        loading={loading}
        error={db.error ?? server.error}
        onRetry={reload}
      />
    );

  const missing = DEV_ENV_REQUIRED.filter((k) => !s.env[k]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-2 text-xs text-blk-muted">
        <Clock className="size-3.5" />
        Проверено {formatWhen(h.checked_at)}
        <span className="ml-auto">
          <ReloadButton onClick={reload} loading={loading} />
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Ответ базы"
          value={formatMs(s.dbLatencyMs)}
          tone={latencyTone(s.dbLatencyMs)}
          hint={s.dbError ?? `размер ${formatBytes(h.db_size)}`}
        />
        <Stat
          label="Push ждут отправки"
          value={formatInt(h.push.waiting)}
          tone={h.push.waiting > 50 ? "warn" : "default"}
          hint={
            h.push.oldest_waiting
              ? `старейшее — ${formatWhen(h.push.oldest_waiting)}`
              : `отправлено за сутки ${formatInt(h.push.sent_24h)}`
          }
        />
        <Stat
          label="Push с ошибкой (повтор)"
          value={formatInt(h.push.retry)}
          tone={h.push.retry > 0 ? "bad" : "good"}
          hint={`сейчас отправляется ${formatInt(h.push.sending)}`}
        />
        <Stat
          label="Подписок push"
          value={formatInt(h.push.subscriptions)}
          hint={`у ${formatInt(h.push.subscribed_users)} польз.`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <DevCard
          title="Переменные окружения"
          icon={Server}
          action={
            missing.length ? (
              <Badge tone="bad">не задано: {missing.length}</Badge>
            ) : (
              <Badge tone="good">всё задано</Badge>
            )
          }
        >
          <ul className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
            {DEV_ENV_KEYS.map((key) => {
              const set = s.env[key];
              const required = DEV_ENV_REQUIRED.includes(key);
              return (
                <li key={key} className="flex min-w-0 items-center gap-2">
                  {set ? (
                    <CircleCheck className="size-3.5 shrink-0 text-emerald-300" />
                  ) : (
                    <CircleX
                      className={`size-3.5 shrink-0 ${required ? "text-[#ff8fae]" : "text-blk-muted"}`}
                    />
                  )}
                  <span
                    className={`truncate font-mono text-xs ${set ? "text-[#c9c9cf]" : required ? "text-[#ff8fae]" : "text-blk-muted"}`}
                    title={
                      set ? "задано" : required ? "не задано" : "по умолчанию"
                    }
                  >
                    {key}
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-blk-muted">
            Только факт наличия на сервере, значения не передаются. Серые —
            необязательные (есть значение по умолчанию).
          </p>
        </DevCard>

        <div className="flex flex-col gap-5">
          <GeminiPing />
          <DevCard title="Деплой" icon={Globe}>
            <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
              <dt className="text-blk-muted">Версия</dt>
              <dd className="tabular-nums">{s.version}</dd>
              <dt className="text-blk-muted">Окружение</dt>
              <dd>{s.deployment.env ?? "локально"}</dd>
              <dt className="text-blk-muted">Регион функций</dt>
              <dd>{s.deployment.region ?? "—"}</dd>
              <dt className="text-blk-muted">Коммит</dt>
              <dd className="font-mono text-xs">
                {s.deployment.commit ?? "—"}
              </dd>
            </dl>
          </DevCard>
        </div>
      </div>

      <DevCard title="Задачи pg_cron" icon={Clock}>
        {h.cron === null ? (
          <Empty>
            pg_cron не установлен — задачи по расписанию не работают
          </Empty>
        ) : h.cron.length === 0 ? (
          <Empty>Задач нет</Empty>
        ) : (
          <div className="-mx-5 overflow-x-auto px-5">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-blk-muted">
                <tr>
                  <th className="pb-2 font-normal">Задача</th>
                  <th className="pb-2 font-normal">Расписание</th>
                  <th className="pb-2 font-normal">Последний запуск</th>
                  <th className="pb-2 text-right font-normal">За сутки</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blk-border">
                {h.cron.map((job) => (
                  <tr key={job.job} className="align-top">
                    <td className="py-2.5 pr-3 font-mono text-xs">{job.job}</td>
                    <td className="py-2.5 pr-3 font-mono text-xs text-blk-muted">
                      {job.schedule}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={cronTone(job)}>
                          {!job.active
                            ? "выключена"
                            : job.last_status
                              ? (CRON_STATUS[job.last_status] ??
                                job.last_status)
                              : "не запускалась"}
                        </Badge>
                        <span className="text-xs text-blk-muted">
                          {formatWhen(job.last_start)}
                        </span>
                      </div>
                      {job.last_status === "failed" && job.last_message && (
                        <p className="mt-1 line-clamp-2 text-xs text-[#ff8fae]">
                          {job.last_message}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 text-right text-xs tabular-nums">
                      {formatInt(job.runs_24h)}
                      {job.failed_24h > 0 && (
                        <span className="text-[#ff8fae]">
                          {" "}
                          · ошибок {job.failed_24h}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {h.cron_recent && h.cron_recent.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-xs text-blk-muted hover:text-blk-text">
              Последние 20 запусков
            </summary>
            <ul className="mt-2 flex flex-col gap-1 text-xs">
              {h.cron_recent.map((r, i) => (
                <li key={i} className="flex min-w-0 items-center gap-2">
                  <Badge
                    tone={
                      r.status === "succeeded"
                        ? "good"
                        : r.status === "failed"
                          ? "bad"
                          : "default"
                    }
                  >
                    {CRON_STATUS[r.status] ?? r.status}
                  </Badge>
                  <span className="shrink-0 text-blk-muted tabular-nums">
                    {formatWhen(r.start)}
                  </span>
                  <span className="truncate font-mono">{r.job ?? "—"}</span>
                  {r.end && (
                    <span className="ml-auto shrink-0 text-blk-muted tabular-nums">
                      {formatMs(Date.parse(r.end) - Date.parse(r.start))}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </DevCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <DevCard title="pg_net: ответы за сутки" icon={Database}>
          {h.net === null ? (
            <Empty>
              pg_net не установлен — push будит только клиент и Cron
            </Empty>
          ) : h.net.length === 0 ? (
            <Empty>Запросов не было (pg_net хранит ответы около 6 часов)</Empty>
          ) : (
            <div className="flex flex-wrap gap-2">
              {h.net.map((n) => (
                <Badge key={n.code} tone={netTone(n.code)}>
                  {/^\d+$/.test(n.code) ? `HTTP ${n.code}` : n.code} ×{" "}
                  {formatInt(n.count)}
                </Badge>
              ))}
            </div>
          )}
        </DevCard>
        <DevCard title="Очередь push" icon={BellRing}>
          <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
            <dt className="text-blk-muted">Ждут</dt>
            <dd className="tabular-nums">{formatInt(h.push.waiting)}</dd>
            <dt className="text-blk-muted">Отправляются</dt>
            <dd className="tabular-nums">{formatInt(h.push.sending)}</dd>
            <dt className="text-blk-muted">Повтор после сбоя</dt>
            <dd className="tabular-nums">{formatInt(h.push.retry)}</dd>
            <dt className="text-blk-muted">Отправлено за сутки</dt>
            <dd className="tabular-nums">{formatInt(h.push.sent_24h)}</dd>
          </dl>
        </DevCard>
      </div>
    </div>
  );
}
