/**
 * Импорт банка в формате Платонуса (lib/exams/bank-platonus.ts) и выбор
 * формата (bank-parse.ts). Фикстуры — синтетические.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DOCX_MEDIA, docxText } from "../lib/ai/docx-text";
import { finishImport, importSummary, readBankFile } from "../lib/exams/bank-import";
import { parseBank } from "../lib/exams/bank-parse";
import { BANK_TEMPLATE_PLATONUS, isPlatonus, parsePlatonus } from "../lib/exams/bank-platonus";
import { zip } from "../lib/xlsx";

const enc = new TextEncoder();
const codes = (q: { errors: { code: string }[] }) => q.errors.map((e) => e.code);

/** Синтетический вопрос Платонуса: правильный — первым, как в выгрузке. */
const platonusQuestion = (n: number, level = 1) =>
  `<question${level}> Вопрос номер ${n}: что верно? <variantright> Верный ${n} <variant> Неверный ${n}-1 <variant> Неверный ${n}-2 <variant> Неверный ${n}-3 <variant> Неверный ${n}-4`;

const docx = (body: string) =>
  zip([
    {
      name: "word/document.xml",
      data: enc.encode(
        `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`,
      ),
    },
  ]);
const run = (t: string) => `<w:r><w:t xml:space="preserve">${t.replace(/</g, "&lt;").replace(/>/g, "&gt;")}</w:t></w:r>`;

describe("Платонус: формат", () => {
  it("автоопределение: теги есть — Платонус, иначе прежний текст", () => {
    assert.equal(isPlatonus(BANK_TEMPLATE_PLATONUS), true);
    assert.equal(isPlatonus("1. Вопрос\nA) да\nB) нет"), false);
    assert.equal(isPlatonus("<question> без вариантов"), false);
    assert.equal(parseBank({ kind: "text", text: BANK_TEMPLATE_PLATONUS }).format, "platonus");
    assert.equal(parseBank({ kind: "text", text: "1. Вопрос\nA) да\nB) нет" }).format, "text");
  });

  it("шаблон: 3 вопроса, правильный — после <variantright>, источник — файл", () => {
    const items = parsePlatonus(BANK_TEMPLATE_PLATONUS);
    assert.equal(items.length, 3);
    assert.deepEqual(items.map((i) => i.question.correct), [0, 0, 0]);
    assert.deepEqual(items.map((i) => i.question.options.length), [5, 5, 5]);
    assert.deepEqual(items.map((i) => i.errors.length), [0, 0, 0]);
    assert.equal(items[0].question.answerSource, "file");
    assert.equal(items[1].question.options[0], "Кант");
  });

  it("весь файл одной строкой — разбор по тегам", () => {
    const text =
      "<question1> Основные принципы ООП: <variantright> Инкапсуляция, наследование, полиморфизм <variant> Наследование, дедукция, инкапсуляция <variant> Индукция, наследование, полиморфизм <variant> Полиграфия, наследование <variant> Инкапсуляция, наследование, делегирование" +
      "<question1> Языки программирования классифицируют по группам: <variantright> процедурные, объектно-ориентированные, функциональные и логические <variant> только процедурные <variant> только логические";
    const items = parsePlatonus(text);
    assert.equal(items.length, 2);
    assert.equal(items[0].question.text, "Основные принципы ООП:");
    assert.equal(items[0].question.options[0], "Инкапсуляция, наследование, полиморфизм");
    assert.equal(items[0].question.options.length, 5);
    assert.equal(items[1].question.options.length, 3);
    assert.equal(items[1].question.correct, 0);
  });

  it("с переносами: строка вопроса — номер строки источника; многострочный текст склеен", () => {
    const text = "Тест по философии\n\n<question1>\nЧто такое\nонтология?\n<variantright>\nУчение о бытии\n<variant>\nУчение о познании\n\n<question1>\nВторой?\n<variant> a\n<variantright> b";
    const items = parsePlatonus(text);
    assert.equal(items.length, 2);
    assert.equal(items[0].line, 3);
    assert.equal(items[0].question.text, "Что такое онтология?");
    assert.equal(items[1].line, 11);
    assert.equal(items[1].question.correct, 1);
  });

  it("уровни <question1>…<question3>, регистр, пробелы в теге, закрывающие теги, &lt;", () => {
    const text =
      "<QUESTION1>Первый</QUESTION1><Variant>а</Variant><VARIANTRIGHT>б</VARIANTRIGHT>" +
      "< question2 >Второй< variantright >в< variant >г" +
      "&lt;question3&gt;Третий&lt;variantright&gt;д&lt;variant&gt;е";
    const items = parsePlatonus(text);
    assert.deepEqual(items.map((i) => i.level), [1, 2, 3]);
    assert.deepEqual(items.map((i) => i.question.text), ["Первый", "Второй", "Третий"]);
    assert.deepEqual(items.map((i) => i.question.correct), [1, 0, 0]);
    assert.deepEqual(items.map((i) => i.question.options), [["а", "б"], ["в", "г"], ["д", "е"]]);
  });

  it("без <variantright> — «ответ не указан», не ошибка", () => {
    const [q] = parsePlatonus("<question>Без ключа <variant> a <variant> b <variant> c");
    assert.equal(q.question.correct, null);
    assert.equal(q.noAnswer, true);
    assert.deepEqual(q.errors, []);
  });

  it("два <variantright> — отдельная ошибка и отдельный счётчик", () => {
    const items = parsePlatonus(
      "<question>Два ключа <variantright> a <variantright> b <variant> c" + platonusQuestion(2),
    );
    assert.deepEqual(codes(items[0]), ["several_correct"]);
    assert.equal(items[0].question.correct, null);
    assert.equal(items[0].noAnswer, false);
    const s = importSummary(items);
    assert.equal(s.several, 1);
    assert.equal(s.errors, 0);
    assert.equal(s.valid, 1);
  });

  it("пустой вариант пропускается; пустой правильный — ответ не указан", () => {
    const [a, b] = parsePlatonus(
      "<question>Q1 <variantright> a <variant>   <variant> b" +
        "<question>Q2 <variantright>  <variant> a <variant> b",
    );
    assert.deepEqual(a.question.options, ["a", "b"]);
    assert.equal(a.question.correct, 0);
    assert.deepEqual(b.question.options, ["a", "b"]);
    assert.equal(b.question.correct, null);
    assert.equal(b.noAnswer, true);
  });

  it("казахский текст и формулы как текст", () => {
    const [q] = parsePlatonus(
      "<question2> Айнымалы мәні қандай: x = 2 * (3 + 4)? <variantright> 14 <variant> 10 <variant> ұзындығы < 5 емес",
    );
    assert.equal(q.question.text, "Айнымалы мәні қандай: x = 2 * (3 + 4)?");
    assert.equal(q.question.options[2], "ұзындығы < 5 емес");
    assert.equal(q.question.correct, 0);
  });

  it("текст до первого вопроса не попадает в вопросы", () => {
    const items = parsePlatonus("Дисциплина: ООП <variant> мусор " + platonusQuestion(1));
    assert.equal(items.length, 1);
    assert.equal(items[0].question.text, "Вопрос номер 1: что верно?");
  });

  it("длинные вопросы — до 20 000 символов, без ошибок длины", () => {
    const long = "слово ".repeat(1000).trim();
    const [q] = parsePlatonus(`<question>${long}<variantright>${long}<variant>b`);
    assert.deepEqual(q.errors, []);
  });

  it("2000 вопросов разбираются меньше чем за 2 с; дубли не находятся", () => {
    const text = Array.from({ length: 2000 }, (_, i) => platonusQuestion(i + 1, (i % 3) + 1)).join(" ");
    const t0 = performance.now();
    const { items } = finishImport(parseBank({ kind: "text", text }).items);
    const ms = performance.now() - t0;
    assert.equal(items.length, 2000);
    assert.equal(importSummary(items).valid, 2000);
    assert.ok(ms < 2000, `${Math.round(ms)} мс`);
  });
});

