/**
 * Server-Timing для /api/auth/login: сколько занял каждый шаг на сервере.
 * Заголовок отдаётся только на запрос с `x-blk-perf: 1` (его шлёт форма входа
 * при #perf в адресе) — обычным пользователям он не нужен. В нём только
 * названия шагов и миллисекунды: ни логинов, ни токенов, ни адресов.
 *
 * Холодный старт: `boot` — сколько живёт процесс (мс), `req` — номер запроса
 * к нему. Первый запрос после простоя — req = 1 и небольшой boot.
 */
export const PERF_HEADER = "x-blk-perf";

const bootedAt = Date.now();
let served = 0;

export type StepTimer = {
  /** Выполнить шаг и записать его длительность (и при ошибке тоже). */
  step<T>(name: string, run: () => PromiseLike<T>): Promise<T>;
  /** Записать готовую длительность (шаг, который шёл параллельно). */
  add(name: string, ms: number): void;
  /** Значение заголовка Server-Timing. */
  header(): string;
};

export function stepTimer(): StepTimer {
  const t0 = performance.now();
  const request = ++served;
  const steps: [string, number][] = [];
  const add = (name: string, ms: number) => steps.push([name, ms]);
  return {
    add,
    async step(name, run) {
      const start = performance.now();
      try {
        return await run();
      } finally {
        add(name, performance.now() - start);
      }
    },
    header() {
      const parts = steps.map(([name, ms]) => `${name};dur=${ms.toFixed(1)}`);
      parts.push(`total;dur=${(performance.now() - t0).toFixed(1)}`);
      parts.push(`boot;dur=${Date.now() - bootedAt}`);
      parts.push(`req;dur=${request}`);
      return parts.join(", ");
    },
  };
}

/** Разбор значения Server-Timing: [имя, число][] (для панели #perf). */
export function parseServerTiming(value: string | null): [string, number][] {
  if (!value) return [];
  return value
    .split(",")
    .map((part) => {
      const [name, ...params] = part.trim().split(";");
      const dur = params.find((p) => p.trim().startsWith("dur="));
      return [name, dur ? Number(dur.trim().slice(4)) : NaN] as [
        string,
        number,
      ];
    })
    .filter(([name, ms]) => name && Number.isFinite(ms));
}
