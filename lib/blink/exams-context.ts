/**
 * Блок «Экзамены» в данных студента для Blink: ближайшие экзамены группы
 * (дисциплина, дата, время, форма, место, сколько дней, готовность) и
 * подготовка к одному экзамену — названному в вопросе, иначе ближайшему:
 * темы банка преподавателя, слабые темы, последние ошибки и вопросы для
 * «спроси меня» — из опубликованного банка вопросов экзамена. Весь банк в
 * модель не уходит: только ошибки студента и до QUIZ_MAX вопросов по
 * названной / слабым темам (blinkBankSelection). Ключи и пояснения этих
 * вопросов сервер берёт отдельно (platform-server.ts). Чистые функции.
 *
 * Только когда вопрос про экзамены, сессию, подготовку или ошибки —
 * needsExamData(). Ничего выдуманного: нет экзаменов — так и пишем, нет
 * опубликованных материалов — пишем, что материалов преподавателя нет.
 */
import { daysUntil, sortExams, type Exam } from "@/lib/exams/exams";
import {
  examReadiness,
  type ExamPool,
  type PracticeAttempt,
} from "@/lib/exams/readiness";

/** Потолок блока, символов. */
export const EXAMS_CONTEXT_MAX = 3500;
/** Сколько экзаменов перечислить, вопросов дать и ошибок показать. */
const EXAMS_MAX = 10;
const QUIZ_MAX = 12;
const MISTAKES_MAX = 6;

const KIND: Record<Exam["kind"], string> = {
  exam: "экзамен",
  credit: "зачёт",
  iga: "ИГА",
};
const FORMAT: Record<Exam["format"], string> = {
  computer_test: "компьютерное тестирование",
  oral: "устно",
  written: "письменно",
  practice: "практика",
  other: "другое",
};
const WEEKDAYS = ["вс", "пн", "вт", "ср", "чт", "пт", "сб"];
const LETTERS = "АБВГДЕ";

const lower = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

