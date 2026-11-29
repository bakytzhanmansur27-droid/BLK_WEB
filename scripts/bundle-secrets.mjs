/**
 * Секреты в клиентском бандле: после `next build` ищет в том, что уходит в
 * браузер (.next/static и готовые HTML/RSC страниц), имена серверных ключей
 * и их настоящие значения (process.env + .env*, как их читает Next).
 * Найдено — exit 1.
 *
 *   npm run build && npm run check:secrets
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

/**
 * Чего не должно быть в браузере: секретный ключ Supabase (sb_secret_ + тело
 * ключа — сам префикс есть в коде supabase-js, он проверяет тип ключа) и
 * имена серверных переменных (PUSH_DISPATCH — только _SECRET: константа
 * PUSH_DISPATCH_PATH = "/api/push/dispatch" клиентская).
 */
const MARKERS = [
  /sb_secret_[A-Za-z0-9_-]{8,}/,
  /SUPABASE_SECRET/,
  /VAPID_PRIVATE/,
  /PUSH_DISPATCH_SECRET/,
  /CRON_SECRET/,
  /TELEGRAM_BOT_TOKEN/,
  /GEMINI_(EVAL_)?API_KEY/,
  /SENTRY_AUTH_TOKEN/,
  // Токены Sentry: пользовательский sntryu_ и организации sntrys_
  /sntry[us]_[A-Za-z0-9_+/=-]{16,}/,
];
/** Серверные переменные: их значения ищем дословно */
const SECRET_ENV = /^(?!NEXT_PUBLIC_).*(SECRET|PRIVATE|_KEY|TOKEN|PASSWORD)/;
const MIN_VALUE = 8;

const staticDir = join(root, ".next", "static");
if (!existsSync(staticDir)) {
  console.error("Нет .next/static — сначала npm run build");
  process.exit(1);
}

// Значения — и из process.env, и из каждого .env-файла (как их читает Next):
// сборка могла идти с любыми из них
const { loadEnvConfig } = require("@next/env");
const { loadedEnvFiles } = loadEnvConfig(root, false, {
  info() {},
  error() {},
});
/** KEY=value из текста файла: f.env уже перекрыт process.env */
const parse = (text) =>
  Object.fromEntries(
    [...text.matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=\s*(.*)$/gm)].map(
      (m) => [m[1], m[2].trim().replace(/^(['"])(.*)\1$/, "$2")],
    ),
  );
const sources = [process.env, ...loadedEnvFiles.map((f) => parse(f.contents))];
const secrets = [
  ...new Map(
    sources
      .flatMap((env) => Object.entries(env))
      .filter(
        ([name, value]) =>
          SECRET_ENV.test(name) &&
          typeof value === "string" &&
          value.trim().length >= MIN_VALUE,
      )
      .map(([name, value]) => [value.trim(), { name, value: value.trim() }]),
  ).values(),
];

function* files(dir, test) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p, test);
    else if (test(name)) yield p;
  }
}

const targets = [...files(staticDir, () => true)];
const serverApp = join(root, ".next", "server", "app");
if (existsSync(serverApp))
  targets.push(...files(serverApp, (n) => /\.(html|rsc|body|meta)$/.test(n)));

const found = [];
for (const file of targets) {
  const text = readFileSync(file, "latin1");
  const utf8 = readFileSync(file, "utf8");
  for (const marker of MARKERS)
    if (marker.test(text))
      found.push(`${relative(root, file)}: «${marker.source}»`);

  for (const { name, value } of secrets)
    if (text.includes(value) || utf8.includes(value))
      found.push(`${relative(root, file)}: значение ${name}`);
}

if (found.length) {
  console.error(
    `Секреты в клиентском бандле (${found.length}):\n  ${found.join("\n  ")}`,
  );
  process.exit(1);
}
console.log(
  `check:secrets: OK — ${targets.length} файлов, ${MARKERS.length} имён, ` +
    `${secrets.length} значений серверных переменных (${[...new Set(secrets.map((s) => s.name))].join(", ") || "не заданы"})`,
);
