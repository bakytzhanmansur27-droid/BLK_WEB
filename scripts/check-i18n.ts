/**
 * npm run check:i18n — словари и код согласованы (docs/i18n.md).
 * Ошибки (выход 1): ключ из кода не найден в ru; ключа ru нет в kk или en;
 * лишние ключи в kk / en; неиспользуемые ключи ru; разные {параметры};
 * tr() при загрузке модуля. --report: ещё строки кириллицы вне словаря.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import ts from "typescript";
import { bundleMessages } from "../lib/i18n/catalog";
import { type Bundle, BUNDLES, LOCALES, SECTIONS } from "../lib/i18n/config";
import { valueKey } from "../lib/i18n/values";

const ROOTS = ["app", "components", "lib", "proxy.ts"];
const SKIP = /(^|[\\/])(node_modules|messages)([\\/]|$)/;
const MESSAGES = "lib/i18n/messages";

const errors: string[] = [];
const report = process.argv.includes("--report");

const readDict = (lang: string, section: string) => {
  const raw = JSON.parse(
    readFileSync(join(MESSAGES, lang, `${section}.json`), "utf8"),
  ) as Record<string, string>;
  return Object.fromEntries(
    Object.entries(raw).map(([k, v]) => [`${section}.${k}`, v]),
  );
};
const dict = (lang: string): Record<string, string> =>
  Object.assign({}, ...SECTIONS.map((s) => readDict(lang, s)));

function sources(path: string): string[] {
  if (SKIP.test(path)) return [];
  if (statSync(path).isFile()) return /\.tsx?$/.test(path) ? [path] : [];
  return readdirSync(path).flatMap((name) => sources(join(path, name)));
}

const used = new Set<string>();
const prefixes: string[] = [];
let cyrillicLines = 0;
const perArea = new Map<string, number>();

function isInsideFunction(node: ts.Node): boolean {
  for (let p = node.parent; p; p = p.parent)
    if (
      ts.isFunctionLike(p) ||
      ts.isClassLike(p)
    )
      return true;
  return false;
}

// Таблицы lazyMap / lazyList: читать их при загрузке модуля — то же, что tr()
const lazyNames = new Set<string>();
for (const file of ROOTS.flatMap(sources))
  for (const m of readFileSync(file, "utf8").matchAll(
    /const (\w+)(?::[^=\n]+)? = lazy(?:Map|List)\(/g,
  ))
    lazyNames.add(m[1]);

/** TABS.map((t) => t.id): идентификаторы от языка не зависят. */
const isIdsOnly = (node: ts.Node) =>
  /^\w+\.map\(\((\w+)\) => \1\.(id|key)\)/.test(
    node.parent.parent?.getText() ?? "",
  );

for (const file of ROOTS.flatMap(sources)) {
  if (file.replaceAll("\\", "/").startsWith("lib/i18n/")) continue;
  const text = readFileSync(file, "utf8");
  const tree = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "tr"
    ) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) used.add(arg.text);
      else if (arg && ts.isTemplateExpression(arg))
        prefixes.push(arg.head.text);
      else errors.push(`${file}: tr() с нелитеральным ключом`);
      if (!isInsideFunction(node))
        errors.push(`${file}: tr() при загрузке модуля (${arg?.getText()})`);
    }
    if (
      ts.isIdentifier(node) &&
      lazyNames.has(node.text) &&
      !isInsideFunction(node) &&
      !ts.isImportSpecifier(node.parent) &&
      !ts.isExportSpecifier(node.parent) &&
      !(ts.isVariableDeclaration(node.parent) && node.parent.name === node) &&
      !isIdsOnly(node) &&
      !new RegExp(`^(export )?const ${node.text}\\b[^=\\n]*= (?!lazy)`, "m").test(text)
    )
      errors.push(`${file}: таблица ${node.text} при загрузке модуля`);
    // Ключи, собранные в таблицы: i18nKey("student.x")
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ["i18nKey", "pageMetadata", "translation"].includes(node.expression.text)
    ) {
      const [arg] = node.arguments;
      if (arg && ts.isStringLiteralLike(arg)) used.add(arg.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  if (report) {
    const noComments = text
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|\s)\/\/.*$/gm, "");
    const lines = noComments.split("\n").filter((l) => /[А-Яа-яЁё]/.test(l));
    if (lines.length) {
      cyrillicLines += lines.length;
      perArea.set(file, lines.length);
    }
  }
}

// Браузер получает только разделы своего набора: ключ чужого раздела там — пустая
// строка. Компонент, общий для ролей, должен брать ключи из common / errors.
const ENTRIES: Record<Exclude<Bundle, "login">, string[]> = {
  base: [
    "app/layout.tsx",
    "app/error.tsx",
    "app/global-error.tsx",
    "app/login",
    "app/auth",
    "app/maintenance",
    "app/suspended",
    "app/verify",
    "app/dev",
  ],
  student: ["app/layout.tsx", "app/student", "app/m/student", "app/m/attend"],
  teacher: ["app/layout.tsx", "app/teacher", "app/m/teacher"],
  admin: ["app/layout.tsx", "app/(dashboard)"],
};

function resolveImport(from: string, spec: string): string | null {
  const base = spec.startsWith("@/")
    ? spec.slice(2)
    : spec.startsWith(".")
      ? join(dirname(from), spec)
      : null;
  if (!base) return null;
  return (
    [".ts", ".tsx", "/index.ts", "/index.tsx", ""]
      .map((ext) => base + ext)
      .find((p) => existsSync(p) && statSync(p).isFile()) ?? null
  );
}

