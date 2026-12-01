/**
 * Фоны кабинета студента (lib/backgrounds.ts, npm run backgrounds:build):
 * каталог полон, файлы на месте, границы ползунков и значения по умолчанию,
 * совпадение с миграцией 20261203120000_ui_prefs.
 */
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  BACKGROUND_CATEGORIES,
  BACKGROUND_META_IDS,
  BACKGROUNDS,
  BLUR_DEFAULT,
  BLUR_MAX,
  BLUR_MIN,
  DIM_DEFAULT,
  DIM_MAX,
  NO_BACKGROUND,
  backgroundById,
  backgroundsOf,
  clampBlur,
  clampDim,
  defaultDim,
  dimMin,
  normalizePrefs,
  samePrefs,
  withBackground,
} from "../lib/backgrounds";
import { BACKGROUND_FILES } from "../lib/backgrounds-data";

const ROOT = join(__dirname, "..");
const SRC = join(ROOT, "design/backgrounds/src");
const OPT = join(ROOT, "public/backgrounds/opt");

const ids = (...list: number[]) => list.map((n) => String(n).padStart(4, "0"));
const EXPECTED: Record<string, string[]> = {
  city: ids(894, 897, 898, 899, 900, 901),
  anime: ids(
    895,
    896,
    902,
    919,
    920,
    921,
    923,
    924,
    925,
    926,
    927,
    928,
    929,
    932,
  ),
  cars: ids(903, 904, 905, 906, 907),
  nature: ids(908, 909, 910, 911, 912, 913, 915, 916, 918),
  space: ids(930, 931),
  mono: ids(914, 917),
};

test("все 38 исходников собраны, у каждого mobile / web / thumb и minDim", () => {
  const sources = readdirSync(SRC)
    .filter((f) => /^IMG_\d+\./i.test(f))
    .map((f) => f.match(/^IMG_(\d+)/i)![1])
    .sort();
  assert.equal(sources.length, 38);
  assert.deepEqual(BACKGROUND_FILES.map((f) => f.id).sort(), sources);
  for (const f of BACKGROUND_FILES) {
    for (const path of [f.mobile, f.web, f.thumb]) {
      assert.match(path, /^\/backgrounds\/opt\/\d+-[mwt]\.[0-9a-f]{8}\.webp$/);
      assert.ok(existsSync(join(ROOT, "public", path)), `${f.id}: нет ${path}`);
    }
    assert.ok(
      f.minDim >= 0 && f.minDim <= DIM_MAX / 100,
      `${f.id}: minDim ${f.minDim}`,
    );
  }
});

test("в opt — только файлы каталога, общий вес ≤ 15 МБ", () => {
  const listed = new Set(
    BACKGROUND_FILES.flatMap((f) => [f.mobile, f.web, f.thumb]).map((p) =>
      p.split("/").pop(),
    ),
  );
  const files = readdirSync(OPT);
  assert.deepEqual(
    files.filter((f) => !listed.has(f)),
    [],
  );
  const total = files.reduce((s, f) => s + statSync(join(OPT, f)).size, 0);
  assert.ok(total <= 15 * 1024 * 1024, `${(total / 1048576).toFixed(1)} МБ`);
});

test("у каждого фона название ru / kk / en и категория из задания", () => {
  assert.deepEqual(
    [...BACKGROUND_META_IDS].sort(),
    BACKGROUND_FILES.map((f) => f.id).sort(),
  );
  for (const b of BACKGROUNDS)
    for (const lang of ["ru", "kk", "en"] as const)
      assert.ok(
        b.name[lang].trim() && b.name[lang] !== b.id,
        `${b.id}: нет названия ${lang}`,
      );
  for (const c of BACKGROUND_CATEGORIES)
    assert.deepEqual(
      backgroundsOf(c)
        .map((b) => b.id)
        .sort(),
      EXPECTED[c],
      c,
    );
  // id подходит под check ui_prefs_background_format
  for (const b of BACKGROUNDS) assert.match(b.id, /^[a-z0-9][a-z0-9-]{0,39}$/);
});

