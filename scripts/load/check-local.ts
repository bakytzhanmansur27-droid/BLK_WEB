/**
 * Проверка сида нагрузки без сети: PGlite + все миграции (как Supabase),
 * сид маленького масштаба тем же кодом, что и staging (seed-core.ts), и
 * проверки: строки легли (триггеры, конфликты расписания, привязка
 * аккаунтов), студент под RLS видит своё, уведомления созданы, подготовка
 * QR-волны (prepare.ts) открывает окно отметки на сейчас.
 *
 *   npm run load:check
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { supabaseLikePglite } from "../support/pglite-supabase";
import { qrSlots, qrLessonRows } from "./prepare";
import { seedLoad } from "./seed-core";
import { pgliteSink } from "./sinks";
import { almatyDate, LOAD_INSTITUTION, weekday } from "./synthetic";

const NOW = new Date("2026-10-15T05:10:00Z"); // чт, 10:10 по Алматы

async function main() {
  const t0 = Date.now();
  const pg = await supabaseLikePglite();
  await pg.exec(
    `select set_config('request.jwt.claims', '{"aal": "aal2"}', false)`,
  );
  const sink = pgliteSink(pg);
  const res = await seedLoad(sink, {
    students: 72,
    accounts: 48,
    weeks: 2,
    now: NOW,
    log: (l) => console.log(l),
  });
  const one = async <T>(sql: string, params: unknown[] = []) =>
    (await pg.query<T>(sql, params)).rows[0];

  assert.equal(
    res.students.length,
    48,
    "аккаунты студентов — две группы целиком",
  );
  assert.equal(res.teachers.length, res.counts.teachers);
  for (const [table, n] of Object.entries(res.counts))
    if (table !== "institutions")
      assert.equal(
        await sink.count(table, LOAD_INSTITUTION),
        n,
        `строки ${table}`,
      );

  const linked = await one<{ s: number; t: number }>(
    `select (select count(*)::int from public.students where institution_id = $1 and profile_id is not null) s,
            (select count(*)::int from public.teachers where institution_id = $1 and profile_id is not null) t`,
    [LOAD_INSTITUTION],
  );
  assert.deepEqual(
    linked,
    { s: 48, t: res.teachers.length },
    "link_person привязал аккаунты",
  );

  const inbox = await one<{ n: number }>(
    "select count(*)::int as n from public.inbox where profile_id = $1",
    [res.students[0].uid],
  );
  assert.ok(inbox.n > 0, "у студента с аккаунтом есть уведомления");

  // Студент под RLS: свои оценки и посещаемость, не чужие
  const student = res.students[0];
  await pg.exec(
    `select set_config('request.jwt.claim.sub', '${student.uid}', false); set role authenticated;`,
  );
  const seen = await one<{ g: number; a: number; others: number }>(
    `select (select count(*)::int from public.grades) g,
            (select count(*)::int from public.attendance) a,
            (select count(*)::int from public.grades where student_id <> '${student.id}') others`,
  );
  await pg.exec(
    "reset role; select set_config('request.jwt.claim.sub', '', false);",
  );
  assert.ok(
    seen.g > 0 && seen.a > 0,
    "студент видит свои оценки и посещаемость",
  );
  assert.equal(seen.others, 0, "чужие оценки не видны");

  // QR-волна: звонки так, что 6-я пара идёт сейчас, и пары групп в ней
  const slots = qrSlots(NOW);
  await pg.query(
    "update public.institution_settings set slots = $1::jsonb where institution_id = $2",
    [JSON.stringify(slots), LOAD_INSTITUTION],
  );
  const rows = qrLessonRows(res, NOW);
  await sink.insert({ table: "lessons", rows });
  const day = weekday(almatyDate(NOW));
  const n = await one<{ n: number }>(
    "select count(*)::int as n from public.lessons where institution_id = $1 and day = $2 and slot = 5",
    [LOAD_INSTITUTION, day],
  );
  assert.equal(
    n.n,
    res.groups.length,
    "у каждой группы пара в 6-й слот сегодня",
  );

  // sql/load-stats.sql: работает в базе нагрузки, клиенту закрыта
  // (pg_stat_statements в PGlite нет — строку расширения пропускаем)
  const statsSql = readFileSync(
    join(__dirname, "sql", "load-stats.sql"),
    "utf8",
  ).replace(/^create extension.*$/m, "");
  await pg.exec(
    "do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;",
  );
  await pg.exec(statsSql);
  const stats = await one<{
    s: { db_size_bytes: number; tables: unknown[]; connections: object };
  }>("select public.load_test_stats() as s");
  assert.ok(
    stats.s.db_size_bytes > 0 && stats.s.tables.length > 0,
    "load_test_stats отдаёт размеры",
  );
  await pg.exec(`set role authenticated`);
  const denied = await pg.query("select public.load_test_stats()").then(
    () => false,
    () => true,
  );
  await pg.exec("reset role");
  assert.ok(denied, "load_test_stats закрыта вошедшим");

  // sql/reset-load.sql: учреждение нагрузки и аккаунты удалены
  await pg.exec(readFileSync(join(__dirname, "sql", "reset-load.sql"), "utf8"));
  const left = await one<{ s: number; u: number; i: number; inbox: number }>(
    `select (select count(*)::int from public.students where institution_id = $1) s,
            (select count(*)::int from auth.users where email like '%.load@example.com') u,
            (select count(*)::int from public.institutions where id = $1) i,
            (select count(*)::int from public.inbox) inbox`,
    [LOAD_INSTITUTION],
  );
  assert.deepEqual(
    left,
    { s: 0, u: 0, i: 0, inbox: 0 },
    "reset-load.sql удаляет всё нагрузочное",
  );

  console.log(`\nload:check — OK за ${Math.round((Date.now() - t0) / 1000)} с`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
