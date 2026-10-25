import {
  compareGroupCodes,
  groupRoster,
  studentName,
  subjectName,
  teacherModules,
  teacherSubjectsByGroup,
  type Assignment,
  type Database,
  type Material,
  type Module,
  type ModuleVideo,
  type Submission,
} from "@/lib/data";
import { formatDateTime } from "./assignments-data";

/** Группа × дисциплина преподавателя — где можно вести модули. */
export type ModuleScope = {
  key: string;
  group: string;
  subjectId: string;
  /** «CS-2401 · Алгоритмы и структуры данных» */
  label: string;
};

/** Значение option: код группы — свободный текст, поэтому JSON, а не разделитель. */
export const scopeKey = (group: string, subjectId: string) =>
  JSON.stringify([group, subjectId]);

/** Свои группы × дисциплины (как teaches_subject в базе), по группам. */
export function moduleScopes(db: Database, teacherId: string): ModuleScope[] {
  return teacherSubjectsByGroup(db, teacherId)
    .sort((a, b) => compareGroupCodes(a.group, b.group))
    .flatMap(({ group, subjectIds }) =>
      subjectIds
        .map((subjectId) => ({
          key: scopeKey(group, subjectId),
          group,
          subjectId,
          label: `${group} · ${subjectName(db, subjectId)}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "ru")),
    );
}

/** Задание модуля со сводкой «сдали N из M». */
export type ModuleAssignmentView = {
  assignment: Assignment;
  deadline: string;
  /** Активных студентов в группе */
  students: number;
  /** Сдали (без возвращённых на доработку) */
  submitted: number;
  toReview: number;
  /** Все сдачи (удалятся с заданием) */
  all: number;
  /** Файлы ТЗ */
  files: Material[];
};

export type ModuleView = {
  module: Module;
  files: Material[];
  videos: ModuleVideo[];
  assignments: ModuleAssignmentView[];
};

/** Модули группы × дисциплины преподавателя с содержимым, по порядку. */
export function moduleViews(
  db: Database,
  teacherId: string,
  group: string,
  subjectId: string,
): ModuleView[] {
  const students = groupRoster(db, group).length;
  return teacherModules(db, teacherId, group, subjectId).map((module) => ({
    module,
    files: db.materials
      .filter((m) => m.moduleId === module.id && !m.assignmentId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    videos: db.moduleVideos
      .filter((v) => v.moduleId === module.id)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    assignments: db.assignments
      .filter((a) => a.moduleId === module.id)
      .sort((a, b) => Date.parse(a.deadline) - Date.parse(b.deadline))
      .map((assignment) => {
        const subs = db.submissions.filter(
          (s) => s.assignmentId === assignment.id,
        );
        return {
          assignment,
          deadline: formatDateTime(assignment.deadline),
          students,
          submitted: subs.filter((s) => s.status !== "На доработке").length,
          toReview: subs.filter((s) => s.status === "На проверке").length,
          all: subs.length,
          files: db.materials.filter((m) => m.assignmentId === assignment.id),
        };
      }),
  }));
}

/**
 * «Общее» дисциплины: материалы преподавателя для всех групп (без группы и
 * модуля) — студенты всех его групп по этой дисциплине.
 */
export function commonMaterials(
  db: Database,
  teacherId: string,
  subjectId: string,
): Material[] {
  return db.materials
    .filter(
      (m) =>
        m.teacherId === teacherId &&
        !m.group &&
        !m.moduleId &&
        !m.assignmentId &&
        (m.subjectId === subjectId || m.subjectId === null),
    )
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Состояние студента по заданию. */
export type RosterState = "graded" | "submitted" | "returned" | "missing";

export type RosterRow = {
  studentId: string;
  name: string;
  state: RosterState;
  submission: Submission | null;
  /** «28 сент., 21:14» */
  submittedAt: string | null;
  late: boolean;
};

const STATE_ORDER: Record<RosterState, number> = {
  submitted: 0,
  returned: 1,
  missing: 2,
  graded: 3,
};

/**
 * Группа по заданию: сдал (дата) / на доработке / не сдал / оценено. Сначала
 * ждущие проверки. Сдавшие, кого уже нет в группе, — тоже в списке.
 */
export function assignmentRoster(
  db: Database,
  assignment: Assignment,
): { rows: RosterRow[]; submitted: number; total: number } {
  const subs = db.submissions.filter((s) => s.assignmentId === assignment.id);
  const roster = groupRoster(db, assignment.group);
  const ids = new Set(roster.map((s) => s.id));
  const people = [
    ...roster.map((s) => ({ id: s.id, name: s.name })),
    ...subs
      .filter((s) => !ids.has(s.studentId))
      .map((s) => ({ id: s.studentId, name: studentName(db, s.studentId) })),
  ];
  const rows = people
    .map(({ id, name }): RosterRow => {
      const submission = subs.find((s) => s.studentId === id) ?? null;
      const state: RosterState = !submission
        ? "missing"
        : submission.status === "Проверено"
          ? "graded"
          : submission.status === "На доработке"
            ? "returned"
            : "submitted";
      return {
        studentId: id,
        name,
        state,
        submission,
        submittedAt: submission ? formatDateTime(submission.submittedAt) : null,
        late:
          !!submission &&
          Date.parse(submission.submittedAt) > Date.parse(assignment.deadline),
      };
    })
    .sort(
      (a, b) =>
        STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
        a.name.localeCompare(b.name, "ru"),
    );
  return {
    rows,
    submitted: subs.filter((s) => s.status !== "На доработке").length,
    total: roster.length,
  };
}
