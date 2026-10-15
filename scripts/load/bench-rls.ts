/**
 * Замер «до / после» без сети: PGlite + миграции, сид нагрузки (как staging),
 * и запросы снимка кабинета (те же таблицы, колонки и порядок, что у
 * приложения, + count(*) первой страницы) от имени студента и преподавателя
 * под RLS. Время PGlite не равно времени Supabase, но соотношение «до /
 * после» и число строк, которые прочитала база, — показательны.
 *
 *   npx tsx scripts/load/bench-rls.ts [--scale 600] [--skip <миграция.sql>] [--repeat 3]
 *
 * --skip — не применять миграцию (замер «до» исправления).
 */
import { supabaseLikePglite } from "../support/pglite-supabase";
import { SNAPSHOT_TABLES } from "../../lib/data/supabase";
import { COLUMNS } from "../../lib/data/supabase-map";
import { seedLoad } from "./seed-core";
import { pgliteSink } from "./sinks";

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : fallback;
};

export type BenchRow = { table: string; ms: number; rows: number };

export async function benchSnapshot(opts: {
  scale: number;
  skip?: string[];
  repeat?: number;
  filters?: boolean;
}) {
  const pg = await supabaseLikePglite({ skip: opts.skip });
  await pg.exec(
    `select set_config('request.jwt.claims', '{"aal": "aal1"}', false)`,
  );
  const acc = await seedLoad(pgliteSink(pg), {
    students: opts.scale,
    accounts: 24,
    weeks: Number(arg("weeks", "4")),
    now: new Date("2026-10-15T05:00:00Z"),
  });
  const people = {
    student: { uid: acc.students[0].uid, id: acc.students[0].id },
    teacher: { uid: acc.teachers[0].uid, id: acc.teachers[0].id },
  };
  const result: Record<string, BenchRow[]> = {};
  const rpc: Record<string, number | null> = {};
  for (const [role, who] of Object.entries(people)) {
    await pg.exec(
      `select set_config('request.jwt.claim.sub', '${who.uid}', false); set role authenticated;`,
    );
    const rows: BenchRow[] = [];
    for (const [key, t] of Object.entries(SNAPSHOT_TABLES)) {
      const order = t.order
        .map(([c, asc]) => `${c} ${asc ? "asc" : "desc"}`)
        .join(", ");
      // Как supabase.ts после исправления: adminOnly — не запрашивается,
      // own — у студента фильтр по своему id
      if (opts.filters && t.adminOnly) {
        rows.push({ table: key, ms: 0, rows: 0 });
        continue;
      }
      const own =
        opts.filters && role === "student" && t.own
          ? ` where ${t.own} = '${who.id}'`
          : "";
      const sql = `select ${COLUMNS[key as keyof typeof COLUMNS]} from public.${t.table}${own}${order ? ` order by ${order}` : ""} limit ${t.limit ?? 1000}`;
      const count = t.limit
        ? null
        : `select count(*)::int as n from public.${t.table}${own}`;
      const times: number[] = [];
      let n = 0;
      for (let i = 0; i < (opts.repeat ?? 3); i++) {
        const started = performance.now();
        const r = await pg.query(sql);
        if (count) await pg.query(count);
        times.push(performance.now() - started);
        n = r.rows.length;
      }
      times.sort((a, b) => a - b);
      rows.push({
        table: key,
        ms: times[Math.floor(times.length / 2)],
        rows: n,
      });
    }
    // Тот же снимок одним запросом (cabinet_snapshot) — время базы
    let rpcMs: number | null = null;
    if (!opts.skip?.length) {
      const rpcTimes: number[] = [];
      for (let i = 0; i < (opts.repeat ?? 3); i++) {
        const started = performance.now();
        await pg.query("select public.cabinet_snapshot()");
        rpcTimes.push(performance.now() - started);
      }
      rpcTimes.sort((a, b) => a - b);
      rpcMs = rpcTimes[Math.floor(rpcTimes.length / 2)];
    }
    await pg.exec(
      "reset role; select set_config('request.jwt.claim.sub', '', false);",
    );
    result[role] = rows;
    rpc[role] = rpcMs;
  }
  await pg.close();
  return { result, rpc };
}

if (require.main === module)
  (async () => {
    const scale = Number(arg("scale", "600"));
    const skip = process.argv.includes("--skip")
      ? [arg("skip", "")]
      : undefined;
    const { result: res, rpc } = await benchSnapshot({
      scale,
      skip,
      repeat: Number(arg("repeat", "3")),
      filters: process.argv.includes("--filters"),
    });
    for (const [role, rows] of Object.entries(res)) {
      const total = rows.reduce((a, r) => a + r.ms, 0);
      const one =
        rpc[role] != null ? `, одним RPC ${Math.round(rpc[role]!)} мс` : "";
      console.log(
        `\n${role}: снимок по таблицам ${Math.round(total)} мс${one} (${scale} студентов${skip ? `, без ${skip[0]}` : ""})`,
      );
      for (const r of [...rows].sort((a, b) => b.ms - a.ms).slice(0, 8))
        console.log(
          `  ${r.table.padEnd(16)} ${r.ms.toFixed(1).padStart(8)} мс  ${r.rows} строк`,
        );
    }
  })();
