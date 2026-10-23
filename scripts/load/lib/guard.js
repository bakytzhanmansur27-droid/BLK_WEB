/**
 * Защита нагрузочных скриптов от продакшена — общая для k6 (scripts/load/*.js)
 * и Node (scripts/load/*.ts). Чистый ES-модуль: без Node API и глобального URL
 * (в k6 его может не быть).
 *
 * Цель берётся ТОЛЬКО из .env.staging.local, переменными STAGING_* (не
 * NEXT_PUBLIC_*: так значения продакшена из .env.local не подхватятся по
 * ошибке). Продакшен — что угодно из списка:
 *   - сайт blk-web-iota.vercel.app (PRODUCTION_SITES);
 *   - PROD_SUPABASE_URL / PROD_SITE_URL из .env.staging.local (через запятую);
 *   - NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SITE_URL из .env.local, если это
 *     не localhost (файл читает скрипт, значения нигде не печатаются).
 * Цель на localhost (supabase start) разрешена всегда. Не локальная цель при
 * неизвестном адресе Supabase продакшена — отказ: сравнивать не с чем.
 */

export const PRODUCTION_SITES = ["blk-web-iota.vercel.app"];

/**
 * Потолок одновременных пользователей (VU) ступени. На Free у Supabase —
 * 200 одновременных подключений Realtime на проект (Concurrent Peak
 * Connections; превышение — ограничение проекта), а в кабинете каждый
 * вошедший держит одно; 150 оставляет запас под живых пользователей и E2E.
 * Действует на все сценарии: проверяют и run.ts, и сам k6 (lib/config.js).
 */
export const MAX_CONCURRENT = 150;

/** Бросает Error, если ступень больше MAX_CONCURRENT. */
export function assertConcurrency(vus) {
  const n = Number(vus);
  if (!Number.isInteger(n) || n < 1)
    throw new Error(
      `STOP: число одновременных пользователей — целое > 0 (${vus})`,
    );
  if (n > MAX_CONCURRENT)
    throw new Error(
      `STOP: ${n} одновременных пользователей > ${MAX_CONCURRENT} — лимит Realtime Free-тарифа Supabase (200 на проект). Ступени — не больше ${MAX_CONCURRENT}.`,
    );
  return n;
}

/** KEY=value из текста .env (без подстановок; кавычки снимаются). */
export function parseEnv(text) {
  const out = {};
  if (!text) return out;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    const q = /^(['"])(.*)\1$/.exec(value);
    if (q) value = q[2];
    else value = value.replace(/\s+#.*$/, "");
    out[m[1]] = value;
  }
  return out;
}

/** Хост адреса в нижнем регистре, без порта и пути; null — не адрес. */
export function hostOf(url) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^:/?#]+)/i.exec(
    String(url || "").trim(),
  );
  return m ? m[1].toLowerCase().replace(/\.$/, "") : null;
}

const LOCAL =
  /^(localhost|127(?:\.\d{1,3}){3}|\[::1\]|::1|0\.0\.0\.0|host\.docker\.internal)$/;
export const isLocalHost = (host) => !!host && LOCAL.test(host);

const list = (v) =>
  String(v || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Хосты продакшена. envLocal — разобранный .env.local (может быть пустым),
 * staging — разобранный .env.staging.local.
 */
export function productionHosts(envLocal, staging) {
  const supabase = new Set();
  const site = new Set(PRODUCTION_SITES);
  const add = (set, url) => {
    const h = hostOf(url);
    if (h && !isLocalHost(h)) set.add(h);
  };
  for (const u of list(staging.PROD_SUPABASE_URL)) add(supabase, u);
  for (const u of list(staging.PROD_SITE_URL)) add(site, u);
  add(supabase, envLocal.NEXT_PUBLIC_SUPABASE_URL);
  add(site, envLocal.NEXT_PUBLIC_SITE_URL);
  return { supabase, site };
}

/**
 * Бросает Error, если цель — продакшен или проверить нельзя. target:
 * { supabaseUrl, siteUrl? }. Возвращает "local" | "staging".
 */
export function assertNotProduction(target, prod) {
  const sb = hostOf(target.supabaseUrl);
  if (!sb)
    throw new Error(
      "STAGING_SUPABASE_URL не задан в .env.staging.local — см. docs/load-test-setup.md",
    );
  const local = isLocalHost(sb);
  if (!local) {
    if (prod.supabase.has(sb))
      throw new Error(
        "STOP: STAGING_SUPABASE_URL совпадает с Supabase продакшена. Нагрузка на продакшен запрещена.",
      );
    if (prod.supabase.size === 0)
      throw new Error(
        "STOP: неизвестен адрес Supabase продакшена — не с чем сверить цель. Укажите PROD_SUPABASE_URL в .env.staging.local.",
      );
  }
  const site = hostOf(target.siteUrl);
  if (site && !isLocalHost(site)) {
    if (prod.site.has(site))
      throw new Error(
        "STOP: STAGING_SITE_URL — сайт продакшена. Нужен адрес Preview-деплоя ветки load-test.",
      );
  }
  return local ? "local" : "staging";
}
