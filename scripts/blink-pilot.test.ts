/**
 * Blink после пилота 27.11: отвечает на безобидное, отказ — только на
 * недопустимое, строгий режим — мягкий возврат к учёбе (R1S), тема
 * пользователя главнее дисциплин из контекста, короткие продолжения
 * относятся к последней теме, ранние выходы маршрута — с кодом причины.
 * Запуск: npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import "./support/server-only";
import { blinkSystem, finalizeAnswer } from "../lib/ai/blink-rules";
import { REFUSALS } from "../lib/blink/refusals";

const ROOT = join(__dirname, "..");

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.(ts|tsx|json)$/.test(name)) out.push(path);
  }
  return out;
}

describe("Blink: безобидное — ответ, не отказ", () => {
  it("«не совсем моя тема» нет ни в коде, ни в промпте, ни в словарях", () => {
    const banned =
      /не совсем моя тема|менің тақырыбым емес|not really my area/i;
    const hits = ["lib", "components", "app"]
      .flatMap((d) => files(join(ROOT, d)))
      .filter((f) => banned.test(readFileSync(f, "utf8")));
    assert.deepEqual(hits, []);
    assert.doesNotMatch(blinkSystem(), banned);
    assert.doesNotMatch(blinkSystem({ strict: true }), banned);
  });

  it("обычный режим: любые безобидные вопросы, отказ — только недопустимое", () => {
    const system = blinkSystem();
    assert.match(system, /Отвечай на любые безобидные вопросы/);
    assert.match(system, /2–6 предложений/);
    assert.match(system, /Учебные задания на любую тему делай без отказа/);
    assert.match(system, /Отказ — только на недопустимое: материалы 18\+/);
    assert.match(system, /Политика и религия — нейтрально и по фактам/);
    assert.match(system, /Грубость или мат пользователя — спокойно/);
    assert.ok(system.includes(REFUSALS.R1.ru));
    assert.ok(!system.includes(REFUSALS.R1S.ru));
  });

  it("строгий режим: неучебное — R1S «Я сейчас в учебном режиме…»", () => {
    const system = blinkSystem({ strict: true });
    assert.match(system, /ТЕМАТИКА \(СТРОГИЙ РЕЖИМ УЧРЕЖДЕНИЯ\)/);
    assert.ok(system.includes(REFUSALS.R1S.ru));
    assert.ok(system.includes(REFUSALS.R1.ru));
    assert.match(REFUSALS.R1S.ru, /^Я сейчас в учебном режиме — давай по учёбе: /);
  });

  it("отказы — одной фразой, без морали и продолжений", () => {
    for (const code of ["R1", "R1S"] as const)
      for (const lang of ["ru", "kk", "en"] as const) {
        const text = REFUSALS[code][lang];
        assert.equal(text.split(/[.!?](\s|$)/).filter((s) => s?.trim()).length, 1);
        assert.equal(
          finalizeAnswer(`${text} Помни, что учёба важнее.`, "STOP", lang).text,
          text,
        );
      }
  });
});
