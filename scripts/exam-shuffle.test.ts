/**
 * Перемешивание попытки подготовки к экзамену (lib/exams/shuffle.ts):
 * равномерность позиции правильного ответа, фиксированный порядок на
 * попытку (обновление страницы), проверка по исходному индексу, вопросы
 * «Все перечисленное» без перемешивания.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parsePlatonus } from "../lib/exams/bank-platonus";
import { isCorrect, type PoolQuestion } from "../lib/exams/readiness";
import {
  attemptKey,
  attemptQuestions,
  clearAttempt,
  keepsOptionOrder,
  loadAttempt,
  saveAttempt,
  seededRandom,
} from "../lib/exams/shuffle";

/** Пул из синтетического Платонуса: правильный всегда первый (как в выгрузке). */
const text = Array.from(
  { length: 40 },
  (_, i) => `<question1> Вопрос ${i}? <variantright> Верно ${i} <variant> Нет ${i}-1 <variant> Нет ${i}-2 <variant> Нет ${i}-3 <variant> Нет ${i}-4`,
).join("\n");
const parsed = parsePlatonus(text);
const pool: PoolQuestion[] = parsed.map((p, i) => ({
  id: `q${i}`,
  topic: "",
  position: i + 1,
  text: p.question.text,
  options: p.question.options,
  correct: [p.question.correct!],
  explanation: "",
}));

const memory = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
};

describe("перемешивание попытки", () => {
  it("в фикстуре Платонуса правильный — всегда первый", () => {
    assert.ok(pool.every((q) => q.correct[0] === 0));
  });

  it("1000 попыток: позиция правильного ответа распределена равномерно", () => {
    const counts = [0, 0, 0, 0, 0];
    const rnd = seededRandom(42);
    for (let a = 0; a < 1000; a++) {
      const [q] = attemptQuestions(pool, { seed: Math.floor(rnd() * 2 ** 31), size: 1, shuffleOptions: true });
      counts[q.order.indexOf(0)]++;
    }
    // 200 ± 60 на позицию (≈ 5 сигм)
    assert.ok(counts.every((c) => c > 140 && c < 260), counts.join(","));
  });

  it("подборка 10 и порядок вопросов — случайные, разные у разных попыток", () => {
    const a = attemptQuestions(pool, { seed: 1, size: 10, shuffleOptions: true }).map((q) => q.id);
    const b = attemptQuestions(pool, { seed: 2, size: 10, shuffleOptions: true }).map((q) => q.id);
    assert.equal(a.length, 10);
    assert.notDeepEqual(a, b);
    const all = attemptQuestions(pool, { seed: 3, shuffleOptions: true }).map((q) => q.id);
    assert.equal(all.length, 40);
    assert.notDeepEqual(all, pool.map((q) => q.id));
  });

  it("обновление страницы посреди попытки: тот же порядок вопросов и вариантов, те же ответы", () => {
    const store = memory();
    const key = attemptKey("e1", "s1", "training");
    const first = attemptQuestions(pool, { seed: 777, size: 20, shuffleOptions: true });
    saveAttempt(
      key,
      { v: 1, seed: 777, ids: first.map((q) => q.id), answers: { [first[0].id]: [0] }, index: 5, startedAt: "2026-11-28T10:00:00Z" },
      store,
    );
    const back = loadAttempt(key, pool, store);
    assert.ok(back);
    const again = attemptQuestions(pool, { seed: back.seed, ids: back.ids, shuffleOptions: true });
    assert.deepEqual(again.map((q) => [q.id, q.options]), first.map((q) => [q.id, q.options]));
    assert.equal(back.index, 5);
    assert.deepEqual(back.answers[first[0].id], [0]);
    clearAttempt(key, store);
    assert.equal(loadAttempt(key, pool, store), null);
  });

  it("сохранённая попытка с вопросом, которого нет в пуле, — не восстанавливается", () => {
    const store = memory();
    const key = attemptKey("e1", "s1", "exam");
    saveAttempt(key, { v: 1, seed: 1, ids: ["q1", "нет"], answers: {}, index: 0, startedAt: "" }, store);
    assert.equal(loadAttempt(key, pool, store), null);
  });

  it("проверка верна при любом порядке: ответ — в исходном индексе", () => {
    for (let seed = 0; seed < 200; seed++) {
      const [q] = attemptQuestions(pool, { seed, size: 1, shuffleOptions: true });
      const original = pool.find((p) => p.id === q.id)!;
      // Студент нажал вариант на экране с текстом правильного
      const shown = q.options.indexOf(original.options[original.correct[0]]);
      const answer = q.order[shown];
      assert.ok(isCorrect([answer], original.correct));
      // Неверный вариант на экране — неверный и в базе
      const wrongShown = (shown + 1) % q.options.length;
      assert.ok(!isCorrect([q.order[wrongShown]], original.correct));
      assert.equal(q.options[shown], original.options[answer]);
    }
  });

  it("«Все перечисленное», «A и B», all of the above, барлығы дұрыс — без перемешивания", () => {
    for (const last of ["Все перечисленное", "Всё вышеперечисленное", "Ничего из перечисленного", "A и B", "а и в", "Оба варианта верны", "All of the above", "None of the above", "Барлығы дұрыс", "Жоғарыдағылардың барлығы", "A және B"])
      assert.equal(keepsOptionOrder(["один", "два", "три", last]), true, last);
    for (const plain of [["Кант", "Гегель", "Юм"], ["Инкапсуляция, наследование", "Индукция и дедукция", "Все языки"], ["x = 2 и y = 3", "x = 1"]])
      assert.equal(keepsOptionOrder(plain), false, plain.join("|"));
    const q: PoolQuestion = { ...pool[0], id: "all", options: ["a", "b", "c", "Все перечисленное"], correct: [3] };
    for (let seed = 0; seed < 50; seed++) {
      const [x] = attemptQuestions([q], { seed, shuffleOptions: true });
      assert.deepEqual(x.order, [0, 1, 2, 3]);
    }
  });

  it("настройка экзамена выключена — варианты в порядке банка", () => {
    const list = attemptQuestions(pool, { seed: 9, shuffleOptions: false });
    assert.ok(list.every((q) => q.order.every((v, i) => v === i)));
  });

  it("«Работа над ошибками» и повторная попытка — новый порядок (новый seed)", () => {
    const mistakes = pool.slice(0, 6);
    const a = attemptQuestions(mistakes, { seed: 11, shuffleOptions: true });
    const b = attemptQuestions(mistakes, { seed: 12, shuffleOptions: true });
    assert.notDeepEqual(
      a.map((q) => [q.id, q.order]),
      b.map((q) => [q.id, q.order]),
    );
    assert.notEqual(attemptKey("e", "s", "mistakes"), attemptKey("e", "s", "training"));
  });
});
