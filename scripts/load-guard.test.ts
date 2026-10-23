/**
 * Нагрузочный тест (scripts/load) без сети: защита от продакшена, данные сида
 * (масштаб, расписание без конфликтов, только example.com), снимок кабинета
 * в k6 совпадает с приложением, k6-скрипты разбираются и подключают защиту.
 * Сид на настоящей схеме — npm run load:check (PGlite).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";
import { snapshotModule, SNAPSHOT_FILE } from "./load/gen-snapshot";
import {
  assertConcurrency,
  assertNotProduction,
  hostOf,
  MAX_CONCURRENT,
  parseEnv,
  productionHosts,
} from "./load/lib/guard.js";
import {
  buildSynthetic,
  DAYS,
  LOAD_EMAIL_DOMAIN,
  SLOTS_PER_DAY,
  sizes,
} from "./load/synthetic";
import { qrSlots } from "./load/prepare";
import {
  cabinetSnapshotSql,
  SNAPSHOT_FUNCTION_END,
  SNAPSHOT_FUNCTION_START,
} from "./gen-cabinet-snapshot";

const PROD_SB = "https://prodref123.supabase.co";
const STAGING_SB = "https://stagingref9.supabase.co";
const check =
  (
    target: { supabaseUrl: string; siteUrl?: string },
    local: Record<string, string>,
    staging: Record<string, string> = {},
  ) =>
  () =>
    assertNotProduction(target, productionHosts(local, staging));

describe("потолок одновременных пользователей (lib/guard.js)", () => {
  const load = join(__dirname, "load");
  it("150 — лимит Realtime Free (200 на проект) с запасом", () => {
    assert.equal(MAX_CONCURRENT, 150);
    assert.equal(assertConcurrency("150"), 150);
    assert.throws(() => assertConcurrency(151), /> 150/);
    assert.throws(() => assertConcurrency("abc"), /целое/);
  });
  it("ступени сценариев по умолчанию в run.ts — не больше потолка", () => {
    const text = readFileSync(join(load, "run.ts"), "utf8");
    const steps = [...text.matchAll(/steps: \[([\d, ]+)\]/g)].flatMap((m) =>
      m[1].split(",").map(Number),
    );
    assert.ok(steps.length > 0);
    assert.ok(Math.max(...steps) <= MAX_CONCURRENT, steps.join(","));
    assert.match(text, /\.map\(assertConcurrency\)/);
  });
  it("k6 сам проверяет VUS (запуск мимо run.ts)", () =>
    assert.match(
      readFileSync(join(load, "lib", "config.js"), "utf8"),
      /VUS = assertConcurrency\(__ENV\.VUS/,
    ));
});

describe("защита от продакшена (lib/guard.js)", () => {
  const envLocal = {
    NEXT_PUBLIC_SUPABASE_URL: PROD_SB,
    NEXT_PUBLIC_SITE_URL: "https://blk-web-iota.vercel.app",
  };

  it("Supabase продакшена из .env.local — стоп", () =>
    assert.throws(
      check({ supabaseUrl: PROD_SB }, envLocal),
      /совпадает с Supabase продакшена/,
    ));
  it("то же с регистром, слешем и путём — стоп", () =>
    assert.throws(
      check(
        { supabaseUrl: "HTTPS://PRODREF123.supabase.co/rest/v1/" },
        envLocal,
      ),
      /продакшена/,
    ));
  it("PROD_SUPABASE_URL в .env.staging.local — стоп, даже без .env.local", () =>
    assert.throws(
      check(
        { supabaseUrl: PROD_SB },
        {},
        { PROD_SUPABASE_URL: `https://other.supabase.co, ${PROD_SB}` },
      ),
      /продакшена/,
    ));
  it("адрес продакшена неизвестен — стоп (не с чем сверить)", () =>
    assert.throws(
      check({ supabaseUrl: STAGING_SB }, {}),
      /неизвестен адрес Supabase продакшена/,
    ));
  it("сайт продакшена blk-web-iota.vercel.app — стоп всегда", () =>
    assert.throws(
      check(
        { supabaseUrl: STAGING_SB, siteUrl: "https://blk-web-iota.vercel.app" },
        envLocal,
      ),
      /сайт продакшена/,
    ));
  it("PROD_SITE_URL (свой домен) — стоп", () =>
    assert.throws(
      check(
        { supabaseUrl: STAGING_SB, siteUrl: "https://app.college.kz" },
        envLocal,
        { PROD_SITE_URL: "https://app.college.kz" },
      ),
      /сайт продакшена/,
    ));
  it("staging + Preview — можно", () =>
    assert.equal(
      check(
        {
          supabaseUrl: STAGING_SB,
          siteUrl: "https://blk-web-git-load-test-team.vercel.app",
        },
        envLocal,
      )(),
      "staging",
    ));
  it("локальная Supabase (supabase start) — можно без сверки", () =>
    assert.equal(
      check({ supabaseUrl: "http://127.0.0.1:54321" }, {})(),
      "local",
    ));
  it("локальный .env.local не считается продакшеном", () =>
    assert.throws(
      check(
        { supabaseUrl: STAGING_SB },
        { NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321" },
      ),
      /неизвестен/,
    ));
  it("нет STAGING_SUPABASE_URL — стоп", () =>
    assert.throws(
      check({ supabaseUrl: "" }, envLocal),
      /STAGING_SUPABASE_URL не задан/,
    ));

  it("parseEnv: кавычки, комментарии, export", () =>
    assert.deepEqual(
      parseEnv(`# c\nexport A="x y"\nB='z' \nC=v # note\nD=\n`),
      { A: "x y", B: "z", C: "v", D: "" },
    ));
  it("hostOf: только хост", () => {
    assert.equal(
      hostOf("https://user:pw@Ref.Supabase.co:443/x?y#z"),
      "ref.supabase.co",
    );
    assert.equal(hostOf("not a url"), null);
  });
});

describe("синтетика (scripts/load/synthetic.ts)", () => {
  for (const students of [600, 3000, 15000])
    it(`${students} студентов: расписание без конфликтов, только ${LOAD_EMAIL_DOMAIN}`, () => {
      const s = sizes(students);
      const data = buildSynthetic({
        students,
        weeks: 1,
        now: new Date("2026-10-15T05:00:00Z"),
      });
      const table = (name: string) =>
        [...data.directory, ...data.activity].find((t) => t.table === name)!
          .rows;
      assert.equal(table("students").length, students);
      assert.equal(table("groups").length, s.groups);
      assert.equal(table("lessons").length, s.groups * DAYS * SLOTS_PER_DAY);
      const seen = new Set<string>();
      for (const l of table("lessons")) {
        for (const k of [
          `t|${l.day}|${l.slot}|${l.teacher_id}`,
          `r|${l.day}|${l.slot}|${l.room_id}`,
          `g|${l.day}|${l.slot}|${l.group_id}`,
        ]) {
          assert.ok(!seen.has(k), `конфликт ${k}`);
          seen.add(k);
        }
      }
      for (const p of [...table("students"), ...table("teachers")])
        assert.match(String(p.email), /^[a-z0-9.]+@example\.com$/);
    });

  it("600 студентов: 25 групп, 40 преподавателей, месяц посещаемости", () => {
    assert.deepEqual(sizes(600), {
      students: 600,
      groups: 25,
      teachers: 40,
      rooms: 30,
    });
    const data = buildSynthetic({
      students: 600,
      now: new Date("2026-10-15T05:00:00Z"),
    });
    assert.ok(
      data.counts.attendance > 600 * 15 * 3,
      String(data.counts.attendance),
    );
  });

  it("звонки QR-волны: 6-я пара идёт сейчас, пары по порядку", () => {
    const slots = qrSlots(new Date("2026-10-15T05:10:00Z")); // 10:10 Алматы
    assert.equal(slots.length, 6);
    assert.deepEqual(slots[5], { start: "10:05", end: "11:25" });
    for (let i = 1; i < 6; i++) assert.ok(slots[i].start > slots[i - 1].end);
    assert.throws(() => qrSlots(new Date("2026-10-15T20:30:00Z")), /днём/); // 01:30
  });
});

describe("cabinet_snapshot (снимок одним запросом)", () => {
  it("последняя миграция с функцией = генератор (колонки, порядок, own, adminOnly из supabase.ts)", () => {
    const dir = join(__dirname, "..", "supabase", "migrations");
    const file = readdirSync(dir)
      .filter((f) =>
        readFileSync(join(dir, f), "utf8").includes(SNAPSHOT_FUNCTION_START),
      )
      .sort()
      .pop()!;
    const text = readFileSync(join(dir, file), "utf8").replace(/\r\n/g, "\n");
    const fn = text.slice(
      text.indexOf(SNAPSHOT_FUNCTION_START),
      text.indexOf(SNAPSHOT_FUNCTION_END) + SNAPSHOT_FUNCTION_END.length,
    );
    assert.equal(
      fn,
      cabinetSnapshotSql(),
      `${file}: перегенерируйте — npx tsx scripts/gen-cabinet-snapshot.ts`,
    );
  });
});

describe("k6-скрипты (scripts/load/*.js)", () => {
  it("снимок кабинета в k6 = приложение (npx tsx scripts/load/gen-snapshot.ts)", () =>
    assert.equal(
      readFileSync(SNAPSHOT_FILE, "utf8").replace(/\r\n/g, "\n"),
      snapshotModule(),
    ));

  const dir = join(__dirname, "load");
  const files = [
    ...readdirSync(dir)
      .filter((f) => f.endsWith(".js"))
      .map((f) => join(dir, f)),
    ...readdirSync(join(dir, "lib"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => join(dir, "lib", f)),
  ];
  for (const file of files)
    it(`${file.slice(dir.length + 1)}: синтаксис`, () => {
      const src = ts.createSourceFile(
        file,
        readFileSync(file, "utf8"),
        ts.ScriptTarget.ES2022,
        true,
        ts.ScriptKind.JS,
      );
      const diagnostics = (
        src as unknown as { parseDiagnostics: ts.Diagnostic[] }
      ).parseDiagnostics;
      assert.deepEqual(
        diagnostics.map((d) =>
          ts.flattenDiagnosticMessageText(d.messageText, " "),
        ),
        [],
      );
    });

  for (const file of readdirSync(dir).filter((f) => /^(s\d|b)-.*\.js$/.test(f)))
    it(`${file}: подключает защиту (lib/config.js) и не берёт секретный ключ`, () => {
      const text = readFileSync(join(dir, file), "utf8");
      assert.match(text, /from "\.\/lib\/config\.js"/);
      assert.doesNotMatch(text, /SECRET/);
    });
});
