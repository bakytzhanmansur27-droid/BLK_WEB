/**
 * Блок «Экзамены» в данных студента для Blink: ближайшие экзамены группы
 * (дисциплина, дата, время, форма, место, сколько дней, готовность) и
 * подготовка к одному экзамену — названному в вопросе, иначе ближайшему:
 * модули и файлы, слабые темы, последние ошибки и вопросы для «спроси меня»
 * из завершённых тестов модуля. Чистые функции; сервер собирает данные под
 * сессией студента (platform-server.ts, RLS — только своя группа).
 *
 * Только когда вопрос про экзамены, сессию, подготовку или ошибки —
 * needsExamData(). Ничего выдуманного: нет экзаменов — так и пишем, нет
 * тестов модуля — пишем, что материалов нет.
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
  /** Пул подготовки по id экзамена (только экзамены с модулем) */
  pools: Record<string, ExamPool>;
  attempts: PracticeAttempt[];
  question: string;
  now: Date;
};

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
}: ExamsContextInput): string {
  const upcoming = sortExams(exams).filter((e) => daysUntil(e.date, now) >= 0);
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
    if (!pool) return "нет тестов модуля";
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
  if (!pool || (!pool.topics.length && !pool.modules.length)) {
    out.push(
      "  Тестов и материалов модуля к этому экзамену в платформе нет. Если просят «спроси меня» или разбор материала — прямо скажи, что материалов нет, и предложи общий разбор темы по названию дисциплины, не выдавая это за программу курса.",
    );
    return cap(out);
  }
  if (pool.modules.length)
    out.push(
      `  Модули: ${pool.modules
        .map((m) => `«${oneLine(m.title)}»${m.materials.length ? ` (файлы: ${m.materials.slice(0, 5).map(oneLine).join(", ")})` : ""}`)
        .join("; ")}`,
    );
  const mine = attempts.filter((a) => a.examId === focus.id);
  const r = examReadiness(pool, mine);
  out.push(
    r.percent === null
      ? "  Готовность: нет данных — студент ещё не тренировался."
      : `  Готовность: ${r.percent}% (верных последних ответов ${r.topics.reduce((n, t) => n + t.correct, 0)} из ${r.total}, тренировок ${r.attempts}).`,
  );
  if (r.weak.length)
    out.push(
      `  Слабые темы: ${r.weak.map((t) => `«${oneLine(t.title)}» — ${t.accuracy}% верных`).join("; ")}.`,
    );
  const questions = new Map(pool.topics.flatMap((t) => t.questions).map((q) => [q.id, q]));
  if (r.mistakes.length) {
    const given = new Map<string, number[]>();
    for (const a of [...mine].sort((x, y) => x.finishedAt.localeCompare(y.finishedAt)))
      for (const ans of a.answers) given.set(ans.q, ans.a);
    out.push("  Ошибки (последний ответ неверный):");
    for (const id of r.mistakes.slice(0, MISTAKES_MAX)) {
      const q = questions.get(id);
      if (!q) continue;
      const mineText = (given.get(id) ?? []).map((i) => q.options[i]).filter(Boolean).join(", ") || "—";
      out.push(
        `    — ${oneLine(q.text)} — ответ студента: ${oneLine(mineText)}; правильно: ${q.correct.map((i) => oneLine(q.options[i] ?? "")).join(", ")}`,
      );
    }
  } else if (r.percent !== null) out.push("  Ошибок в последних ответах нет.");
  const quiz = [...questions.values()].slice(0, QUIZ_MAX);
  if (quiz.length) {
    out.push(
      "  Вопросы для «спроси меня» (из завершённых тестов модуля; задавай по одному, ключ не показывай до ответа студента, других вопросов по программе не выдумывай):",
    );
    quiz.forEach((q, i) =>
      out.push(
        `    ${i + 1}. ${oneLine(q.text)} | ${q.options.map((o, k) => `${LETTERS[k] ?? k + 1}) ${oneLine(o)}`).join(" ")} | ключ: ${q.correct.map((k) => LETTERS[k] ?? k + 1).join(", ")}`,
      ),
    );
  } else
    out.push(
      "  Завершённых тестов модуля нет — для «спроси меня» вопросов нет: скажи об этом и предложи общий разбор темы.",
    );
  return cap(out);
}

/** Не длиннее EXAMS_CONTEXT_MAX: обрезаем по строкам с конца. */
function cap(lines: string[]): string {
  const out = [...lines];
  while (out.join("\n").length > EXAMS_CONTEXT_MAX && out.length > 2) out.pop();
  return out.join("\n");
}