test("по умолчанию — «Без фона», размытие 6, затемнение 35", () => {
  assert.deepEqual(NO_BACKGROUND, { backgroundId: null, blur: 6, dim: 35 });
  assert.equal(BLUR_DEFAULT, 6);
  assert.equal(DIM_DEFAULT, 35);
  assert.deepEqual(normalizePrefs(null), NO_BACKGROUND);
  assert.deepEqual(
    normalizePrefs({ backgroundId: "9999", blur: 30, dim: 50 }),
    NO_BACKGROUND,
  );
  for (const b of BACKGROUNDS)
    assert.equal(defaultDim(b), Math.max(35, b.minDim));
});

test("границы ползунков: размытие 0–30, затемнение от minDim фона до 75", () => {
  assert.equal(BLUR_MIN, 0);
  assert.equal(BLUR_MAX, 30);
  assert.equal(DIM_MAX, 75);
  assert.equal(clampBlur(-2), 0);
  assert.equal(clampBlur(99), 30);
  assert.equal(clampBlur("x"), 6);
  assert.equal(clampBlur(17.6), 18);
  const dark = BACKGROUNDS.find(
    (b) => b.minDim === Math.min(...BACKGROUNDS.map((x) => x.minDim)),
  )!;
  const light = BACKGROUNDS.find(
    (b) => b.minDim === Math.max(...BACKGROUNDS.map((x) => x.minDim)),
  )!;
  assert.ok(light.minDim > dark.minDim);
  assert.equal(clampDim(0, light), light.minDim);
  assert.equal(clampDim(100, light), 75);
  assert.equal(clampDim(0, dark), dimMin(dark));
  assert.equal(dimMin(null), 0);
  const saved = normalizePrefs({ backgroundId: light.id, blur: -3, dim: 1 });
  assert.deepEqual(saved, {
    backgroundId: light.id,
    blur: 0,
    dim: light.minDim,
  });
});

test("смена фона: размытие остаётся, затемнение не ниже minDim нового", () => {
  const dark = BACKGROUNDS.find((b) => b.minDim <= 10)!;
  const light = BACKGROUNDS.reduce((a, b) => (b.minDim > a.minDim ? b : a));
  assert.ok(light.minDim > 36, `самый светлый: ${light.minDim}`);
  const first = withBackground(NO_BACKGROUND, dark.id);
  assert.deepEqual(first, {
    backgroundId: dark.id,
    blur: 6,
    dim: defaultDim(dark),
  });
  const lighter = withBackground({ ...first, blur: 12, dim: 36 }, light.id);
  assert.deepEqual(lighter, {
    backgroundId: light.id,
    blur: 12,
    dim: light.minDim,
  });
  assert.deepEqual(withBackground(lighter, null), {
    ...NO_BACKGROUND,
    blur: 12,
  });
  assert.ok(
    samePrefs(NO_BACKGROUND, { backgroundId: null, blur: 30, dim: 50 }),
  );
  assert.equal(backgroundById("../etc"), null);
});

test("границы совпадают с миграцией ui_prefs", () => {
  const sql = readFileSync(
    join(ROOT, "supabase/migrations/20261203120000_ui_prefs.sql"),
    "utf8",
  );
  assert.match(
    sql,
    new RegExp(`background_blur between ${BLUR_MIN} and ${BLUR_MAX}`),
  );
  assert.match(sql, new RegExp(`background_dim between 0 and ${DIM_MAX}`));
  assert.match(
    sql,
    new RegExp(`background_blur smallint not null default ${BLUR_DEFAULT}`),
  );
  assert.match(
    sql,
    new RegExp(`background_dim smallint not null default ${DIM_DEFAULT}`),
  );
});
