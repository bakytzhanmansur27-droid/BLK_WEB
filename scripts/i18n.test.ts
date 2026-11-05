/**
 * Переводы: подстановка, множественное число, запасной русский, значения,
 * файлы импорта на языке пользователя и согласованность словарей.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { after, describe, it } from "node:test";
import { bundleMessages, serverMessage, withFallback } from "../lib/i18n/catalog";
import {
  format,
  isLocale,
  lazyList,
  lazyMap,
  type Locale,
  locale,
  pluralForm,
  readLocale,
  textHash,
  tr,
} from "../lib/i18n";
import { matchValue, valueKey, valueLabel } from "../lib/i18n/values";
import { formatDuration, parseDuration, parseLevel } from "../lib/data/specialties";
import { parseTable } from "../lib/data/import";
import { parseDay, parseLessonType } from "../lib/data/schedule-import";
import { DAYS, formatShortDate } from "../lib/data/calendar";
import { buildWorkbook, readXlsx } from "../lib/xlsx";

const useLocale = (lang: Locale | undefined) => {
  globalThis.__blkRenderLocale = lang;
};
after(() => useLocale(undefined));

describe("язык", () => {
  it("по умолчанию русский, неизвестное значение куки — тоже", () => {
    assert.equal(locale(), "ru");
    assert.equal(readLocale("xx"), "ru");
    assert.equal(readLocale(undefined), "ru");
    assert.equal(readLocale("kk"), "kk");
    assert.equal(isLocale("en"), true);
  });

  it("tr() отвечает на выбранном языке и применяется сразу", () => {
    assert.equal(tr("common.language.title"), "Язык");
    useLocale("kk");
    assert.equal(tr("common.language.title"), "Тіл");
    useLocale("en");
    assert.equal(tr("common.language.title"), "Language");
    useLocale(undefined);
  });
});

describe("запасной русский", () => {
  it("нет ключа или пустое значение — русский, не ключ и не пустота", () => {
    const ru = { a: "Сохранить", b: "Отмена", c: "Да" };
    assert.deepEqual(withFallback(ru, { a: "Save", b: "" }), {
      a: "Save",
      b: "Отмена",
      c: "Да",
    });
  });

  it("в словаре браузера есть все русские ключи, и только выбранный язык", () => {
    const ru = bundleMessages("ru", "student");
    const kk = bundleMessages("kk", "student");
    assert.deepEqual(Object.keys(kk).sort(), Object.keys(ru).sort());
    assert.equal(kk["common.language.title"], "Тіл");
    assert.equal(serverMessage("en", "common.language.title"), "Language");
    assert.equal(serverMessage("kk", "common.net_takogo_klyucha"), undefined);
  });

  it("вход: в первом словаре только нужное экрану, с запасным русским", () => {
    const login = bundleMessages("kk", "login");
    const base = bundleMessages("kk", "base");
    assert.ok(Object.keys(login).length < Object.keys(base).length / 2);
    assert.equal(login["common.language.title"], "Тіл");
    assert.ok(Object.keys(login).every((k) => k in bundleMessages("ru", "login")));
  });

  it("короткие ключи словаря не совпадают", () => {
    const keys = Object.keys(bundleMessages("ru", "admin"));
    keys.push(...Object.keys(bundleMessages("ru", "student")));
    keys.push(...Object.keys(bundleMessages("ru", "teacher")));
    keys.push(...Object.keys(bundleMessages("ru", "base")));
    const unique = new Set(keys);
    assert.equal(new Set([...unique].map(textHash)).size, unique.size);
  });

  it("письма и чужие роли в набор студента не попадают", () => {
    const keys = Object.keys(bundleMessages("ru", "student"));
    assert.ok(keys.every((k) => !/^(admin|teacher|emails)\./.test(k)));
  });
});

describe("параметры и множественное число", () => {
  it("подстановка; неизвестная скобка остаётся; null и false — пусто", () => {
    assert.equal(format("Сдали {a} из {b}", { a: 3, b: 5 }, "ru"), "Сдали 3 из 5");
    assert.equal(format("{ФИО}: {a}", { a: 1 }, "ru"), "{ФИО}: 1");
    assert.equal(format("[{a}{b}]", { a: null, b: false }, "ru"), "[]");
  });

  const lessons =
    "{n, plural, one {# пара} few {# пары} many {# пар} other {# пары}}";
  it("plural по правилам языка", () => {
    assert.equal(format(lessons, { n: 1 }, "ru"), "1 пара");
    assert.equal(format(lessons, { n: 3 }, "ru"), "3 пары");
    assert.equal(format(lessons, { n: 5 }, "ru"), "5 пар");
    assert.equal(format(lessons, { n: 21 }, "ru"), "21 пара");
    const en = "{n, plural, one {# class} other {# classes}}";
    assert.equal(format(en, { n: 1 }, "en"), "1 class");
    assert.equal(format(en, { n: 21 }, "en"), "21 classes");
    assert.equal(format("{n, plural, other {# сабақ}}", { n: 2 }, "kk"), "2 сабақ");
  });

  it("pluralForm: 21 — форма «один» только в русском", () => {
    assert.equal(pluralForm(21, "пара", "пары", "пар"), "пара");
    assert.equal(pluralForm(12, "пара", "пары", "пар"), "пар");
    useLocale("en");
    assert.equal(pluralForm(21, "class", "classes", "classes"), "classes");
    assert.equal(pluralForm(1, "class", "classes", "classes"), "class");
    useLocale("kk");
    assert.equal(pluralForm(5, "сабақ", "сабақтар", "сабақтар"), "сабақ");
    useLocale(undefined);
  });
});

describe("таблицы текстов", () => {
  it("lazyMap и lazyList собираются на текущем языке", () => {
    const map = lazyMap(() => ({ title: tr("common.language.title") }));
    const list = lazyList(() => [tr("common.language.title")]);
    assert.equal(map.title, "Язык");
    assert.deepEqual([...list], ["Язык"]);
    assert.equal(Array.isArray(list), true);
    assert.deepEqual(Object.keys(map), ["title"]);
    useLocale("en");
    assert.equal(map.title, "Language");
    assert.equal(
      list.map((x) => x).join(),
      "Language",
    );
    useLocale(undefined);
  });
});

describe("значения-идентификаторы", () => {
  it("в русском — как есть, иначе подпись; чужое значение не меняется", () => {
    assert.equal(valueLabel("Платное"), "Платное");
    useLocale("kk");
    assert.equal(valueLabel("Платное"), "Ақылы");
    assert.equal(valueLabel("РК1"), "АБ1");
    assert.equal(valueLabel("Алгоритмы"), "Алгоритмы");
    assert.equal(valueLabel(null), null);
    useLocale(undefined);
  });

  it("сообщение триггера базы переводится по тексту", () => {
    useLocale("en");
    assert.equal(valueLabel("Тест не найден"), "Test not found");
    useLocale(undefined);
  });

  it("ключ — хэш текста", () => {
    assert.match(valueKey("Платное"), /^common\.value\.[0-9a-z]+$/);
    assert.notEqual(valueKey("РК1"), valueKey("РК2"));
  });

  it("значение из файла: по-русски и на языке пользователя", () => {
    useLocale("kk");
    assert.equal(matchValue("ақылы", ["Грант", "Платное"]), "Платное");
    assert.equal(matchValue("Платное", ["Грант", "Платное"]), "Платное");
    assert.equal(parseLevel("Бакалавриат"), "Бакалавриат");
    assert.equal(parseLessonType("Дәріс"), "Лекция");
    useLocale(undefined);
  });
});

describe("файлы на языке пользователя", () => {
  it("заголовки выгрузки по локали, импорт принимает и их, и русские", async () => {
    useLocale("en");
    const file = buildWorkbook([
      { name: "x", header: ["ФИО", "Email", "Группа"], rows: [] },
    ]);
    const [header] = await readXlsx(file);
    assert.deepEqual(header, ["Full name", "Email", "Group"]);
    const row = ["Ann Lee", "a@b.kz", "CS-1"];
    const en = parseTable([header, row], "students");
    assert.ok(en.ok && en.rows[0].values["ФИО"] === "Ann Lee");
    const ru = parseTable([["ФИО", "Email", "Группа"], row], "students");
    assert.ok(ru.ok && ru.rows[0].values["Группа"] === "CS-1");
    useLocale(undefined);
  });

  it("дни и сроки: русские принимаются на любом языке", () => {
    useLocale("kk");
    assert.equal(parseDay("Дс"), 0);
    assert.equal(parseDay("Пн"), 0);
    assert.equal(parseDay("суббота"), 5);
    assert.equal(parseDuration("3 ж. 10 ай"), 46);
    assert.equal(parseDuration("3 г. 10 мес."), 46);
    assert.equal(parseDuration(formatDuration(46)), 46);
    assert.equal(DAYS[0].full, "Дүйсенбі");
    useLocale("en");
    assert.equal(parseDuration(formatDuration(46)), 46);
    assert.equal(parseDay("Mon"), 0);
    useLocale(undefined);
  });

  it("дата — по локали", () => {
    const iso = "2026-10-05T10:00:00+05:00";
    const ru = formatShortDate(iso);
    useLocale("en");
    assert.notEqual(formatShortDate(iso), ru);
    assert.match(formatShortDate(iso), /Oct/);
    useLocale(undefined);
  });
});

describe("словари", () => {
  it("check:i18n зелёный", () => {
    const out = execFileSync(
      process.execPath,
      ["--import", "tsx", "scripts/check-i18n.ts"],
      { encoding: "utf8" },
    );
    assert.match(out, /check:i18n: ok/);
  });
});
