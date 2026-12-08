/**
 * Фон кабинета студента — «Без фона» или «Своё фото» (lib/background-prefs.ts,
 * lib/image-compress.ts): значения по умолчанию, границы ползунков, прежние
 * готовые фоны → «Без фона», проверки входного файла и размеров сжатия,
 * совпадение с миграциями 20261203120000_ui_prefs и
 * 20261208120000_student_background_photo. Готовой коллекции больше нет.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import {
  BLUR_DEFAULT,
  BLUR_MAX,
  BLUR_MIN,
  DIM_DEFAULT,
  DIM_MAX,
  NO_BACKGROUND,
  PHOTO_BACKGROUND,
  PHOTO_MIN_DIM,
  clampBlur,
  clampDim,
  dimMin,
  normalizePrefs,
  photoPath,
  photoShown,
  rawPrefs,
  samePrefs,
} from "../lib/background-prefs";
import {
  COMPRESS_STEPS,
  PHOTO_BUCKET_MAX_BYTES,
  PHOTO_INPUT_MAX_BYTES,
  PHOTO_MAX_SIDE,
  PHOTO_TARGET_BYTES,
  fitSize,
  photoInputError,
} from "../lib/image-compress";

const ROOT = join(__dirname, "..");
const UID = "6f1d2c3b-1111-4222-8333-944455556666";
const PHOTO = { path: photoPath(UID, "webp"), version: 1_765_000_000_000 };

test("готовой коллекции нет: ни картинок, ни исходников, ни сборки", () => {
  for (const p of [
    "public/backgrounds",
    "design/backgrounds",
    "lib/backgrounds.ts",
    "lib/backgrounds-data.ts",
    "scripts/backgrounds-build.mjs",
  ])
    assert.equal(existsSync(join(ROOT, p)), false, p);
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.equal(pkg.scripts["backgrounds:build"], undefined);
});

test("по умолчанию — «Без фона», размытие 6, затемнение 40", () => {
  assert.deepEqual(NO_BACKGROUND, {
    backgroundId: null,
    blur: BLUR_DEFAULT,
    dim: DIM_DEFAULT,
    photo: null,
  });
  assert.equal(BLUR_DEFAULT, 6);
  assert.equal(DIM_DEFAULT, 40);
  assert.deepEqual(normalizePrefs(null), NO_BACKGROUND);
  assert.deepEqual(normalizePrefs(undefined), NO_BACKGROUND);
});

test("прежний готовый фон (кеш устройства, старый клиент) — «Без фона»", () => {
  const old = normalizePrefs({ backgroundId: "0894", blur: 20, dim: 50 });
  assert.equal(old.backgroundId, null);
  assert.equal(photoShown(old), false);
  // «Своё фото» без загруженного фото — тоже «Без фона»
  assert.equal(normalizePrefs({ backgroundId: PHOTO_BACKGROUND }).backgroundId, null);
});

test("своё фото: путь — только своя папка, webp или jpg; версия > 0", () => {
  const ok = normalizePrefs({ backgroundId: "photo", blur: 10, dim: 50, photo: PHOTO });
  assert.equal(photoShown(ok), true);
  assert.deepEqual(ok.photo, PHOTO);
  assert.equal(photoPath(UID, "jpg"), `${UID}/bg.jpg`);
  for (const photo of [
    { path: `${UID}/bg.png`, version: 1 },
    { path: `../${UID}/bg.webp`, version: 1 },
    { path: `${UID}/other.webp`, version: 1 },
    { path: PHOTO.path, version: 0 },
    { path: PHOTO.path, version: "1" },
  ])
    assert.equal(rawPrefs({ backgroundId: "photo", photo }).photo, null, JSON.stringify(photo));
});

test("границы ползунков: размытие 0–30, затемнение фото — от 25 до 75", () => {
  assert.deepEqual([BLUR_MIN, BLUR_MAX, DIM_MAX, PHOTO_MIN_DIM], [0, 30, 75, 25]);
  assert.equal(clampBlur(-5), 0);
  assert.equal(clampBlur(99), 30);
  assert.equal(clampBlur("x"), BLUR_DEFAULT);
  assert.equal(clampDim(0), PHOTO_MIN_DIM);
  assert.equal(clampDim(100), DIM_MAX);
  assert.equal(clampDim(0, false), 0);
  assert.equal(dimMin(true), PHOTO_MIN_DIM);
  assert.equal(dimMin(false), 0);
  const p = normalizePrefs({ backgroundId: "photo", blur: 99, dim: 5, photo: PHOTO });
  assert.deepEqual([p.blur, p.dim], [30, PHOTO_MIN_DIM]);
});

test("сравнение: «Без фона» не зависит от ползунков, фото — по пути и версии", () => {
  const a = normalizePrefs({ backgroundId: "photo", blur: 10, dim: 50, photo: PHOTO });
  assert.equal(samePrefs(a, { ...a }), true);
  assert.equal(samePrefs(a, { ...a, dim: 51 }), false);
  assert.equal(samePrefs(a, { ...a, photo: { ...PHOTO, version: PHOTO.version + 1 } }), false);
  assert.equal(samePrefs(NO_BACKGROUND, { ...NO_BACKGROUND, blur: 20 }), true);
});

test("входной файл: jpg / png / webp до 15 МБ", () => {
  const f = (type: string, size = 1000, name = "a.jpg") => ({ type, size, name });
  assert.equal(PHOTO_INPUT_MAX_BYTES, 15 * 1024 * 1024);
  assert.equal(photoInputError(f("image/jpeg")), null);
  assert.equal(photoInputError(f("image/png")), null);
  assert.equal(photoInputError(f("image/webp")), null);
  assert.equal(photoInputError(f("", 10, "IMG_1.JPEG")), null);
  assert.equal(photoInputError(f("image/heic", 10, "a.heic")), "type");
  assert.equal(photoInputError(f("image/gif")), "type");
  assert.equal(photoInputError(f("application/pdf", 10, "a.pdf")), "type");
  assert.equal(photoInputError(f("image/jpeg", PHOTO_INPUT_MAX_BYTES + 1)), "size");
});

test("сжатие: до 1920 px по длинной стороне, цель 400 КБ, потолок бакета 1 МБ", () => {
  assert.equal(PHOTO_MAX_SIDE, 1920);
  assert.equal(PHOTO_TARGET_BYTES, 400 * 1024);
  assert.equal(PHOTO_BUCKET_MAX_BYTES, 1024 * 1024);
  assert.deepEqual(fitSize(4032, 3024), { width: 1920, height: 1440 });
  assert.deepEqual(fitSize(3024, 4032), { width: 1440, height: 1920 });
  assert.deepEqual(fitSize(800, 600), { width: 800, height: 600 });
  assert.equal(COMPRESS_STEPS[0].side, 1920);
  assert.equal(COMPRESS_STEPS[0].quality, 0.82);
  // Каждый следующий шаг не крупнее и не качественнее
  for (let i = 1; i < COMPRESS_STEPS.length; i++) {
    assert.ok(COMPRESS_STEPS[i].side <= COMPRESS_STEPS[i - 1].side);
    assert.ok(COMPRESS_STEPS[i].quality <= COMPRESS_STEPS[i - 1].quality);
  }
});

test("границы и правила совпадают с миграциями", () => {
  const sql = readFileSync(
    join(ROOT, "supabase/migrations/20261208120000_student_background_photo.sql"),
    "utf8",
  );
  const base = readFileSync(
    join(ROOT, "supabase/migrations/20261203120000_ui_prefs.sql"),
    "utf8",
  );
  assert.match(base, /background_blur between 0 and 30/);
  assert.match(base, /background_dim between 0 and 75/);
  assert.match(sql, /'student-backgrounds', 'student-backgrounds', false, 1048576/);
  assert.match(sql, /array\['image\/webp', 'image\/jpeg'\]/);
  assert.match(sql, /background_id is null or background_id = 'photo'/);
  assert.match(sql, /'\/bg\.webp'/);
  assert.match(sql, /'\/bg\.jpg'/);
  // Готовые фоны у всех сброшены
  assert.match(sql, /update public\.ui_prefs set background_id = null/);
});
