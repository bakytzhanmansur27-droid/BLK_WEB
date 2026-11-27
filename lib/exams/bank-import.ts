/**
 * Импорт материалов к экзамену без ИИ: вставка текста, .txt, .csv, .xlsx,
 * .docx → вопросы банка (exam_bank_questions). Чистые функции — общие для
 * браузера (предпросмотр) и тестов (scripts/exam-bank.test.ts).
 *
 * Текст: «1. Вопрос» (или «1)», «Вопрос 1:»), варианты «A) …», «A. …»,
 * «a) …», кириллицей «А) Б) В) Г)»; правильный — строкой «Ответ: B» или
 * «*» / «+» перед вариантом; необязательно «Тема: …» и «Пояснение: …».
 * Таблица: вопрос, A…F, правильный, тема, пояснение (заголовки — по-русски,
 * по-казахски или по-английски; без заголовка — по порядку колонок).
 *
 * Вопрос без правильного ответа — не ошибка, а «ответ не указан»: его потом
 * находит ИИ или преподаватель. Ошибки — с номером строки источника.
 * Пределы — как check и триггер exam_bank_questions_guard в базе.
 */
import { tr } from "@/lib/i18n";

export const BANK_LIMITS = {
  questions: 1000,
  fileBytes: 5 * 1024 * 1024,
  text: 2000,
  option: 500,
  topic: 200,
  explanation: 1000,
  minOptions: 2,
  maxOptions: 6,
} as const;

export type AnswerSource = "teacher" | "file" | "ai";
export type AiConfidence = "high" | "medium" | "low";

/** Вопрос банка до записи (поля — как exam_bank_questions). */
export type BankQuestionDraft = {
  text: string;
  options: string[];
  /** Индекс правильного варианта; null — ответ не указан */
  correct: number | null;
  topic: string;
  explanation: string;
  answerSource: AnswerSource;
  aiConfidence: AiConfidence | null;
};

export type BankIssueCode =
  | "empty_text"
  | "few_options"
  | "many_options"
  | "correct_not_option"
  | "several_correct"
  | "duplicate"
  | "duplicate_options"
  | "too_long";

export type BankIssue = { code: BankIssueCode; value?: string | number };

export type ParsedBankQuestion = {
  /** Строка источника, с 1 (текст — строка начала вопроса, таблица — строка листа) */
  line: number;
  question: BankQuestionDraft;
  errors: BankIssue[];
  /** Ответ не указан — не ошибка */
  noAnswer: boolean;
};

/** Текст ошибки на языке интерфейса. */
export function issueText(issue: BankIssue): string {
  return tr(`common.exam_bank.err_${issue.code}`, {
    value: String(issue.value ?? ""),
  });
}

// ─── Очистка ────────────────────────────────────────────────────────────────

/**
 * Без служебной разметки («**жирный**», «__»), неразрывных пробелов,
 * управляющих символов и лишних пробелов — одна строка.
 */
