/**
 * Замеры входа для панели #perf на экране входа (components/auth/perf-panel.tsx).
 * Включаются только если в адресе страницы входа есть #perf; без него ничего
 * не пишется и заголовок Server-Timing не запрашивается. Храним только
 * названия шагов, миллисекунды и число запросов к серверу — без логинов,
 * паролей, токенов и адресов.
 */
import { parseServerTiming } from "./server-timing";

const FLAG_KEY = "blk:perf";
const DATA_KEY = "blk:perf-login";

export type LoginPerf = {
  /** performance.timeOrigin + now() в момент нажатия: общая точка отсчёта между страницами */
  t0: number;
  /** Клиентские отметки: шаг → мс от нажатия */
  marks: Record<string, number>;
  /** Server-Timing ответа /api/auth/login: шаг → мс */
  server: [string, number][];
};

function read<T>(storage: Storage, key: string): T | null {
  try {
    return JSON.parse(storage.getItem(key) ?? "null") as T | null;
  } catch {
    return null;
  }
}

/** Страница входа открыта с #perf — режим замеров включён (на вкладку). */
export function perfEnabled(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.location.hash === "#perf") sessionStorage.setItem(FLAG_KEY, "1");
    return sessionStorage.getItem(FLAG_KEY) === "1";
  } catch {
    return window.location.hash === "#perf";
  }
}

export function perfDisable() {
  try {
    sessionStorage.removeItem(FLAG_KEY);
    sessionStorage.removeItem(DATA_KEY);
  } catch {
    // Приватный режим — нечего чистить
  }
}

export function readLoginPerf(): LoginPerf | null {
  try {
    return read<LoginPerf>(sessionStorage, DATA_KEY);
  } catch {
    return null;
  }
}

function write(data: LoginPerf) {
  try {
    sessionStorage.setItem(DATA_KEY, JSON.stringify(data));
  } catch {
    // Приватный режим — панель просто не покажет цифры
  }
}

/** Нажатие «Войти»: начало нового замера. */
export function perfStart() {
  if (!perfEnabled()) return;
  write({
    t0: performance.timeOrigin + performance.now(),
    marks: {},
    server: [],
  });
}

/** Отметка шага: миллисекунды от нажатия. */
export function perfMark(name: string) {
  const data = readLoginPerf();
  if (!data || name in data.marks) return;
  data.marks[name] = Math.round(
    performance.timeOrigin + performance.now() - data.t0,
  );
  write(data);
}

/** Server-Timing ответа входа. */
export function perfServer(header: string | null) {
  const data = readLoginPerf();
  if (!data) return;
  data.server = parseServerTiming(header);
  write(data);
}

/** Заголовок запроса, по которому сервер отдаёт Server-Timing. */
export function perfHeaders(): Record<string, string> {
  return perfEnabled() ? { "x-blk-perf": "1" } : {};
}
