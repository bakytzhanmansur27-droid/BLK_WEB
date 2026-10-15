/**
 * Куда смотрят скрипты нагрузки — проверить перед работой:
 *
 *   npm run load:target
 *
 * Печатает хосты цели (без ключей), сверяет с продакшеном (config.ts),
 * проверяет, что база — пустой staging с миграциями (assertLooksLikeStaging),
 * и показывает, засеяно ли учреждение нагрузки.
 */
import { loadTarget } from "./config";
import { admin, assertLooksLikeStaging } from "./prepare";
import { LOAD_INSTITUTION } from "./synthetic";

async function main() {
  const t = loadTarget({ needSecret: true });
  await assertLooksLikeStaging(t);
  const { count } = await admin(t)
    .from("students")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", LOAD_INSTITUTION);
  const { error: statsError } = await admin(t).rpc("load_test_stats");
  console.log(`База — staging: миграции применены, учреждение №1 пустое.`);
  console.log(
    `Учреждение нагрузки: ${count ? `${count} студентов` : "не засеяно"}.`,
  );
  console.log(
    `load_test_stats(): ${statsError ? `нет (${statsError.message.slice(0, 80)}) — выполните scripts/load/sql/load-stats.sql после сида` : "есть"}.`,
  );
}

main().catch((e) => {
  console.error(`\n${(e as Error).message}\n`);
  process.exit(1);
});
