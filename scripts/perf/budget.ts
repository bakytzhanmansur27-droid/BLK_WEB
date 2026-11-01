/**
 * Бюджет JS первой загрузки по маршрутам — из итогов next build
 * (.next/diagnostics/route-bundle-stats.json: чанки первой загрузки каждого
 * маршрута). Next 16 больше не печатает размеры в таблице сборки, поэтому
 * размер считаем сами: сумма чанков, сжатых gzip (как их отдаёт сервер).
 *
 *   npm run build && npm run perf:budget
 *   npm run perf:budget -- --write   — записать бюджет: текущее + 10 %
 *
 * Бюджет — scripts/perf/budget.json (КБ gzip). Маршрут больше бюджета или
 * новый маршрут без бюджета — ошибка. API-маршруты и картинки не считаются.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const ROOT = join(__dirname, "..", "..");
const STATS = join(ROOT, ".next", "diagnostics", "route-bundle-stats.json");
const BUDGET = join(__dirname, "budget.json");
const MARGIN = 1.1;

type Stat = {
  route: string;
  firstLoadUncompressedJsBytes: number;
  firstLoadChunkPaths: string[];
};

if (!existsSync(STATS)) {
  console.error(
    "Нет .next/diagnostics/route-bundle-stats.json — сначала next build",
  );
  process.exit(1);
}

const pageRoute = (r: string) =>
  !r.startsWith("/api/") &&
  !/\.(png|ico|txt|xml|webmanifest)$|opengraph-image|^\/_/.test(r);

const gzipCache = new Map<string, number>();
function gzipSize(file: string): number {
  let size = gzipCache.get(file);
  if (size === undefined) {
    size = gzipSync(readFileSync(join(ROOT, file))).length;
    gzipCache.set(file, size);
  }
  return size;
}

const stats = (JSON.parse(readFileSync(STATS, "utf8")) as Stat[]).filter((s) =>
  pageRoute(s.route),
);
const current: Record<string, number> = {};
for (const s of stats)
  current[s.route] =
    Math.round(
      (s.firstLoadChunkPaths
        .map((p) => p.replace(/\\/g, "/"))
        .reduce((sum, p) => sum + gzipSize(p), 0) /
        1024) *
        10,
    ) / 10;

const routes = Object.keys(current).sort();

if (process.argv.includes("--write")) {
  const budget = Object.fromEntries(
    routes.map((r) => [r, Math.ceil(current[r] * MARGIN)]),
  );
  writeFileSync(BUDGET, JSON.stringify(budget, null, 2) + "\n");
  console.log(
    `Бюджет записан: scripts/perf/budget.json (${routes.length} маршрутов, +10 %)`,
  );
  process.exit(0);
}

const budget: Record<string, number> = existsSync(BUDGET)
  ? JSON.parse(readFileSync(BUDGET, "utf8"))
  : {};
let failed = 0;
console.log("маршрут | JS первой загрузки, КБ gzip | бюджет | ");
for (const r of routes) {
  const limit = budget[r];
  const over = limit === undefined || current[r] > limit;
  if (over) failed++;
  console.log(
    `${r} | ${current[r]} | ${limit ?? "нет"} | ${limit === undefined ? "НЕТ БЮДЖЕТА" : over ? "ПРЕВЫШЕН" : "ok"}`,
  );
}
if (failed) {
  console.error(
    `\n${failed} маршрут(ов) вне бюджета. Уменьшите JS первой загрузки или, если рост оправдан, обновите бюджет: npm run perf:budget -- --write`,
  );
  process.exit(1);
}
console.log("\nВсе маршруты в бюджете.");