export function cleanBankText(text: string): string {
  return text
    .replace(/\*\*|__/g, "")
    .replace(/[   ]/g, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ключ сравнения вопросов (дубли): без регистра, знаков и пробелов. */
export const questionKey = (text: string) =>
  cleanBankText(text)
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, "");

// ─── Буквы вариантов ────────────────────────────────────────────────────────

const LATIN = "ABCDEF";
const CYRILLIC = "АБВГДЕ";
/** Кириллица, похожая на латиницу (набрано не в той раскладке) */
const LOOKALIKE: Record<string, string> = { А: "A", В: "B", С: "C", Е: "E" };

/**
 * Индекс по букве. strictCyrillic — в вопросе есть Б / Г / Д: значит,
 * варианты по русскому алфавиту (А Б В Г), иначе кириллические А В С Е —
 * опечатки латиницы.
 */
function letterIndex(raw: string, strictCyrillic: boolean): number | null {
  const ch = raw.toUpperCase();
  if (strictCyrillic && CYRILLIC.includes(ch)) return CYRILLIC.indexOf(ch);
  const latin = LOOKALIKE[ch] ?? ch;
  const i = LATIN.indexOf(latin);
  if (i >= 0) return i;
  const c = CYRILLIC.indexOf(ch);
  return c >= 0 ? c : null;
}

const usesStrictCyrillic = (letters: string[]) =>
  letters.some((l) => /[БГДбгд]/.test(l));

// ─── Разбор значения «правильный» ──────────────────────────────────────────

/**
 * «B», «б», «2», «B)», «вариант B», текст варианта → индекс; null — пусто;
 * undefined — значение есть, но среди вариантов его нет.
 */
export function resolveCorrect(
  value: string,
  options: string[],
  letters: string[] = [],
): number | null | undefined {
  const v = cleanBankText(value)
    .replace(/^(вариант|variant|option|нұсқа)\s+/i, "")
    .replace(/[).:.]+$/, "")
    .trim();
  if (!v) return null;
  // Текст варианта целиком («4», «Кант») — главнее буквы и номера
  const byText = options.findIndex((o) => questionKey(o) === questionKey(v));
  if (byText >= 0) return byText;
  const strict = usesStrictCyrillic(letters) || /^[БГДбгд]$/.test(v);
  if (/^[A-FА-ЕСa-fа-ес]$/.test(v)) {
    const want = letterIndex(v, strict);
    // Буквы вариантов из файла: сравниваем букву с буквой (А) В) С) D) —
    // кириллица вперемешку с латиницей), иначе — по позиции
    const i =
      letters.length === options.length
        ? letters.findIndex((l) => letterIndex(l, strict) === want)
        : want;
    return i !== null && i >= 0 && i < options.length ? i : undefined;
  }
  if (/^\d{1,2}$/.test(v)) {
    const n = Number(v);
    return n >= 1 && n <= options.length ? n - 1 : undefined;
  }
  const key = questionKey(v);
  const i = options.findIndex((o) => questionKey(o) === key);
  return i >= 0 ? i : undefined;
}

// ─── Текст ──────────────────────────────────────────────────────────────────

const QUESTION_RE =
  /^(?:(?:вопрос|question|сұрақ)\s*)?(?:№\s*)?(\d{1,4})\s*[.)\]:]\s*(.*)$/i;
const OPTION_RE = /^([*+])?\s*([A-FА-ЕСa-fа-ес])\s*[).:]\s+(.*)$|^([*+])?\s*([A-FА-ЕСa-fа-ес])\)(.*)$/;
const ANSWER_RE =
  /^(?:правильный\s+ответ|правильный|верный\s+ответ|ответ|answer|correct(?:\s+answer)?|key|дұрыс\s+жауап|жауабы|жауап)\s*[:\-–—]\s*(.*)$/i;
const TOPIC_RE = /^(?:тема|topic|тақырып)\s*[:\-–—]\s*(.*)$/i;
const EXPLAIN_RE =
  /^(?:пояснение|объяснение|explanation|түсініктеме|түсіндірме)\s*[:\-–—]\s*(.*)$/i;

type Draft = {
  line: number;
  text: string[];
  options: string[];
  letters: string[];
  marked: number[];
  answer: string | null;
  topic: string;
  explanation: string[];
};

/**
 * Разбор текста. Строки нормализуются (переносы Windows, неразрывные
 * пробелы, «**»), маркеры списка («-», «•») перед вариантами снимаются.
 */
