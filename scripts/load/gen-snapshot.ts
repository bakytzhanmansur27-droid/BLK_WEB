/**
 * Запросы снимка кабинета для k6 — из того же описания, что читает
 * приложение (SNAPSHOT_TABLES / COLUMNS / REALTIME_TABLES в lib/data). Так
 * S1 повторяет ровно то, что делает /m/student, и не расходится с кодом
 * (scripts/load-guard.test.ts сверяет файл с генератором).
 *
 *   npx tsx scripts/load/gen-snapshot.ts
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { INBOX_LIMIT } from "../../lib/data/inbox";
import { REALTIME_TABLES, SNAPSHOT_TABLES } from "../../lib/data/supabase";
import { COLUMNS } from "../../lib/data/supabase-map";

export const SNAPSHOT_FILE = join(__dirname, "lib", "snapshot.generated.js");

export function snapshotModule(): string {
  const tables = Object.entries(SNAPSHOT_TABLES).map(([key, t]) => ({
    key,
    table: t.table,
    select: COLUMNS[key as keyof typeof COLUMNS].replace(/\s+/g, ""),
    order: t.order.map(([c, asc]) => `${c}.${asc ? "asc" : "desc"}`).join(","),
    limit: t.limit ?? null,
    own: t.own ?? null,
    adminOnly: t.adminOnly ?? false,
  }));
  return `// Сгенерировано scripts/load/gen-snapshot.ts из lib/data/supabase.ts — не править руками.
// Снимок кабинета: каждая таблица постранично по 1000 строк (первая страница — с count=exact),
// у inbox и audit_log — limit. own — у студента фильтр по своему id; adminOnly — только админу.
export const SNAPSHOT = ${JSON.stringify(tables, null, 2)};

/** Таблицы канала db:{uid} (postgres_changes без фильтра) */
export const REALTIME_TABLES = ${JSON.stringify(Object.keys(REALTIME_TABLES))};

export const INBOX_LIMIT = ${INBOX_LIMIT};
`;
}

if (require.main === module) {
  writeFileSync(SNAPSHOT_FILE, snapshotModule());
  console.log(`→ ${SNAPSHOT_FILE}`);
}