function dateText(iso: string) {
  const [y, m, d] = iso.split("-");
  const weekday = WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${d}.${m}.${y}`;
}

/** Экзамен, названный в вопросе (по первым буквам названия), иначе null. */
export function mentionedExam(question: string, exams: Exam[]): Exam | null {
  const q = lower(question);
  return (
    exams.find((e) =>
      lower(e.subject)
        .split(/[\s/,()-]+/)
        .some((w) => w.length >= 5 && q.includes(w.slice(0, 6))),
    ) ?? null
  );
}

export type ExamsContextInput = {
  exams: Exam[];
  /** Пул подготовки (опубликованный банк, без ключей) по id экзамена */
  pools: Record<string, ExamPool>;
  attempts: PracticeAttempt[];
  question: string;
  now: Date;
  /** Ключи и пояснения выбранных вопросов (blinkBankSelection) */
  keys?: Record<string, BankKey>;
};

/** Ключ вопроса банка для Blink: индекс правильного и пояснение. */
export type BankKey = { correct: number; explanation: string };

const upcomingOf = (exams: Exam[], now: Date) =>
  sortExams(exams).filter((e) => daysUntil(e.date, now) >= 0);

/**
 * Какие вопросы банка нужны Blink с ключами: экзамен в фокусе (названный
 * или ближайший), его ошибки (до MISTAKES_MAX) и вопросы для «спроси меня»
 * (до QUIZ_MAX): сначала тема, названная в вопросе, затем слабые темы,
 * затем остальные — не весь банк.
 */
export function blinkBankSelection({
  exams,
  pools,
  attempts,
  question,
  now,
}: Omit<ExamsContextInput, "keys">): { examId: string; mistakes: string[]; quiz: string[] } | null {
  const upcoming = upcomingOf(exams, now);
  const focus = mentionedExam(question, upcoming) ?? upcoming[0];
  const pool = focus ? pools[focus.id] : undefined;
  if (!focus || !pool || !pool.topics.length) return null;
  const r = examReadiness(pool, attempts.filter((a) => a.examId === focus.id));
  const mistakes = r.mistakes.slice(0, MISTAKES_MAX);
  const q = lower(question);
  const named = pool.topics.filter(
    (t) =>
      !!t.title &&
      lower(t.title)
        .split(/[s,()-]+/)
        .some((w) => w.length >= 5 && q.includes(w.slice(0, 6))),
  );
  const weak = new Set(r.weak.map((t) => t.key));
  const ordered = [
    ...named,
    ...pool.topics.filter((t) => weak.has(t.key) && !named.includes(t)),
    ...pool.topics.filter((t) => !weak.has(t.key) && !named.includes(t)),
  ];
  const taken = new Set(mistakes);
  const quiz: string[] = [];
  for (const t of ordered)
    for (const x of t.questions)
      if (quiz.length < QUIZ_MAX && !taken.has(x.id)) {
        quiz.push(x.id);
        taken.add(x.id);
      }
  return { examId: focus.id, mistakes, quiz };
}

/**
 * Текст блока. Прошедшие экзамены не перечисляются; фокус — названный или
 * ближайший предстоящий.
 */
export function examsContext({
  exams,
  pools,
  attempts,
  question,
  now,
  keys = {},
}: ExamsContextInput): string {
  const upcoming = upcomingOf(exams, now);
  const today = new Date(now.getTime() + 5 * 3600_000).toISOString().slice(0, 10);
  const out: string[] = [`Сегодня: ${dateText(today)}.`];
  // Неделя считается здесь, а не моделью: «на этой неделе» — пн…вс
  const weekday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const shift = (n: number) =>
    new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const weekEnd = shift(6 - weekday);
  const thisWeek = upcoming.filter((e) => e.date <= weekEnd);
  out.push(
    `Эта неделя: ${dateText(shift(-weekday))} — ${dateText(weekEnd)}; экзаменов на этой неделе: ${thisWeek.length ? thisWeek.map((e) => `«${oneLine(e.subject)}» ${dateText(e.date)}`).join(", ") : "нет"}.`,
  );
  if (!upcoming.length) {
    out.push(
      "Экзамены (раздел «Расписание → Экзамены»): студенту пока не добавлено ни одного предстоящего экзамена. Дат не придумывай — скажи, что экзамены ещё не добавлены, и предложи общий план подготовки без дат.",
    );
    return out.join("\n");
  }
  const readinessOf = (e: Exam) => {
    const pool = pools[e.id];
    if (!pool || !pool.topics.length) return "материалов преподавателя нет";
    const r = examReadiness(pool, attempts.filter((a) => a.examId === e.id));
    return r.percent === null ? "нет данных (ещё не тренировался)" : `${r.percent}%`;
  };
  out.push(
    "Экзамены студента (раздел «Расписание → Экзамены»; других нет — даты, время, аудитории и преподавателей не выдумывай):",
  );
  for (const e of upcoming.slice(0, EXAMS_MAX)) {
    const days = daysUntil(e.date, now);
    const place = [e.building, e.room ? `ауд. ${e.room}` : "", e.roomType]
      .filter(Boolean)
      .join(", ");
    out.push(
      `— ${dateText(e.date)}, ${e.startsAt}–${e.endsAt}: ${oneLine(e.subject)} — ${KIND[e.kind]}, ${FORMAT[e.format]}${place ? `; ${place}` : ""}${e.teacherName ? `; ${e.teacherName}` : ""}; ${days === 0 ? "сегодня" : days === 1 ? "завтра" : `через ${days} дн.`}; готовность: ${readinessOf(e)}`,
    );
  }

  const focus = mentionedExam(question, upcoming) ?? upcoming[0];
  const pool = pools[focus.id];
  const left = daysUntil(focus.date, now);
  out.push(
    `Подготовка к «${oneLine(focus.subject)}» — экзамен ${dateText(focus.date)} в ${focus.startsAt}, до него ${left} дн. (в плане назови эту дату; дней в плане — не больше ${left}):`,
  );
  if (!pool || !pool.topics.length) {
    out.push(
      "  Материалов преподавателя к этому экзамену пока нет (банк вопросов не опубликован). Если просят «спроси меня» или «разбери ошибки» — честно скажи, что материалов преподавателя пока нет, и предложи общий разбор темы по названию дисциплины; вопросов «из программы курса» и правильных ответов не выдумывай.",
    );
    return cap(out);
  }
  const mine = attempts.filter((a) => a.examId === focus.id);
  const r = examReadiness(pool, mine);
  const total = pool.topics.reduce((n, t) => n + t.questions.length, 0);
  out.push(
    `  Материалы преподавателя: ${total} вопр.; темы: ${pool.topics.map((t) => `«${oneLine(t.title || "Общие вопросы")}» (${t.questions.length})`).join(", ")}.`,
  );
  out.push(
    r.percent === null
      ? "  Готовность: нет данных — студент ещё не тренировался."
      : `  Готовность: ${r.percent}% (верных последних ответов ${r.topics.reduce((n, t) => n + t.correct, 0)} из ${r.total}, тренировок ${r.attempts}).`,
  );
  if (r.weak.length)
    out.push(
      `  Слабые темы: ${r.weak.map((t) => `«${oneLine(t.title || "Общие вопросы")}» — ${t.accuracy}% верных`).join("; ")}.`,
    );
  out.push(
    "  Ключ банка — ответ преподавателя: не спорь с ним и не придумывай другой правильный ответ. Если пояснения нет — объясни сам, не противореча ключу.",
  );
  const questions = new Map(pool.topics.flatMap((t) => t.questions).map((q) => [q.id, q]));
  const keyText = (id: string) => {
    const q = questions.get(id);
    const k = keys[id];
    if (!q || !k) return "";
    return `правильно: ${LETTERS[k.correct] ?? k.correct + 1}) ${oneLine(q.options[k.correct] ?? "")}${k.explanation ? `; пояснение преподавателя: ${oneLine(k.explanation)}` : ""}`;
  };
  const selection = blinkBankSelection({ exams, pools, attempts, question, now });
  if (r.mistakes.length) {
    const given = new Map<string, number[]>();
    for (const a of [...mine].sort((x, y) => x.finishedAt.localeCompare(y.finishedAt)))
      for (const ans of a.answers) given.set(ans.q, ans.a);
    out.push("  Ошибки (последний ответ неверный):");
    for (const id of selection?.mistakes ?? []) {
      const q = questions.get(id);
      if (!q) continue;
      const mineText = (given.get(id) ?? []).map((i) => q.options[i]).filter(Boolean).join(", ") || "—";
      const key = keyText(id);
      out.push(`    — ${oneLine(q.text)} — ответ студента: ${oneLine(mineText)}${key ? `; ${key}` : ""}`);
    }
  } else if (r.percent !== null) out.push("  Ошибок в последних ответах нет.");
  const quiz = (selection?.quiz ?? []).flatMap((id) => {
    const q = questions.get(id);
    return q ? [q] : [];
  });
  if (quiz.length) {
    out.push(
      "  Вопросы для «спроси меня» (из материалов преподавателя; задавай по одному, ключ не показывай до ответа студента, других вопросов по программе не выдумывай):",
    );
    quiz.forEach((q, i) => {
      const k = keys[q.id];
      out.push(
        `    ${i + 1}. [${oneLine(q.topic || "Общие вопросы")}] ${oneLine(q.text)} | ${q.options.map((o, n) => `${LETTERS[n] ?? n + 1}) ${oneLine(o)}`).join(" ")}${k ? ` | ключ: ${LETTERS[k.correct] ?? k.correct + 1}${k.explanation ? `; пояснение: ${oneLine(k.explanation)}` : ""}` : ""}`,
      );
    });
  }
  return cap(out);
}

/** Не длиннее EXAMS_CONTEXT_MAX: обрезаем по строкам с конца. */
function cap(lines: string[]): string {
  const out = [...lines];
  while (out.join("\n").length > EXAMS_CONTEXT_MAX && out.length > 2) out.pop();
  return out.join("\n");
}
