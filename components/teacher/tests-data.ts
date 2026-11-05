import {
  daysAgo,
  formatClock,
  formatShortDate,
  groupRoster,
  subjectName,
  type Database,
  byNewest,
  DataError,
  type TestInput,
  type TestKind,
  type TestStatus,
} from "@/lib/data";
import { tr } from "@/lib/i18n";

export type { TestStatus } from "@/lib/data";

/** Карточка теста у преподавателя — считается по тесту, вопросам и результатам. */
export type TestSummary = {
  id: string;
  title: string;
  subject: string;
  group: string;
  questions: number;
  timeLimit: number;
  /** Средний балл 0–100; null, пока никто не сдал. */
  avgScore: number | null;
  submitted: number;
  total: number;
  status: TestStatus;
  kind: TestKind;
  date: string;
};

export type OptionDraft = { id: string; text: string; correct: boolean };
export type QuestionDraft = {
  id: string;
  text: string;
  options: OptionDraft[];
};

/** Тест в конструкторе (дисциплина — по названию, лимит — строкой поля). */
export type TestDraft = {
  title: string;
  subject: string;
  group: string;
  timeLimit: string;
  kind: TestKind;
  questions: QuestionDraft[];
};

export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 6;
export const MAX_TIME = 180;

export type QuestionErrors = Partial<
  Record<"text" | "options" | "correct", string>
>;
export type DraftErrors = {
  title?: string;
  timeLimit?: string;
  questions: Record<string, QuestionErrors>;
};

export function newOption(): OptionDraft {
  return { id: crypto.randomUUID(), text: "", correct: false };
}

export function newQuestion(): QuestionDraft {
  return {
    id: crypto.randomUUID(),
    text: "",
    options: [newOption(), newOption()],
  };
}

export function validateDraft(draft: TestDraft): DraftErrors {
  const errors: DraftErrors = { questions: {} };
  if (!draft.title.trim()) errors.title = tr("teacher.tests_data.vvedite_nazvanie_testa");
  const time = Number(draft.timeLimit);
  if (!Number.isInteger(time) || time < 1 || time > MAX_TIME)
    errors.timeLimit = tr("teacher.tests_data.ot_1_do_minut", { MAX_TIME });

  for (const q of draft.questions) {
    const qe: QuestionErrors = {};
    if (!q.text.trim()) qe.text = tr("teacher.tests_data.vvedite_tekst_voprosa");
    if (q.options.some((o) => !o.text.trim()))
      qe.options = tr("teacher.tests_data.zapolnite_vse_varianty_otveta");
    if (!q.options.some((o) => o.correct))
      qe.correct = tr("teacher.tests_data.otmette_hotya_by_odin_pravilnyy");
    if (Object.keys(qe).length > 0) errors.questions[q.id] = qe;
  }
  return errors;
}

export function hasErrors(errors: DraftErrors) {
  return (
    Boolean(errors.title || errors.timeLimit) ||
    Object.keys(errors.questions).length > 0
  );
}

/** Черновик из базы — в конструктор (правильные варианты — из ключей). */
export function draftFromTest(db: Database, testId: string): TestDraft | null {
  const test = db.tests.find((t) => t.id === testId);
  if (!test) return null;
  return {
    title: test.title,
    subject: subjectName(db, test.subjectId),
    group: test.group,
    timeLimit: String(test.timeLimit),
    kind: test.kind,
    questions: db.testQuestions
      .filter((q) => q.testId === testId)
      .sort((a, b) => a.position - b.position)
      .map((q) => {
        const correct = new Set(
          db.testKeys.find((k) => k.questionId === q.id)?.correct ?? [],
        );
        return {
          id: q.id,
          text: q.text,
          options: q.options.map((text, i) => ({
            id: `${q.id}:${i}`,
            text,
            correct: correct.has(i),
          })),
        };
      }),
  };
}

/** Конструктор → запись в базу. */
export function testInputOf(db: Database, draft: TestDraft): TestInput {
  const subjectId = db.subjects.find((s) => s.name === draft.subject)?.id;
  if (!subjectId) throw new DataError(tr("teacher.tests_data.vyberite_disciplinu"));
  return {
    title: draft.title.trim(),
    subjectId,
    group: draft.group,
    timeLimit: Number(draft.timeLimit),
    kind: draft.kind,
    questions: draft.questions.map((q) => ({
      text: q.text.trim(),
      options: q.options.map((o) => o.text.trim()),
      correct: q.options.flatMap((o, i) => (o.correct ? [i] : [])),
    })),
  };
}

/** «Сегодня, 09:10» или «26 сент.». now = null на сервере. */
function testDate(iso: string, now: Date | null) {
  return now && daysAgo(iso, now) === 0
    ? tr("teacher.tests_data.segodnya", { formatClock: formatClock(iso) })
    : formatShortDate(iso);
}

export function testSummaries(
  db: Database,
  teacherId: string,
  now: Date | null,
): TestSummary[] {
  return db.tests
    .filter((t) => t.teacherId === teacherId)
    .sort(byNewest((t) => t.startedAt))
    .map((t) => {
      const results = db.testResults.filter((r) => r.testId === t.id);
      return {
        id: t.id,
        title: t.title,
        subject: subjectName(db, t.subjectId),
        group: t.group,
        questions: db.testQuestions.filter((q) => q.testId === t.id).length,
        timeLimit: t.timeLimit,
        avgScore: results.length
          ? Math.round(
              results.reduce((a, r) => a + r.score, 0) / results.length,
            )
          : null,
        submitted: results.length,
        total: groupRoster(db, t.group).length,
        kind: t.kind,
        status: t.status,
        date: testDate(t.startedAt, now),
      };
    });
}
