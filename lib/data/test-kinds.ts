import { almatyDate, inTerm, termRange, type Term } from "./calendar";
import type { GradePart } from "./grading";
import type { Database, TestKind } from "./types";

/** Колонка ведомости для результата теста: сессия — как экзамен. */
export const TEST_KIND_PART: Record<TestKind, GradePart | null> = {
  Обычный: null,
  РК1: "rk1",
  РК2: "rk2",
  Экзамен: "exam",
  Сессия: "exam",
};

/** Пояснение к выбору типа в конструкторе и мастере ИИ. */
export const TEST_KIND_HINT =
  "РК1, РК2, экзамен и сессия — результат появится в ведомости подсказкой с «Подставить» (сессия — в колонке «Экзамен»). Оценку ставите вы.";

/**
 * Тест — в семестре ведомости: по дате начала (Алматы). Для семестра без
 * дат в настройках (другой учебный год) — 1-й: август…январь, 2-й:
 * февраль…июль года, следующего за годом начала.
 */
export function testInTerm(startedAt: string, term: Term) {
  const date = almatyDate(startedAt);
  if (termRange(term)) return inTerm(date, term);
  const [from, to] =
    term.semester === 1
      ? [`${term.year}-08-01`, `${term.year + 1}-01-31`]
      : [`${term.year + 1}-02-01`, `${term.year + 1}-07-31`];
  return date >= from && date <= to;
}

/**
 * Подсказка ведомости по тестам (вариант как у модулей — решает
 * преподаватель, «Подставить» только заполняет поле): результаты студента
 * по опубликованным тестам группы × дисциплины с типом этой колонки,
 * начатым в семестре ведомости. Несколько — среднее. Нет — null.
 */
export function testKindScore(
  db: Pick<Database, "tests" | "testResults">,
  studentId: string,
  group: string,
  subjectId: string,
  part: GradePart,
  term: Term,
): { score: number; tests: { title: string; score: number }[] } | null {
  const tests = db.tests.filter(
    (t) =>
      t.group === group &&
      t.subjectId === subjectId &&
      t.status !== "Черновик" &&
      TEST_KIND_PART[t.kind] === part &&
      testInTerm(t.startedAt, term),
  );
  const taken = tests.flatMap((t) => {
    const r = db.testResults.find(
      (x) => x.testId === t.id && x.studentId === studentId,
    );
    return r ? [{ title: t.title, score: r.score }] : [];
  });
  if (!taken.length) return null;
  return {
    score: Math.round(taken.reduce((n, t) => n + t.score, 0) / taken.length),
    tests: taken,
  };
}