export function parseBankText(source: string): ParsedBankQuestion[] {
  const lines = source.replace(/^﻿/, "").replace(/\r\n?/g, "\n").split("\n");
  const drafts: Draft[] = [];
  let cur: Draft | null = null;
  let stickyTopic = "";
  let last: "text" | "option" | "explanation" | "other" = "other";

  const start = (line: number, text: string): Draft => {
    const d: Draft = {
      line,
      text: text ? [text] : [],
      options: [],
      letters: [],
      marked: [],
      answer: null,
      topic: stickyTopic,
      explanation: [],
    };
    drafts.push(d);
    last = "text";
    return d;
  };

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const line = cleanBankText(raw).replace(/^[-•–·▪◦]\s+/, "");
    if (!line) {
      if (last === "explanation") last = "other";
      return;
    }
    const topic = TOPIC_RE.exec(line);
    if (topic) {
      // «Тема:» перед вопросом — для следующих вопросов, после вариантов — для текущего
      const next = lines.slice(i + 1).map(cleanBankText).find(Boolean) ?? "";
      if (cur && cur.options.length && !QUESTION_RE.test(next))
        cur.topic = cleanBankText(topic[1]);
      else {
        stickyTopic = cleanBankText(topic[1]);
        if (cur && !cur.options.length) cur.topic = stickyTopic;
      }
      last = "other";
      return;
    }
    const answer = ANSWER_RE.exec(line);
    if (answer && cur) {
      cur.answer = answer[1];
      last = "other";
      return;
    }
    const explain = EXPLAIN_RE.exec(line);
    if (explain && cur) {
      cur.explanation.push(explain[1]);
      last = "explanation";
      return;
    }
    const option = cur ? OPTION_RE.exec(line) : null;
    if (option && cur) {
      const mark = option[1] ?? option[4];
      const letter = option[2] ?? option[5];
      let text = (option[3] ?? option[6] ?? "").trim();
      let marked = !!mark;
      // «B) текст *» — отметка после варианта
      if (/\s[*+]$/.test(text) || text === "*" || text === "+") {
        marked = true;
        text = text.replace(/\s*[*+]$/, "").trim();
      }
      if (marked) cur.marked.push(cur.options.length);
      cur.options.push(text);
      cur.letters.push(letter);
      last = "option";
      return;
    }
    const question = QUESTION_RE.exec(line);
    if (question) {
      cur = start(lineNo, question[2].trim());
      return;
    }
    // Простая строка: продолжение пояснения, текста вопроса или новый
    // вопрос без номера (после вариантов предыдущего)
    if (cur && last === "explanation") {
      cur.explanation.push(line);
      return;
    }
    if (cur && !cur.options.length) {
      cur.text.push(line);
      last = "text";
      return;
    }
    cur = start(lineNo, line);
  });

  return drafts.map((d) => {
    const errors: BankIssue[] = [];
    const options = d.options.map((o) => o.trim());
    let correct: number | null = null;
    if (d.marked.length > 1) errors.push({ code: "several_correct" });
    else if (d.marked.length === 1) correct = d.marked[0];
    if (d.answer !== null && !d.marked.length) {
      const r = resolveCorrect(d.answer, options, d.letters);
      if (r === undefined)
        errors.push({ code: "correct_not_option", value: cleanBankText(d.answer) });
      else correct = r;
    }
    const question: BankQuestionDraft = {
      text: d.text.join(" ").trim(),
      options,
      correct,
      topic: d.topic,
      explanation: d.explanation.join(" ").trim(),
      answerSource: "file",
      aiConfidence: null,
    };
    return finish(d.line, question, errors);
  });
}

// ─── Таблица ────────────────────────────────────────────────────────────────

type Columns = {
  question: number;
  options: number[];
  correct: number;
  topic: number;
  explanation: number;
};

const norm = (s: string) => cleanBankText(s).toLowerCase().replace(/ё/g, "е");

/** Колонки по заголовку; null — заголовка нет (тогда по порядку). */
export function bankColumns(header: string[]): Columns | null {
  const h = header.map(norm);
  const find = (re: RegExp) => h.findIndex((c) => re.test(c));
  const question = find(/^(вопрос|текст вопроса|question|сұрақ)$/);
  if (question < 0) return null;
  const options: number[] = [];
  for (let i = 0; i < 6; i++) {
    const at = h.findIndex((c) =>
      new RegExp(
        `^((вариант|variant|option|нұсқа)\\s*)?(${LATIN[i].toLowerCase()}|${CYRILLIC[i].toLowerCase()}|${i + 1})\\)?$`,
      ).test(c),
    );
    if (at >= 0 && at !== question) options.push(at);
  }
  return {
    question,
    options,
    correct: find(/^(правильный( ответ)?|верный( ответ)?|ответ|answer|correct( answer)?|key|дұрыс жауап|жауап)$/),
    topic: find(/^(тема|topic|тақырып)$/),
    explanation: find(/^(пояснение|объяснение|explanation|түсініктеме|түсіндірме)$/),
  };
}

/** По порядку: вопрос, A, B, C, D, правильный, тема, пояснение. */
const POSITIONAL: Columns = {
  question: 0,
  options: [1, 2, 3, 4],
  correct: 5,
  topic: 6,
  explanation: 7,
};

