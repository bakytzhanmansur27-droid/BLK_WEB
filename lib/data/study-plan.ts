import { academicYear } from "./calendar";
import type { ControlForm, Database } from "./types";

/**
 * Индивидуальный учебный план (ИУП, каз. ЖОЖ) студента на текущий учебный
 * год: дисциплины учебного плана его группы за 1-й и 2-й семестр года.
 * Курс c — семестры обучения 2c − 1 (осенний) и 2c (весенний). Только
 * просмотр: план ведёт админ (/curriculum).
 */

export type StudyPlanRow = {
  id: string;
  subjectId: string;
  subject: string;
  credits: number;
  hours: number;
  control: ControlForm | null;
};

export type StudyPlanSemester = {
  /** Семестр учебного года: 1 или 2 */
  semester: 1 | 2;
  /** Семестр обучения по плану (1–12) */
  studySemester: number;
  rows: StudyPlanRow[];
  credits: number;
};

export type StudyPlan = {
  /** Учебный год — год начала 1-го семестра */
  year: number;
  group: string;
  course: number;
  semesters: StudyPlanSemester[];
  /** Кредитов за год */
  credits: number;
  /** Хоть у одной дисциплины указана форма контроля — показывать колонку */
  hasControl: boolean;
};

/** Семестры обучения курса: [осенний, весенний]. */
export const courseSemesters = (course: number): [number, number] => [
  2 * course - 1,
  2 * course,
];

/** «2026–2027». */
export const academicYearLabel = (year: number) => `${year}–${year + 1}`;

export function studentStudyPlan(
  db: Pick<Database, "students" | "groups" | "curriculum" | "subjects">,
  studentId: string,
  year = academicYear(),
): StudyPlan | null {
  const student = db.students.find((s) => s.id === studentId);
  if (!student) return null;
  const course =
    db.groups.find((g) => g.id === student.group)?.course ?? student.course;
  const semesters = courseSemesters(course).map(
    (studySemester, i): StudyPlanSemester => {
      const rows = db.curriculum
        .filter(
          (c) => c.group === student.group && c.semester === studySemester,
        )
        .map((c) => ({
          id: c.id,
          subjectId: c.subjectId,
          subject:
            db.subjects.find((s) => s.id === c.subjectId)?.name ?? c.subjectId,
          credits: c.credits,
          hours: c.hours,
          control: c.control,
        }))
        .sort((a, b) => a.subject.localeCompare(b.subject, "ru"));
      return {
        semester: (i + 1) as 1 | 2,
        studySemester,
        rows,
        credits: rows.reduce((n, r) => n + r.credits, 0),
      };
    },
  );
  return {
    year,
    group: student.group,
    course,
    semesters,
    credits: semesters.reduce((n, s) => n + s.credits, 0),
    hasControl: semesters.some((s) => s.rows.some((r) => r.control)),
  };
}
