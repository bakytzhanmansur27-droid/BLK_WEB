/**
 * Метрики Supabase (Prometheus): CPU, память, соединения, диск — с
 * https://<ref>.supabase.co/customer/v1/privileged/metrics, Basic Auth
 * service_role : секретный ключ (https://supabase.com/docs/guides/telemetry/metrics).
 * Только staging (config.ts). Без ключей в выводе.
 *
 *   npx tsx scripts/load/metrics.ts            — выбранные ряды сейчас
 */
import { loadTarget, type Target } from "./config";

/** Ряды, которые нужны отчёту (остальные ~200 — в сыром виде не храним). */
const KEEP =
  /^(node_cpu_seconds_total|node_load1|node_memory_MemAvailable_bytes|node_memory_MemTotal_bytes|pg_stat_database_num_backends|pg_settings_max_connections|pg_database_size_bytes|node_filesystem_avail_bytes|node_filesystem_size_bytes|supavisor|pgbouncer|realtime|pg_stat_activity_count)/;

export async function scrapeMetrics(
  t: Target,
): Promise<Record<string, number> | { unavailable: string }> {
  const res = await fetch(`${t.supabaseUrl}/customer/v1/privileged/metrics`, {
    headers: {
      Authorization: `Basic ${Buffer.from(`service_role:${t.secretKey}`).toString("base64")}`,
    },
  }).catch((e: Error) => e);
  if (res instanceof Error) return { unavailable: res.message };
  if (!res.ok) return { unavailable: `HTTP ${res.status}` };
  const out: Record<string, number> = {};
  for (const line of (await res.text()).split("\n")) {
    if (!line || line.startsWith("#") || !KEEP.test(line)) continue;
    const i = line.lastIndexOf(" ");
    const value = Number(line.slice(i + 1));
    if (Number.isFinite(value)) out[line.slice(0, i)] = value;
  }
  return out;
}

/** Доля занятости CPU между двумя снимками (по node_cpu_seconds_total). */
export function cpuBusy(
  a: Record<string, number>,
  b: Record<string, number>,
): number | null {
  let busy = 0;
  let total = 0;
  for (const [k, v] of Object.entries(b)) {
    if (!k.startsWith("node_cpu_seconds_total")) continue;
    const d = v - (a[k] ?? v);
    total += d;
    if (!/mode="idle"/.test(k) && !/mode="iowait"/.test(k)) busy += d;
  }
  return total > 0 ? busy / total : null;
}

if (require.main === module)
  (async () => {
    const t = loadTarget({ needSecret: true });
    const m = await scrapeMetrics(t);
    if ("unavailable" in m) return console.log(`Metrics API: ${m.unavailable}`);
    const names = [
      ...new Set(Object.keys(m).map((k) => k.replace(/\{.*$/, ""))),
    ];
    console.log(
      `Рядов: ${Object.keys(m).length}; метрики: ${names.join(", ")}`,
    );
    for (const [k, v] of Object.entries(m))
      if (
        /MemAvailable|MemTotal|max_connections|num_backends|load1|database_size/.test(
          k,
        )
      )
        console.log(k, v);
    const cpus = new Set(
      Object.keys(m)
        .filter((k) => k.startsWith("node_cpu_seconds_total"))
        .map((k) => /cpu="(\d+)"/.exec(k)?.[1]),
    );
    console.log(`CPU ядер: ${cpus.size}`);
  })();
