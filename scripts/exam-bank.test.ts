/**
 * Банк вопросов к экзамену: импорт без ИИ (lib/exams/bank-import.ts) и
 * разбор ответа модели (lib/exams/bank-ai.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  BANK_TEMPLATE_ROWS,
  BANK_TEMPLATE_TXT,
  cleanBankText,
  finishImport,
  importSummary,
  parseBankTable,
  parseBankText,
  resolveCorrect,
} from "../lib/exams/bank-import";

const codes = (q: { errors: { code: string }[] }) => q.errors.map((e) => e.code);

describe("банк: импорт текста", () => {
  it("шаблон: 3 вопроса, ответы «Ответ:» и «*», темы, пояснение, третий без ответа", () => {
    const items = parseBankText(BANK_TEMPLATE_TXT);
    assert.equal(items.length, 3);
    assert.deepEqual(items.map((i) => i.question.correct), [1, 1, null]);
    assert.deepEqual(items.map((i) => i.question.topic), ["Онтология", "Онтология", "Логика"]);
    assert.match(items[0].question.explanation, /о бытии/);
    assert.deepEqual(items.map((i) => i.errors.length), [0, 0, 0]);
    assert.deepEqual(items.map((i) => i.noAnswer), [false, false, true]);
    assert.equal(items[0].question.answerSource, "file");
    assert.equal(items[0].line, 2);
  });

  it("разные скобки и регистр: A) B. c) D:", () => {
    const [q] = parseBankText("1) Вопрос?\nA) один\nB. два\nc) три\nD: четыре\nОтвет: c");
    assert.deepEqual(q.question.options, ["один", "два", "три", "четыре"]);
    assert.equal(q.question.correct, 2);
  });

  it("кириллица по алфавиту: А) Б) В) Г), ответ «В» — третий", () => {
    const [q] = parseBankText("1. Вопрос?\nА) один\nБ) два\nВ) три\nГ) четыре\nОтвет: В");
    assert.equal(q.question.correct, 2);
  });

  it("кириллица вместо латиницы: А) В) С) D), ответ латинской B — второй", () => {
    const [q] = parseBankText("1. Вопрос?\nА) один\nВ) два\nС) три\nD) четыре\nОтвет: B");
    assert.equal(q.question.correct, 1);
  });

  it("переносы Windows, пустые строки, «**», неразрывные пробелы", () => {
    const text = "\r\n\r\n**1.**  Что такое   **логика**?\r\n\r\nA) Наука\r\n+B) Наука о мышлении\r\n\r\n2. Ещё?\r\nA) да\r\nB) нет\r\n";
    const items = parseBankText(text);
    assert.equal(items.length, 2);
    assert.equal(items[0].question.text, "Что такое логика?");
    assert.equal(items[0].question.correct, 1);
    assert.equal(items[1].question.correct, null);
  });

  it("казахский: «Жауап:», «Тақырып:», «Түсініктеме:»", () => {
    const [q] = parseBankText(
      "Тақырып: Логика\n1. Дедукция дегеніміз не?\nA) Жалпыдан жекеге\nB) Жекеден жалпыға\nЖауап: A\nТүсініктеме: Жалпы ережеден нақты қорытынды.",
    );
    assert.equal(q.question.correct, 0);
    assert.equal(q.question.topic, "Логика");
    assert.match(q.question.explanation, /Жалпы ережеден/);
  });

  it("многострочный вопрос и вопрос без номера после вариантов", () => {
    const items = parseBankText("1. Первая строка\nвторая строка?\nA) x\nB) y\nСледующий вопрос?\nA) p\nB) q\nОтвет: 2");
    assert.equal(items.length, 2);
    assert.equal(items[0].question.text, "Первая строка вторая строка?");
    assert.equal(items[1].question.correct, 1);
  });

  it("ошибки: меньше 2 вариантов, ответ не из вариантов, несколько «*», повтор вариантов", () => {
    const items = parseBankText(
      "1. Один вариант?\nA) x\n2. Ответ мимо?\nA) x\nB) y\nОтвет: E\n3. Два правильных?\n*A) x\n*B) y\n4. Повтор?\nA) x\nB) X",
    );
    assert.deepEqual(codes(items[0]), ["few_options"]);
    assert.deepEqual(codes(items[1]), ["correct_not_option"]);
    assert.equal(items[1].noAnswer, false);
    assert.deepEqual(codes(items[2]), ["several_correct"]);
    assert.deepEqual(codes(items[3]), ["duplicate_options"]);
  });

  it("пустой текст вопроса — ошибка", () => {
    const [q] = parseBankText("1.\nA) x\nB) y");
    assert.ok(codes(q).includes("empty_text"));
  });

  it("дубли в файле и в банке — ошибка с номером строки первого", () => {
    const items = parseBankText("1. Что?\nA) x\nB) y\n2. ЧТО ?\nA) x\nB) y\n3. Было в банке\nA) x\nB) y");
    const { items: checked } = finishImport(items, ["Было в банке"]);
    assert.deepEqual(codes(checked[0]), []);
    assert.deepEqual(checked[1].errors, [{ code: "duplicate", value: 1 }]);
    assert.deepEqual(codes(checked[2]), ["duplicate"]);
  });

  it("сводка: без ошибок, с ошибками, без ответа", () => {
    const { items } = finishImport(parseBankText(BANK_TEMPLATE_TXT + "\n4. Сломан\nA) x"));
    assert.deepEqual(importSummary(items), { total: 4, valid: 3, errors: 1, noAnswer: 1 });
  });

  it("больше 1000 вопросов — лишние отброшены", () => {
    const text = Array.from({ length: 1003 }, (_, i) => `${i + 1}. Вопрос ${i}?\nA) x\nB) y`).join("\n");
    const result = finishImport(parseBankText(text));
    assert.equal(result.items.length, 1000);
    assert.equal(result.truncated, true);
  });

  it("очистка: «**», пробелы, управляющие символы", () => {
    assert.equal(cleanBankText("  **Жирный**\tтекст\u0007  "), "Жирный текст");
  });
});

describe("банк: импорт таблицы", () => {
  it("шаблон CSV/XLSX: заголовки, ответ буквой, пустой ответ", () => {
    const items = parseBankTable(BANK_TEMPLATE_ROWS);
    assert.equal(items.length, 3);
    assert.deepEqual(items.map((i) => i.question.correct), [1, 1, null]);
    assert.equal(items[0].question.options.length, 4);
    assert.equal(items[0].line, 2);
    assert.equal(items[2].question.topic, "Логика");
  });

  it("заголовки по-английски и по-казахски, ответ текстом и номером", () => {
    const en = parseBankTable([
      ["Question", "A", "B", "C", "Answer", "Topic"],
      ["2+2?", "3", "4", "5", "4", "Math"],
    ]);
    assert.equal(en[0].question.correct, 1);
    const kk = parseBankTable([
      ["Сұрақ", "А", "Б", "В", "Дұрыс жауап", "Тақырып"],
      ["Сұрақ?", "бір", "екі", "үш", "3", "Тақырып 1"],
    ]);
    assert.equal(kk[0].question.correct, 2);
    assert.equal(kk[0].question.topic, "Тақырып 1");
  });

  it("без заголовка — по порядку; пустые строки пропускаются; неверный ответ — ошибка", () => {
    const items = parseBankTable([
      ["Вопрос 1?", "a", "b", "", "", "B"],
      ["", "", ""],
      ["Вопрос 2?", "a", "b", "", "", "Z"],
    ]);
    assert.equal(items.length, 2);
    assert.equal(items[0].question.correct, 1);
    assert.deepEqual(codes(items[1]), ["correct_not_option"]);
    assert.equal(items[1].line, 3);
  });

  it("resolveCorrect: буква, номер, текст, пусто, мимо", () => {
    const o = ["Кант", "Гегель", "Юм"];
    assert.equal(resolveCorrect("b)", o), 1);
    assert.equal(resolveCorrect("Вариант C", o), 2);
    assert.equal(resolveCorrect("3", o), 2);
    assert.equal(resolveCorrect("гегель", o), 1);
    assert.equal(resolveCorrect("", o), null);
    assert.equal(resolveCorrect("7", o), undefined);
  });
});
