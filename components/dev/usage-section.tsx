"use client";

import { Activity, Users } from "lucide-react";
import { devApi } from "@/lib/dev/client";
import type { UsageDay } from "@/lib/dev/types";
import { DailyBars, lastDays } from "./daily-bars";
import {
  DevCard,
  formatInt,
  QueryState,
  ReloadButton,
  Stat,
  useDevQuery,
} from "./ui";

const METRICS: { key: Exclude<keyof UsageDay, "date">; label: string }[] = [
  { key: "grades", label: "Оценки в ведомости" },
  { key: "attendance", label: "Отметки посещаемости" },
  { key: "submissions", label: "Сданные работы" },
  { key: "tests", label: "Пройденные тесты" },
  { key: "notifications", label: "Уведомления в ленте" },
  { key: "push", label: "Отправлено push" },
];

/** Пользователи, активность и действия по дням — только количества. */
export function UsageSection() {
  const q = useDevQuery(devApi.usage);
  const u = q.data;
  if (!u)
    return (
      <QueryState loading={q.loading} error={q.error} onRetry={q.reload} />
    );

  const total =
    (u.roles.student ?? 0) + (u.roles.teacher ?? 0) + (u.roles.admin ?? 0);

  return (
    <div className="flex flex-col gap-5">
      <DevCard
        title="Пользователи"
        icon={Users}
        action={
          <ReloadButton onClick={() => void q.reload()} loading={q.loading} />
        }
      >
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <Stat label="Всего аккаунтов" value={formatInt(total)} />
          <Stat label="Студенты" value={formatInt(u.roles.student ?? 0)} />
          <Stat label="Преподаватели" value={formatInt(u.roles.teacher ?? 0)} />
          <Stat
            label="Администраторы"
            value={formatInt(u.roles.admin ?? 0)}
            hint={`разработчиков ${u.developers}`}
          />
          <Stat
            label="Активны за 24 ч"
            value={formatInt(u.active_24h)}
            hint={
              total ? `${Math.round((u.active_24h / total) * 100)}%` : undefined
            }
          />
          <Stat
            label="Активны за 7 дней"
            value={formatInt(u.active_7d)}
            hint={
              total ? `${Math.round((u.active_7d / total) * 100)}%` : undefined
            }
          />
        </div>
        <p className="mt-3 text-xs text-blk-muted">
          Активность — обновление сессии или вход за период.
        </p>
      </DevCard>

      <DevCard title="Действия по дням · 14 дней" icon={Activity}>
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="mb-5 w-full min-w-[420px] text-left text-sm">
            <thead className="text-xs text-blk-muted">
              <tr>
                <th className="pb-2 font-normal" />
                <th className="pb-2 text-right font-normal">Сегодня</th>
                <th className="pb-2 text-right font-normal">7 дней</th>
                <th className="pb-2 text-right font-normal">14 дней</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-blk-border tabular-nums">
              {METRICS.map(({ key, label }) => {
                const days = u.days.map((d) => ({
                  date: d.date,
                  value: d[key],
                }));
                return (
                  <tr key={key}>
                    <td className="py-2 text-[#c9c9cf]">{label}</td>
                    <td className="py-2 text-right">
                      {formatInt(lastDays(days, 1))}
                    </td>
                    <td className="py-2 text-right">
                      {formatInt(lastDays(days, 7))}
                    </td>
                    <td className="py-2 text-right text-blk-muted">
                      {formatInt(lastDays(days, 14))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {METRICS.map(({ key, label }) => (
            <DailyBars
              key={key}
              title={label}
              days={u.days.map((d) => ({ date: d.date, value: d[key] }))}
            />
          ))}
        </div>
        <p className="mt-3 text-xs text-blk-muted">
          Дни — по времени вуза (Алматы). Оценки — изменения строк ведомости.
        </p>
      </DevCard>
    </div>
  );
}