describe("Платонус: .docx", () => {
  it("мягкие переносы <w:br/> — строки, а не пробелы", async () => {
    const text = await docxText(
      docx(`<w:p><w:r><w:t>Строка 1</w:t><w:br/><w:t>Строка 2</w:t></w:r></w:p>`),
    );
    assert.equal(text?.trim(), "Строка 1\nСтрока 2");
  });

  it("одним абзацем, теги разбиты на куски, картинка и таблица без тегов пропущены", async () => {
    const body =
      `<w:p>${run("<ques")}${run("tion1> Что на рисунке?")}<w:r><w:drawing><wp:inline/></w:drawing></w:r>${run(" <variantright> Круг <variant> Квадрат")}</w:p>` +
      `<w:tbl><w:tr><w:tc><w:p>${run("ячейка без тегов")}</w:p></w:tc></w:tr></w:tbl>` +
      `<w:p>${run("<question1> Второй <variantright> да <variant> нет")}</w:p>`;
    const bytes = docx(body);
    const raw = await docxText(bytes, undefined, { media: true });
    assert.ok(raw?.includes(DOCX_MEDIA));
    const source = await readBankFile({
      name: "VP.docx",
      size: bytes.length,
      arrayBuffer: async () => bytes.slice().buffer,
    });
    const { format, items } = parseBank(source);
    assert.equal(format, "platonus");
    assert.equal(items.length, 2);
    assert.equal(items[0].question.text, "Что на рисунке?");
    assert.equal(items[0].media, true);
    assert.equal(items[1].question.options.includes("ячейка без тегов"), false);
    assert.equal(items[0].question.options.join("|"), "Круг|Квадрат");
    assert.equal(importSummary(items).media, 1);
  });

  it("вопросы в таблице с тегами — разбираются", async () => {
    const bytes = docx(
      `<w:tbl><w:tr><w:tc><w:p>${run("<question> В ячейке <variantright> да <variant> нет")}</w:p></w:tc></w:tr></w:tbl>`,
    );
    const source = await readBankFile({ name: "t.docx", size: bytes.length, arrayBuffer: async () => bytes.slice().buffer });
    const { items } = parseBank(source);
    assert.equal(items.length, 1);
    assert.equal(items[0].question.correct, 0);
    assert.equal(items[0].media, undefined);
  });

  it("файл больше настройки учреждения — понятная ошибка", async () => {
    await assert.rejects(
      readBankFile({ name: "a.txt", size: 3 * 1024 * 1024, arrayBuffer: async () => new ArrayBuffer(0) }, 2),
      /2/,
    );
  });
});