/** Разбор листа (.xlsx / .csv): строка — вопрос. */
export function parseBankTable(rows: string[][]): ParsedBankQuestion[] {
  if (!rows.length) return [];
  const header = bankColumns(rows[0]);
  const cols = header ?? POSITIONAL;
  const out: ParsedBankQuestion[] = [];
  rows.forEach((row, i) => {
    if (header && i === 0) return;
    const cell = (at: number) => (at >= 0 ? cleanBankText(String(row[at] ?? "")) : "");
    if (!row.some((c) => cleanBankText(String(c ?? "")))) return;
    const options = cols.options.map(cell).filter(Boolean);
    const errors: BankIssue[] = [];
    const answer = cell(cols.correct);
    const r = resolveCorrect(answer, options);
    if (r === undefined) errors.push({ code: "correct_not_option", value: answer });
    out.push(
      finish(
        i + 1,
        {
          text: cell(cols.question),
          options,
          correct: r ?? null,
          topic: cell(cols.topic),
          explanation: cell(cols.explanation),
          answerSource: "file",
          aiConfidence: null,
        },
        errors,
      ),
    );
  });
  return out;
}

// ─── Проверки ───────────────────────────────────────────────────────────────

/** Ошибки одного вопроса (без дублей — их считает markDuplicates). */
export function questionIssues(q: BankQuestionDraft): BankIssue[] {
  const errors: BankIssue[] = [];
  if (!q.text) errors.push({ code: "empty_text" });
  else if (q.text.length > BANK_LIMITS.text)
    errors.push({ code: "too_long", value: BANK_LIMITS.text });
  if (q.options.length < BANK_LIMITS.minOptions) errors.push({ code: "few_options" });
  if (q.options.length > BANK_LIMITS.maxOptions)
    errors.push({ code: "many_options", value: BANK_LIMITS.maxOptions });
  if (q.options.some((o) => o.length > BANK_LIMITS.option))
    errors.push({ code: "too_long", value: BANK_LIMITS.option });
  const keys = q.options.map(questionKey);
  if (new Set(keys).size !== keys.length) errors.push({ code: "duplicate_options" });
  if (q.correct !== null && (q.correct < 0 || q.correct >= q.options.length))
    errors.push({ code: "correct_not_option", value: q.correct + 1 });
  if (q.topic.length > BANK_LIMITS.topic)
    errors.push({ code: "too_long", value: BANK_LIMITS.topic });
  if (q.explanation.length > BANK_LIMITS.explanation)
    errors.push({ code: "too_long", value: BANK_LIMITS.explanation });
  return errors;
}

