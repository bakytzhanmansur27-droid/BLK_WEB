"use client";

import { Cpu, Gauge, Sparkles } from "lucide-react";
import { devApi } from "@/lib/dev/client";
import { DailyBars, lastDays } from "./daily-bars";
import {
  Badge,
  DevCard,
  Empty,
  formatInt,
  formatMs,
  QueryState,
  ReloadButton,
  Stat,
  useDevQuery,
} from "./ui";

const FEATURE_LABEL: Record<string, string> = {
  blink: "Blink",
  "generate-test": "Создать с ИИ",
};

const percent = (part: number, total: number) =>
  total ? `${Math.round((part / total) * 100)}%` : "—";

/** Журнал ai_usage: без пользователей и текстов — объёмы, ошибки, задержка. */
export function AiSection() {
  const q = useDevQuery(devApi.ai);
  const a = q.data;
  if (!a)
    return (
      <QueryState loading={q.loading} error={q.error} onRetry={q.reload} />
    );

  // Все счётчики — по исходу ai_usage_outcome() (кто ответил — по fallback_used)
  const d = a.last24;
  const answered = d.primary_answers + d.fallback_answers;
  const series = (
    key: "requests" | "errors" | "overloaded" | "primary" | "fallback",
  ) => a.days.map((day) => ({ date: day.date, value: day[key] }));
  const sum = (key: "requests" | "errors") => lastDays(series(key), 14);

  return (
    <div className="flex flex-col gap-5">
      <DevCard
        title="За последние 24 часа"
        icon={Sparkles}
        action={
          <ReloadButton onClick={() => void q.reload()} loading={q.loading} />
        }
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Запросов"
            value={formatInt(d.requests)}
            hint={`ввод ${formatInt(d.input_chars)} · ответ ${formatInt(d.output_chars)} симв.`}
          />
          <Stat
            label="Ошибки"
            value={formatInt(d.errors)}
            tone={d.errors ? "bad" : "good"}
            hint={`«перегружен» ${formatInt(d.overloaded_refusals)} · прочие ${formatInt(d.errors - d.overloaded_refusals)}`}
          />
          <Stat
            label="Ответы запасной модели"
            value={percent(d.fallback_answers, answered)}
            tone={
              answered && d.fallback_answers / answered > 0.2
                ? "warn"
                : "default"
            }
            hint={`${formatInt(d.fallback_answers)} из ${formatInt(answered)} ответов`}
          />
          <Stat
            label="Средняя задержка"
            value={formatMs(d.latency_ms)}
            hint={`95% быстрее ${formatMs(d.latency_p95_ms)}`}
          />
        </div>
      </DevCard>

      <DevCard title="Модели и лимиты Google · 24 ч" icon={Gauge}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat
            label="Ответила основная"
            value={formatInt(d.primary_answers)}
            hint={`первая модель функции (Blink — flash-lite, тесты — 3.8-flash) · ${formatMs(d.latency_primary_ms)}`}
          />
          <Stat
            label="Ответила запасная"
            value={formatInt(d.fallback_answers)}
            tone={d.fallback_answers ? "warn" : "default"}
            hint={`задержка ${formatMs(d.latency_fallback_ms)} (с ожиданием первой)`}
          />
          <Stat
            label="Ответов 429"
            value={formatInt(d.http_429)}
            tone={d.http_429 ? "warn" : "good"}
            hint="квота / частота запросов; модель на паузе до сброса"
          />
          <Stat
            label="Отказы «перегружен»"
            value={formatInt(d.overloaded_refusals)}
            tone={d.overloaded_refusals ? "bad" : "good"}
            hint="не ответила ни одна модель, лимит пользователя не списан"
          />
        </div>
      </DevCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <DevCard title="По функциям · 24 ч" icon={Cpu}>
          {a.features.length === 0 ? (
            <Empty>Запросов к ИИ не было</Empty>
          ) : (
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-blk-muted">
                <tr>
                  <th className="pb-2 font-normal">Функция</th>
                  <th className="pb-2 text-right font-normal">Запросов</th>
                  <th className="pb-2 text-right font-normal">Ошибок</th>
                  <th className="pb-2 text-right font-normal">Задержка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-blk-border tabular-nums">
                {a.features.map((f) => (
                  <tr key={f.feature}>
                    <td className="py-2">
                      {FEATURE_LABEL[f.feature] ?? f.feature}
                    </td>
                    <td className="py-2 text-right">{formatInt(f.requests)}</td>
                    <td
                      className={`py-2 text-right ${f.errors ? "text-[#ff8fae]" : ""}`}
                    >
                      {formatInt(f.errors)}
                    </td>
                    <td className="py-2 text-right">
                      {formatMs(f.latency_ms)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </DevCard>
        <DevCard title="Модели · 24 ч" icon={Cpu}>
          {a.models.length === 0 ? (
            <Empty>Запросов к ИИ не было</Empty>
          ) : (
            <div className="flex flex-wrap gap-2">
              {a.models.map((m) => (
                <Badge key={m.model} tone="default">
                  <span className="font-mono">{m.model}</span> ×{" "}
                  {formatInt(m.requests)} · ответов {formatInt(m.answers)}
                  {m.answers ? ` · ${formatMs(m.latency_ms)}` : ""}
                </Badge>
              ))}
            </div>
          )}
        </DevCard>
      </div>

      <DevCard title="По дням · 14 дней" icon={Sparkles}>
        <div className="grid gap-3 sm:grid-cols-2">
          <DailyBars
            title="Запросы"
            days={series("requests")}
            summary={`всего ${formatInt(sum("requests"))}`}
          />
          <DailyBars
            title="Ошибки"
            days={series("errors")}
            summary={`${percent(sum("errors"), sum("requests"))} запросов`}
          />
          <DailyBars
            title="Отказы «ИИ перегружен»"
            days={series("overloaded")}
          />
          <DailyBars
            title="Ответила основная модель"
            days={series("primary")}
          />
          <DailyBars
            title="Ответила запасная модель"
            days={series("fallback")}
          />
          <DailyBars
            title="Средняя задержка"
            days={a.days.map((day) => ({
              date: day.date,
              value: day.latency_ms,
            }))}
            format={(v) => formatMs(v)}
          />
        </div>
      </DevCard>
    </div>
  );
}
