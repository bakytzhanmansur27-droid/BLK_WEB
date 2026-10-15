/**
 * Сид нагрузки в Supabase staging (секретным ключом staging).
 *
 *   npx tsx scripts/load/seed-staging.ts                 — 600 студентов
 *   npx tsx scripts/load/seed-staging.ts --scale 3000    — 3000 / 15000
 *   npx tsx scripts/load/seed-staging.ts --accounts 2000 — сколько студентов
 *        получат аккаунты (по умолчанию все, но не больше 2000)
 *   npx tsx scripts/load/seed-staging.ts --dry-run       — только объёмы
 *
 * Цель — .env.staging.local (config.ts сверяет с продакшеном и при
 * совпадении завершается). Повторно — только после
 * scripts/load/sql/reset-load.sql в SQL Editor staging.
 * Аккаунты и общий пароль — в scripts/load/.state/accounts.json (.gitignore).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTarget, STATE_DIR } from "./config";
import { assertLooksLikeStaging } from "./prepare";
import { seedLoad } from "./seed-core";
import { restSink } from "./sinks";
import { buildSynthetic, LOAD_INSTITUTION, sizes } from "./synthetic";

function arg(name: string, fallback?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
}

async function main() {
  const scale = Number(arg("scale", "600"));
  const accounts = Number(arg("accounts", String(Math.min(scale, 2000))));
  const weeks = Number(arg("weeks", "4"));
  if (
    !Number.isInteger(scale) ||
    scale < 24 ||
    !Number.isInteger(accounts) ||
    accounts < 0
  )
    throw new Error("--scale ≥ 24 и --accounts ≥ 0 — целые числа");

  console.log(
    `Масштаб: ${JSON.stringify(sizes(scale))}, аккаунтов студентов: ${accounts}, недель: ${weeks}`,
  );
  if (process.argv.includes("--dry-run")) {
    console.log(buildSynthetic({ students: scale, weeks }).counts);
    return;
  }

  const target = loadTarget({ needSecret: true });
  await assertLooksLikeStaging(target);
  const sink = restSink(target.supabaseUrl, target.secretKey);
  if ((await sink.count("groups", LOAD_INSTITUTION)) > 0) {
    console.error(
      "Учреждение нагрузки уже засеяно. Сначала выполните scripts/load/sql/reset-load.sql в SQL Editor staging.",
    );
    process.exit(1);
  }

  const started = Date.now();
  const result = await seedLoad(sink, {
    students: scale,
    accounts,
    weeks,
    log: (l) => console.log(l),
  });
  mkdirSync(STATE_DIR, { recursive: true });
  const file = join(STATE_DIR, "accounts.json");
  writeFileSync(
    file,
    JSON.stringify({ target: target.supabaseUrl, ...result }, null, 1),
  );
  console.log(
    `Готово за ${Math.round((Date.now() - started) / 1000)} с: аккаунтов ${result.students.length} студентов + ${result.teachers.length} преподавателей → ${file}`,
  );
  console.log(
    "Дальше: npx tsx scripts/load/sessions.ts — токены для сценариев.",
  );
}

main().catch((e) => {
  console.error(`Ошибка: ${(e as Error).message}`);
  process.exit(1);
});
