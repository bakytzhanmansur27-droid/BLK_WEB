/**
 * Даты на трёх языках. Браузеры не знают kk-KZ («M11 5, Thu»), Node знает —
 * поэтому Intl с этой локалью не должен вызываться вовсе.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { after, afterEach, beforeEach, describe, it } from "node:test";
import {
  formatClock,
  formatDateTime,
  formatDayMonth,
  formatLongDate,
  formatMonthName,
  formatNumericDate,
  formatShortDate,
  formatShortDateYear,
} from "../lib/data/calendar";
import { notifyWhen } from "../lib/data/inbox";
import type { Locale } from "../lib/i18n";

const setLang = (lang: Locale | undefined) => {
  globalThis.__blkRenderLocale = lang;
};
after(() => setLang(undefined));

/** Четверг; в UTC ещё среда 4 ноября — дата считается по Алматы. */
const LATE = "2026-11-04T20:30:00Z";
const CASES: Record<Locale, Record<string, string>> = {
  ru: {
    clock: "01:30",
    short: "5 нояб.",
    shortYear: "5 нояб. 2026 г.",
    dayMonth: "05.11",
    numeric: "05.11.2026",
    dateTime: "05.11.2026, 01:30",
    long: "четверг, 5 ноября",
    month: "ноябрь",
    notify: "05.11, 01:30",
  },
  kk: {
    clock: "01:30",
    short: "5 қар.",
    shortYear: "5 қар. 2026",
    dayMonth: "05.11",
    numeric: "05.11.2026",
    dateTime: "05.11.2026, 01:30",
    long: "5 қараша, бейсенбі",
    month: "қараша",
    notify: "05.11, 01:30",
  },
  en: {
    clock: "01:30",
    short: "5 Nov",
    shortYear: "5 Nov 2026",
    dayMonth: "05/11",
    numeric: "05/11/2026",
    dateTime: "05/11/2026, 01:30",
    long: "Thursday 5 November",
    month: "November",
    notify: "05/11, 01:30",
  },
};

const formatted = (iso: string) => ({
  clock: formatClock(iso),
  short: formatShortDate(iso),
  shortYear: formatShortDateYear(iso),
  dayMonth: formatDayMonth(iso),
  numeric: formatNumericDate(iso),
  dateTime: formatDateTime(iso),
  long: formatLongDate(iso),
  month: formatMonthName(iso),
  notify: notifyWhen(iso),
});

describe("даты на трёх языках", () => {
  for (const lang of ["ru", "kk", "en"] as const)
    it(lang, () => {
      setLang(lang);
      assert.deepEqual(formatted(LATE), CASES[lang]);
      setLang(undefined);
    });

  it("дата без времени не сдвигается", () => {
    for (const lang of ["ru", "kk", "en"] as const) {
      setLang(lang);
      assert.equal(
        formatNumericDate("2026-01-31"),
        lang === "en" ? "31/01/2026" : "31.01.2026",
      );
    }
    setLang("kk");
    assert.equal(formatLongDate("2026-01-31"), "31 қаңтар, сенбі");
    assert.equal(formatMonthName("2026-12-01"), "желтоқсан");
    assert.equal(formatLongDate("2026-11-08"), "8 қараша, жексенбі");
    setLang(undefined);
  });
});

describe("kk не зависит от данных ICU", () => {
  // Как в браузере: локаль kk-KZ не знаем, Intl отвечает мусором
  const real = {
    date: Date.prototype.toLocaleDateString,
    time: Date.prototype.toLocaleTimeString,
    any: Date.prototype.toLocaleString,
  };
  const guard = (original: typeof real.date) =>
    function (this: Date, ...args: Parameters<typeof real.date>) {
      if (String(args[0]).startsWith("kk")) return "M11 5, Thu";
      return original.apply(this, args);
    } as typeof real.date;
  beforeEach(() => {
    Date.prototype.toLocaleDateString = guard(real.date);
    Date.prototype.toLocaleTimeString = guard(real.time);
    Date.prototype.toLocaleString = guard(real.any);
  });
  afterEach(() => {
    Date.prototype.toLocaleDateString = real.date;
    Date.prototype.toLocaleTimeString = real.time;
    Date.prototype.toLocaleString = real.any;
  });

  it("результат тот же", () => {
    setLang("kk");
    assert.deepEqual(formatted(LATE), CASES.kk);
    setLang(undefined);
  });
});

describe("новые вызовы Intl для дат", () => {
  const ROOTS = ["app", "components", "lib"];
  const ALLOWED = new Set(["lib/data/calendar.ts"]);
  const sources = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return sources(path);
      return /\.tsx?$/.test(name) ? [path.replaceAll("\\", "/")] : [];
    });

  it("toLocale*String с датой — только в calendar.ts", () => {
    // Числа (n.toLocaleString(intlLocale())) не считаются: только даты,
    // или локаль языка интерфейса у toLocaleDateString / toLocaleTimeString
    const wrong = ROOTS.flatMap(sources).filter((file) => {
      if (ALLOWED.has(file)) return false;
      const text = readFileSync(file, "utf8");
      return (
        /toLocale(Date|Time)String\(\s*intlLocale\(\)/.test(text) ||
        /toLocaleString\(\s*intlLocale\(\),\s*\{[^}]*\b(day|month|hour|timeZone)\b/.test(
          text,
        ) ||
        /Intl\.DateTimeFormat/.test(text)
      );
    });
    assert.deepEqual(wrong, []);
  });
});