function finish(
  line: number,
  question: BankQuestionDraft,
  errors: BankIssue[],
): ParsedBankQuestion {
  const all = [...errors, ...questionIssues(question)];
  // «Правильный не из вариантов» — одна запись
  const seen = new Set<string>();
  const unique = all.filter((e) => {
    const k = `${e.code}:${e.value ?? ""}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return {
    line,
    question,
    errors: unique,
    noAnswer: question.correct === null && !unique.some((e) => e.code === "correct_not_option"),
  };
}

/**
 * Дубли: тот же вопрос раньше в файле или уже в банке (existing — тексты
 * вопросов банка). Второй и следующие — ошибка с номером строки первого.
 */
export function markDuplicates(
  items: ParsedBankQuestion[],
  existing: string[] = [],
): ParsedBankQuestion[] {
  const bank = new Set(existing.map(questionKey));
  const first = new Map<string, number>();
  return items.map((item) => {
    const key = questionKey(item.question.text);
    if (!key) return item;
    if (bank.has(key))
      return { ...item, errors: [...item.errors, { code: "duplicate", value: "—" }] };
    const at = first.get(key);
    if (at !== undefined)
      return { ...item, errors: [...item.errors, { code: "duplicate", value: at }] };
    first.set(key, item.line);
    return item;
  });
}

export type BankImport = {
  items: ParsedBankQuestion[];
  /** Вопросов больше BANK_LIMITS.questions — лишние отброшены */
  truncated: boolean;
};

/** Итог разбора: дубли отмечены, не больше 1000 вопросов. */
export function finishImport(
  items: ParsedBankQuestion[],
  existing: string[] = [],
  room: number = BANK_LIMITS.questions,
): BankImport {
  const limit = Math.max(0, Math.min(room, BANK_LIMITS.questions));
  return {
    items: markDuplicates(items.slice(0, limit), existing),
    truncated: items.length > limit,
  };
}

/** Сводка предпросмотра. */
export function importSummary(items: ParsedBankQuestion[]) {
  const valid = items.filter((i) => !i.errors.length);
  return {
    total: items.length,
    valid: valid.length,
    errors: items.length - valid.length,
    noAnswer: valid.filter((i) => i.noAnswer).length,
  };
}

// ─── Файл ───────────────────────────────────────────────────────────────────

export class BankFileError extends Error {}

export type BankSource =
  | { kind: "text"; text: string }
  | { kind: "table"; rows: string[][] };

const extension = (name: string) => name.toLowerCase().split(".").pop() ?? "";

/** Поддерживаемые расширения (accept у input). */
export const BANK_FILE_ACCEPT = ".txt,.md,.csv,.xlsx,.docx";

/** Файл → текст или таблица. Не больше 5 МБ; .doc, .pdf — объяснение. */
export async function readBankFile(file: {
  name: string;
  size: number;
  arrayBuffer: () => Promise<ArrayBuffer>;
}): Promise<BankSource> {
  if (file.size > BANK_LIMITS.fileBytes)
    throw new BankFileError(tr("common.exam_bank.err_file_size", { mb: 5 }));
  const ext = extension(file.name);
  if (ext === "txt" || ext === "md") {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const utf8 = new TextDecoder("utf-8").decode(bytes);
    return {
      kind: "text",
      text: utf8.includes("�") ? new TextDecoder("windows-1251").decode(bytes) : utf8,
    };
  }
  if (ext === "csv" || ext === "xlsx") {
    const { readSpreadsheet } = await import("@/lib/xlsx");
    return { kind: "table", rows: await readSpreadsheet(file) };
  }
  if (ext === "docx") {
    const { docxText } = await import("@/lib/ai/docx-text");
    const text = await docxText(new Uint8Array(await file.arrayBuffer()), 20 * 1024 * 1024);
    if (text === null) throw new BankFileError(tr("common.exam_bank.err_file_docx"));
    return { kind: "text", text };
  }
  throw new BankFileError(tr("common.exam_bank.err_file_type"));
}

/** Разбор источника любого вида. */
export const parseBankSource = (source: BankSource) =>
  source.kind === "text" ? parseBankText(source.text) : parseBankTable(source.rows);

// ─── Шаблоны ────────────────────────────────────────────────────────────────

export const BANK_TEMPLATE_TXT = `Тема: Онтология
1. Что изучает онтология?
A) Учение о познании
B) Учение о бытии
C) Учение о ценностях
D) Учение о языке
Ответ: B
Пояснение: Онтология — раздел философии о бытии и сущем.

2. Кто автор «Критики чистого разума»?
A) Гегель
*B) Кант
C) Декарт
D) Юм

Тема: Логика
3. Как называется вывод от общего к частному?
A) Индукция
B) Дедукция
C) Аналогия
D) Абдукция
`;

const csvCell = (s: string) => (/[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

export const BANK_TEMPLATE_ROWS: string[][] = [
  ["Вопрос", "A", "B", "C", "D", "E", "F", "Правильный", "Тема", "Пояснение"],
  [
    "Что изучает онтология?",
    "Учение о познании",
    "Учение о бытии",
    "Учение о ценностях",
    "Учение о языке",
    "",
    "",
    "B",
    "Онтология",
    "Онтология — раздел философии о бытии и сущем.",
  ],
  ["Кто автор «Критики чистого разума»?", "Гегель", "Кант", "Декарт", "Юм", "", "", "B", "Онтология", ""],
  ["Как называется вывод от общего к частному?", "Индукция", "Дедукция", "Аналогия", "Абдукция", "", "", "", "Логика", ""],
];

/** CSV шаблона (UTF-8 с BOM — Excel откроет кириллицу). */
export const bankTemplateCsv = () =>
  "﻿" + BANK_TEMPLATE_ROWS.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
