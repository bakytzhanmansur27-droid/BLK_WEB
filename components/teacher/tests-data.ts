import {
  daysAgo,
  formatClock,
  formatShortDate,
  groupRoster,
  subjectName,
  type Database,
  byNewest,
  type TestStatus,
} from "@/lib/data";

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
  date: string;
};

export type OptionDraft = { id: string; text: string; correct: boolean };
export type QuestionDraft = {
  id: string;
  text: string;
  options: OptionDraft[];
};

/** «Сегодня, 09:10» или «26 сент.». now = null на сервере. */
function testDate(iso: string, now: Date | null) {
  return now && daysAgo(iso, now) === 0
    ? `Сегодня, ${formatClock(iso)}`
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
        status: t.status,
        date: testDate(t.startedAt, now),
      };
    });
}
