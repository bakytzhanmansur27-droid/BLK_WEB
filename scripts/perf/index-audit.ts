/**
 * Разбор индексов схемы без сети: все миграции — в PGlite (как
 * db:verify-seed), затем
 *   1) внешние ключи public без индекса, начинающегося с их колонок
 *      (каскадное удаление и join по ссылке перебирают таблицу);
 *   2) колонки из условий RLS-политик (pg_policies) без индекса по ним;
 *   3) все индексы таблиц — для ручной сверки.
 *
 *   npx tsx scripts/perf/index-audit.ts [--all]
 */
import { supabaseLikePglite } from "../support/pglite-supabase";

async function main() {
  const pg = await supabaseLikePglite();
  type Row = Record<string, unknown>;
  const q = async (sql: string) => (await pg.query<Row>(sql)).rows;

  // Индексы: таблица → списки колонок (по порядку, выражения — как текст)
  const indexes = await q(`
    select c.relname as table, i.relname as index,
           array(select a.attname from unnest(x.indkey) with ordinality k(n, o)
                 join pg_attribute a on a.attrelid = x.indrelid and a.attnum = k.n
                 order by k.o) as cols
    from pg_index x
    join pg_class c on c.oid = x.indrelid
    join pg_class i on i.oid = x.indexrelid
    join pg_namespace s on s.oid = c.relnamespace
    where s.nspname = 'public'`);
  const byTable = new Map<string, string[][]>();
  for (const r of indexes) {
    const list = byTable.get(r.table as string) ?? [];
    list.push(r.cols as string[]);
    byTable.set(r.table as string, list);
  }
  /** Есть индекс, чьи первые колонки — ровно эти (в любом порядке). */
  const covered = (table: string, cols: string[]) =>
    (byTable.get(table) ?? []).some((ix) => {
      const head = ix.slice(0, cols.length);
      return head.length === cols.length && cols.every((c) => head.includes(c));
    });

  const fks = await q(`
    select c.relname as table, con.conname as name,
           array(select a.attname from unnest(con.conkey) with ordinality k(n, o)
                 join pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.n
                 order by k.o) as cols,
           f.relname as ref
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_class f on f.oid = con.confrelid
    join pg_namespace s on s.oid = c.relnamespace
    where con.contype = 'f' and s.nspname = 'public'
    order by 1, 2`);
  console.log("## Внешние ключи без индекса\n");
  for (const fk of fks) {
    const cols = fk.cols as string[];
    if (!covered(fk.table as string, cols))
      console.log(
        `- ${fk.table} (${cols.join(", ")}) → ${fk.ref}  [${fk.name}]`,
      );
  }

  console.log("\n## Политики RLS: колонки сравнения без индекса\n");
  const policies = await q(
    `select tablename as table, policyname as name, coalesce(qual, '') || ' ' || coalesce(with_check, '') as expr
     from pg_policies where schemaname = 'public' order by 1, 2`,
  );
  const columns = await q(`
    select table_name as table, column_name as col from information_schema.columns
    where table_schema = 'public'`);
  const colsOf = new Map<string, Set<string>>();
  for (const c of columns) {
    const set = colsOf.get(c.table as string) ?? new Set<string>();
    set.add(c.col as string);
    colsOf.set(c.table as string, set);
  }
  const seen = new Set<string>();
  for (const p of policies) {
    const table = p.table as string;
    const expr = p.expr as string;
    // «колонка = …» / «колонка IN (…)» / «(колонка, колонка) IN (…)»
    const used = new Set<string>();
    for (const m of expr.matchAll(/\(?\b([a-z_]+)\b\)?\s*(?:=|IN\b|= ANY)/gi))
      if (colsOf.get(table)?.has(m[1])) used.add(m[1]);
    for (const col of used) {
      if (col === "institution_id" || col === "id") continue;
      const key = `${table}.${col}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!covered(table, [col]) && !covered(table, ["institution_id", col]))
        console.log(`- ${table}.${col}  (политика «${p.name}»)`);
    }
  }

  if (process.argv.includes("--all")) {
    console.log("\n## Индексы\n");
    for (const [table, list] of [...byTable].sort())
      console.log(
        `- ${table}: ${list.map((c) => `(${c.join(", ")})`).join(" ")}`,
      );
  }
  await pg.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
