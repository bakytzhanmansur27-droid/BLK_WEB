import { compareTerms, semesterLabel, type Term } from "./calendar";
import { computeGpa, gradeFinal, letter } from "./grading";
import { academicYearLabel } from "./study-plan";
import type { Database } from "./types";

/**
 * Транскрипт студента: все строки ведомости за все семестры — дисциплина,
 * кредиты, итог, буква и баллы GPA; GPA за каждый семестр и общий, кредиты.
 * Кредиты — из справочника дисциплин, как в GPA кабинета (studentGpa), чтобы
 * цифры транскрипта и «Оценок» совпадали. Дисциплина без итога (нет всех
 * трёх оценок) показывается, но в GPA и кредиты не входит.
 */

export type TranscriptRow = {
  subjectId: string;
  subject: string;
  credits: number;
  /** null — итога ещё нет */
  final: number | null;
  letter: string | null;
  points: number | null;
};

export type TranscriptTerm = {
  term: Term;
  /** «1 семестр 2026» */
  label: string;
  /** «2026–2027» */
  yearLabel: string;
  rows: TranscriptRow[];
  /** Кредиты дисциплин с итогом */
  credits: number;
  /** null — итогов в семестре нет */
  gpa: number | null;
};

export type Transcript = {
  /** От раннего семестра к позднему */
  terms: TranscriptTerm[];
  /** Общий GPA по всем итогам (взвешенный по кредитам); null — итогов нет */
  gpa: number | null;
  /** Кредиты всех дисциплин с итогом */
  credits: number;
  /** Дисциплин с итогом */
  completed: number;
};

export function studentTranscript(
  db: Pick<Database, "grades" | "subjects">,
  studentId: string,
): Transcript {
  const terms: TranscriptTerm[] = [];
  for (const g of db.grades) {
    if (g.studentId !== studentId) continue;
    let t = terms.find(
      (x) => x.term.year === g.year && x.term.semester === g.semester,
    );
    if (!t) {
      const term = { year: g.year, semester: g.semester };
      t = {
        term,
        label: semesterLabel(term),
        yearLabel: academicYearLabel(g.year),
        rows: [],
        credits: 0,
        gpa: null,
      };
      terms.push(t);
    }
    const subject = db.subjects.find((s) => s.id === g.subjectId);
    const final = gradeFinal(g);
    const l = final === null ? null : letter(final);
    t.rows.push({
      subjectId: g.subjectId,
      subject: subject?.name ?? g.subjectId,
      credits: subject?.credits ?? 0,
      final,
      letter: l?.letter ?? null,
      points: l?.points ?? null,
    });
  }
  const finals = (rows: TranscriptRow[]) =>
    rows.flatMap((r) =>
      r.final === null ? [] : [{ credits: r.credits, final: r.final }],
    );
  for (const t of terms) {
    t.rows.sort((a, b) => a.subject.localeCompare(b.subject, "ru"));
    const done = finals(t.rows);
    t.credits = done.reduce((n, r) => n + r.credits, 0);
    t.gpa = done.length ? computeGpa(done) : null;
  }
  terms.sort((a, b) => compareTerms(b.term, a.term));
  const all = finals(terms.flatMap((t) => t.rows));
  return {
    terms,
    gpa: all.length ? computeGpa(all) : null,
    credits: all.reduce((n, r) => n + r.credits, 0),
    completed: all.length,
  };
}