/** Ключи tr() и импорты файла (статические и import(), без import type). */
function scan(file: string) {
  const tree = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const keys: string[] = [];
  const imports: string[] = [];
  const visit = (node: ts.Node) => {
    if (
      ts.isImportDeclaration(node) &&
      !node.importClause?.isTypeOnly &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      imports.push(node.moduleSpecifier.text);
    if (ts.isExportDeclaration(node) && node.moduleSpecifier)
      imports.push((node.moduleSpecifier as ts.StringLiteral).text);
    if (ts.isCallExpression(node)) {
      const [arg] = node.arguments;
      if (
        node.expression.kind === ts.SyntaxKind.ImportKeyword &&
        arg &&
        ts.isStringLiteralLike(arg)
      )
        imports.push(arg.text);
      if (
        ts.isIdentifier(node.expression) &&
        ["tr", "translation"].includes(node.expression.text) &&
        arg &&
        ts.isStringLiteralLike(arg)
      )
        keys.push(arg.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return { keys, imports };
}

const scanned = new Map<string, ReturnType<typeof scan>>();
function bundleKeys(bundle: Exclude<Bundle, "login">) {
  const seen = new Set<string>();
  const stack = ENTRIES[bundle].flatMap(sources);
  const found = new Map<string, string>();
  while (stack.length) {
    const file = stack.pop() as string;
    const id = file.replaceAll("\\", "/");
    if (seen.has(id) || id.startsWith("lib/i18n/")) continue;
    seen.add(id);
    if (!scanned.has(id)) scanned.set(id, scan(file));
    const { keys, imports } = scanned.get(id)!;
    for (const key of keys) found.set(key, id);
    for (const spec of imports) {
      const next = resolveImport(file, spec);
      if (next) stack.push(next);
    }
  }
  return found;
}

// Что браузер получит на самом деле: ключ, который использует код набора, —
// непустая строка в скрипте словаря этого набора на каждом языке
// (bundleMessages — те же данные, что app/i18n/[file]/route.ts)
for (const bundle of Object.keys(ENTRIES) as Exclude<Bundle, "login">[]) {
  const allowed = BUNDLES[bundle] as readonly string[];
  const shipped = Object.fromEntries(
    LOCALES.map((lang) => [lang, bundleMessages(lang, bundle)]),
  );
  for (const [key, file] of bundleKeys(bundle)) {
    if (!allowed.includes(key.split(".")[0])) {
      errors.push(`чужой раздел в наборе ${bundle}: ${key} (${file})`);
      continue;
    }
    for (const lang of LOCALES)
      if (!shipped[lang][key]?.trim())
        errors.push(`пусто в словаре ${lang}-${bundle}: ${key} (${file})`);
  }
}

const ru = dict("ru");
const placeholders = (text: string) =>
  [...text.matchAll(/\{(\w+)(?:,\s*plural)?/g)].map((m) => m[1]).sort();

for (const key of used)
  if (!(key in ru)) errors.push(`нет в ru: ${key}`);
// Пустой русский текст не заменится запасным — на экране будет пустота
for (const [key, text] of Object.entries(ru))
  if (!text.trim()) errors.push(`пусто в ru: ${key}`);
for (const key of Object.keys(ru))
  if (
    !used.has(key) &&
    !prefixes.some((p) => p && key.startsWith(p)) &&
    !key.startsWith("emails.") &&
    !key.startsWith("common.value.")
  )
    errors.push(`не используется: ${key}`);
// common.value.* ищет valueLabel() по хэшу текста (lib/i18n/values.ts)
for (const [key, text] of Object.entries(ru))
  if (key.startsWith("common.value.") && valueKey(text) !== key)
    errors.push(`нет в ru: значение «${text}» должно лежать под ${valueKey(text)}`);

for (const lang of ["kk", "en"]) {
  const other = dict(lang);
  let same = 0;
  for (const [key, text] of Object.entries(ru)) {
    if (!other[key]) {
      errors.push(`нет в ${lang}: ${key}`);
      continue;
    }
    if (other[key] === text && /[А-Яа-яЁё]/.test(text)) same++;
    const a = [...new Set(placeholders(text))].join();
    const b = [...new Set(placeholders(other[key]))].join();
    if (a !== b)
      errors.push(`${lang}: параметры ${key}: ru {${a}} ≠ {${b}}`);
  }
  for (const key of Object.keys(other))
    if (!(key in ru)) errors.push(`лишний в ${lang}: ${key}`);
  if (same) console.log(`${lang}: совпадает с русским — ${same}`);
}

console.log(`Ключей ru: ${Object.keys(ru).length}, в коде: ${used.size}`);
if (report) {
  console.log(`Строк кириллицы вне словаря: ${cyrillicLines}`);
  for (const [file, n] of [...perArea].sort((a, b) => b[1] - a[1]))
    console.log(`${String(n).padStart(5)} ${file}`);
}
if (errors.length) {
  const counts = new Map<string, number>();
  for (const e of errors) {
    const kind = e.split(":")[0].replace(/^.*\.tsx?$/, "код");
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  for (const e of errors.slice(0, 2000)) console.error(e);
  if (errors.length > 200) console.error(`… и ещё ${errors.length - 200}`);
  console.error(
    [...counts].map(([k, n]) => `${k}: ${n}`).join(", "),
  );
  process.exit(1);
}
console.log("check:i18n: ok");
