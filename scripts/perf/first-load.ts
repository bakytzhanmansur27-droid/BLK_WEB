/**
 * Что лежит в JS первого экрана: скрипты, которые Lighthouse скачал при
 * загрузке страницы (.lighthouse/<label>/*.json), разложенные по исходникам
 * из `next experimental-analyze --output` (.next/diagnostics/analyze).
 *
 *   npx next experimental-analyze --output
 *   npx tsx scripts/perf/first-load.ts --label before --page /m/student [--top 40]
 *
 * Сборки анализа и замера должны совпадать (одни и те же имена чанков).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OUT_ROOT as ROOT } from "../support/next-server";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const label = opt("label", "current");
const page = opt("page", "/m/student");
const top = Number(opt("top", "40"));

type Analyze = {
  sources: { parent_source_index?: number; path: string }[];
  chunk_parts: {
    source_index: number;
    output_file_index: number;
    size: number;
    compressed_size: number;
  }[];
  output_files: { filename: string }[];
};

function readAnalyze(route: string): Analyze {
  const file = join(
    ROOT,
    ".next",
    "diagnostics",
    "analyze",
    "data",
    ...route.split("/").filter(Boolean),
    "analyze.data",
  );
  if (!existsSync(file))
    throw new Error(`Нет ${file} — сначала npx next experimental-analyze --output`);
  const buf = readFileSync(file);
  const n = buf.readUInt32BE(0);
  return JSON.parse(buf.subarray(4, 4 + n).toString("utf8"));
}

const lhr = JSON.parse(
  readFileSync(
    join(ROOT, ".lighthouse", label, `${page.replace(/\W+/g, "_")}-1.json`),
    "utf8",
  ),
);
const loaded = new Set<string>(
  (lhr.audits["network-requests"].details.items as { url: string; resourceType?: string }[])
    .filter((r) => r.resourceType === "Script")
    .map((r) => r.url.replace(/^.*\/_next\/static\//, "static/")),
);

const a = readAnalyze(page);
const fullPath = (i: number): string => {
  const parts: string[] = [];
  for (let s: number | undefined = i; s !== undefined; ) {
    parts.unshift(a.sources[s].path);
    s = a.sources[s].parent_source_index;
  }
  return parts.join("");
};

const bySource = new Map<string, number>();
const byGroup = new Map<string, number>();
let total = 0;
for (const part of a.chunk_parts) {
  const out = a.output_files[part.output_file_index].filename.replace(
    /^\[output\]\/\.next\//,
    "",
  );
  if (!loaded.has(out)) continue;
  const path = fullPath(part.source_index);
  total += part.compressed_size;
  bySource.set(path, (bySource.get(path) ?? 0) + part.compressed_size);
  const pkg = /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path)?.[1];
  const group = pkg ?? path.split("/").slice(0, 2).join("/");
  byGroup.set(group, (byGroup.get(group) ?? 0) + part.compressed_size);
}

const kb = (b: number) => `${(b / 1024).toFixed(1)} КБ`;
console.log(`${page}, ${label}: ${loaded.size} скриптов, ~${kb(total)} (сжато)`);
console.log("\nПо пакетам / папкам:");
for (const [g, s] of [...byGroup].sort((x, y) => y[1] - x[1]).slice(0, top))
  console.log(`  ${kb(s).padStart(9)}  ${g}`);
console.log("\nПо файлам:");
for (const [p, s] of [...bySource].sort((x, y) => y[1] - x[1]).slice(0, top))
  console.log(`  ${kb(s).padStart(9)}  ${p}`);
