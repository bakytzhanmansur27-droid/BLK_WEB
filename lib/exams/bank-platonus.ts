/**
 * Формат Платонуса — выгрузка тестов из АИС «Платонус» (и шаблоны многих
 * вузов по её образцу):
 *
 *   <question1> Основные принципы ООП:
 *   <variantright> Инкапсуляция, наследование, полиморфизм
 *   <variant> Наследование, дедукция, инкапсуляция
 *   <variant> …
 *
 * <questionN> — вопрос (цифра — уровень или группа сложности, необязательна),
 * <variantright> — правильный вариант, <variant> — неправильные. Разбор —
 * по тегам, переносы строк не нужны: после .docx весь файл бывает одной
 * строкой. Теги — без учёта регистра, с пробелами внутри («< variant >»),
 * закрывающие (</question>) пропускаются, &lt;…&gt; — тоже теги.
 *
 * Правильный — вариант после <variantright> (answer_source = file);
 * несколько <variantright> — ошибка several_correct (в предпросмотре —
 * отдельной строкой и счётчиком), нет ни одного — «ответ не указан».
 * Пустые варианты пропускаются. Картинки и таблицы .docx (маркеры
 * docxText({ media })) не импортируются, вопрос помечается media.
 */
import { DOCX_MEDIA, DOCX_TABLE_END, DOCX_TABLE_START } from "@/lib/ai/docx-text";
import { cleanBankText, finish, type BankIssue, type ParsedBankQuestion } from "./bank-import";

const TAG = /<\s*(\/)?\s*(question|variantright|variant)\s*(\d*)\s*>/gi;
const HAS_QUESTION = /<\s*question\s*\d*\s*>/i;
const HAS_VARIANT = /<\s*variant(?:right)?\s*\d*\s*>/i;

/** HTML-сущности тегов (файл сохранён из веб-страницы) — обычные «<» «>». */
const unescapeTags = (text: string) => text.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">");

/** Текст в формате Платонуса: есть и <question…>, и <variant…>. */
export function isPlatonus(text: string): boolean {
  const t = unescapeTags(text);
  return HAS_QUESTION.test(t) && HAS_VARIANT.test(t);
}

/**
 * Таблицы .docx: с тегами — разворачиваем (вопросы в ячейках), без тегов —
 * пропускаем целиком (маркер картинки: вопрос получит пометку media).
 */
function dropTables(text: string): string {
  if (!text.includes(DOCX_TABLE_START)) return text;
  const re = new RegExp(`${DOCX_TABLE_START}([\\s\\S]*?)${DOCX_TABLE_END}`, "g");
  return text
    .replace(re, (_, inner: string) =>
      HAS_QUESTION.test(inner) || HAS_VARIANT.test(inner) ? inner : DOCX_MEDIA,
    )
    .replace(new RegExp(`[${DOCX_TABLE_START}${DOCX_TABLE_END}]`, "g"), " ");
}

type Draft = {
  line: number;
  level?: number;
  text: string;
  options: { text: string; right: boolean }[];
};

/** Разбор текста Платонуса. */
export function parsePlatonus(source: string): ParsedBankQuestion[] {
  const text = dropTables(unescapeTags(source.replace(/^﻿/, "")));
  const drafts: Draft[] = [];
  let cur: Draft | null = null;
  /** Куда идёт текст между тегами: вопрос, вариант или никуда (до первого вопроса) */
  let target: { set: (s: string) => void } | null = null;
  let line = 1;
  let lineAt = 0;
  const lineOf = (at: number) => {
    for (let i = lineAt; i < at; i++) if (text.charCodeAt(i) === 10) line++;
    lineAt = at;
    return line;
  };

  let last = 0;
  TAG.lastIndex = 0;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    target?.set(text.slice(last, m.index));
    last = TAG.lastIndex;
    if (m[1]) {
      // Закрывающий тег: текст после него до следующего тега — никуда
      target = null;
      continue;
    }
    const kind = m[2].toLowerCase();
    if (kind === "question") {
      const d: Draft = {
        line: lineOf(m.index),
        level: m[3] ? Number(m[3]) : undefined,
        text: "",
        options: [],
      };
      drafts.push(d);
      cur = d;
      target = { set: (s) => (d.text += s) };
      continue;
    }
    if (!cur) {
      target = null;
      continue;
    }
    const option = { text: "", right: kind === "variantright" };
    cur.options.push(option);
    target = { set: (s) => (option.text += s) };
  }
  target?.set(text.slice(last));

  return drafts.map((d) => {
    let media = d.text.includes(DOCX_MEDIA);
    const options: string[] = [];
    const right: number[] = [];
    for (const o of d.options) {
      if (o.text.includes(DOCX_MEDIA)) media = true;
      const v = cleanBankText(o.text);
      // Пустой вариант (в том числе пустой правильный) — пропускаем
      if (!v) continue;
      if (o.right) right.push(options.length);
      options.push(v);
    }
    const errors: BankIssue[] = right.length > 1 ? [{ code: "several_correct" }] : [];
    const item = finish(
      d.line,
      {
        text: cleanBankText(d.text),
        options,
        correct: right.length === 1 ? right[0] : null,
        topic: "",
        explanation: "",
        answerSource: "file",
        aiConfidence: null,
      },
      errors,
    );
    return {
      ...item,
      // Несколько правильных — не «ответ не указан»: ИИ его не ищет
      noAnswer: item.noAnswer && right.length < 2,
      level: d.level,
      media: media || undefined,
    };
  });
}

/** Шаблон для скачивания в формате Платонуса. */
export const BANK_TEMPLATE_PLATONUS = `<question1> Что изучает онтология?
<variantright> Учение о бытии
<variant> Учение о познании
<variant> Учение о ценностях
<variant> Учение о языке
<variant> Учение о государстве

<question1> Кто автор «Критики чистого разума»?
<variantright> Кант
<variant> Гегель
<variant> Декарт
<variant> Юм
<variant> Платон

<question2> Как называется вывод от общего к частному?
<variantright> Дедукция
<variant> Индукция
<variant> Аналогия
<variant> Абдукция
<variant> Интуиция
`;
