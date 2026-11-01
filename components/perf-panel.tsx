"use client";

import { useEffect, useState } from "react";
import {
  perfDisable,
  perfEnabled,
  perfMark,
  readLoginPerf,
  type LoginPerf,
} from "@/lib/perf/login-perf";

const LABEL: Record<string, string> = {
  parse: "разбор запроса",
  throttle: "лимит попыток (база)",
  auth: "Supabase Auth: пароль и CAPTCHA",
  profile: "роль (база)",
  role: "роль (база, параллельно)",
  record: "запись неудачи",
  total: "всего на сервере",
  boot: "процесс живёт, мс",
  req: "номер запроса процесса",
  captcha: "нажатие → токен CAPTCHA",
  clickToResponse: "нажатие → ответ сервера",
  setSession: "нажатие → сессия в браузере",
  status: "нажатие → app_status получен",
  loaded: "нажатие → данные загружены",
  splash: "нажатие → приветствие",
  cabinet: "нажатие → кабинет готов",
};

/**
 * Панель замеров входа — только при #perf в адресе страницы входа (флаг
 * держится на вкладке, пока не нажать «Закрыть»). Показывает серверные шаги
 * (Server-Timing) и клиентские отметки; на странице кабинета дополняет
 * замер моментом «кабинет готов». Данных пользователя в ней нет.
 */
export function PerfPanel() {
  const [data, setData] = useState<LoginPerf | null>(null);
  const [on, setOn] = useState(true);

  useEffect(() => {
    // Флаг режима — на вкладку (пока не «Закрыть»), если открыли по #perf
    if (!perfEnabled()) return;
    const tick = () => {
      const next = readLoginPerf();
      // Кабинет готов: каркас загрузки исчез, на экране кабинет, а не вход
      if (
        next &&
        !("cabinet" in next.marks) &&
        "splash" in next.marks &&
        !/^\/(login|auth)/.test(window.location.pathname) &&
        document.querySelector("main") &&
        !document.querySelector('main[aria-busy="true"]')
      )
        perfMark("cabinet");
      setData(readLoginPerf());
    };
    tick();
    const poll = setInterval(tick, 300);
    return () => clearInterval(poll);
  }, []);

  if (!on) return null;
  const rows: [string, number][] = [];
  if (data) {
    for (const [name, ms] of data.server)
      rows.push([`сервер · ${LABEL[name] ?? name}`, ms]);
    for (const [name, ms] of Object.entries(data.marks))
      rows.push([`экран · ${LABEL[name] ?? name}`, ms]);
  }
  return (
    <div
      role="status"
      className="fixed bottom-3 left-3 z-[60] max-w-[calc(100vw-1.5rem)] rounded-xl border border-blk-border bg-blk-card/95 p-3 text-[12px] leading-5 text-blk-muted shadow-lg"
    >
      <div className="flex items-center justify-between gap-6">
        <span className="font-medium text-blk-text">Замеры входа</span>
        <button
          type="button"
          onClick={() => {
            perfDisable();
            setOn(false);
          }}
          className="text-blk-accent"
        >
          Закрыть
        </button>
      </div>
      {rows.length === 0 ? (
        <p className="mt-1">Нажмите «Войти» — здесь появятся цифры.</p>
      ) : (
        <table className="mt-1 tabular-nums">
          <tbody>
            {rows.map(([name, ms]) => (
              <tr key={name}>
                <td className="pr-4">{name}</td>
                <td className="text-right text-blk-text">
                  {Math.round(ms)}
                  {name.includes("номер запроса") ? "" : " мс"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
