/**
 * Размер и время cabinet_snapshot на больших данных: студент и преподаватель
 * синтетического учреждения нагрузочного теста (staging, scripts/load —
 * npm run load:seed, аккаунты — scripts/load/.state/accounts.json). Два
 * входа и по три вызова снимка — не нагрузка. По таблицам — сколько строк
 * и байт JSON: что весит в снимке первого экрана.
 *
 *   npx tsx scripts/perf/snapshot-size.ts [--label before]
 */
import { createClient } from "@supabase/supabase-js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTarget, STATE_DIR } from "../load/config";
import type { LoadAccounts } from "../load/seed-core";

const label = (() => {
  const i = process.argv.indexOf("--label");
  return i > 0 ? process.argv[i + 1] : "current";
})();
const CAPTCHA_TOKEN = "XXXX.DUMMY.TOKEN.XXXX";

async function main() {
  const target = loadTarget({ needSecret: false });
  const file = join(STATE_DIR, "accounts.json");
  if (!existsSync(file))
    throw new Error(
      "Нет scripts/load/.state/accounts.json — npm run load:seed",
    );
  const accounts = JSON.parse(readFileSync(file, "utf8")) as LoadAccounts & {
    password: string;
  };
  const out: Record<string, unknown> = {};
  for (const [role, account] of [
    ["student", accounts.students[0]],
    ["teacher", accounts.teachers[0]],
  ] as const) {
    const client = createClient(target.supabaseUrl, target.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { error } = await client.auth.signInWithPassword({
      email: account.email,
      password: accounts.password,
      options: { captchaToken: CAPTCHA_TOKEN },
    });
    if (error) throw new Error(`вход ${role}: ${error.message}`);
    const times: number[] = [];
    let data: Record<string, unknown[]> = {};
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      const res = await client.rpc("cabinet_snapshot", { p_keys: null });
      times.push(Math.round(performance.now() - t));
      if (res.error) throw new Error(`cabinet_snapshot: ${res.error.message}`);
      data = res.data as Record<string, unknown[]>;
    }
    const tables = Object.entries(data)
      .map(([k, rows]) => ({
        table: k,
        rows: rows.length,
        kb: Math.round((JSON.stringify(rows).length / 1024) * 10) / 10,
      }))
      .sort((a, b) => b.kb - a.kb);
    const total = Math.round(JSON.stringify(data).length / 1024);
    out[role] = { ms: times, kb: total, tables };
    console.log(`\n${role}: ${times.join(" / ")} мс, ${total} КБ JSON`);
    for (const t of tables.slice(0, 10))
      console.log(`  ${t.table}: ${t.rows} строк, ${t.kb} КБ`);
    await client.auth.signOut({ scope: "local" });
  }
  writeFileSync(
    join(__dirname, "..", "..", "docs", "perf", `snapshot-${label}.json`),
    JSON.stringify(out, null, 1),
  );
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
