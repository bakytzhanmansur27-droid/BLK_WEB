/**
 * Строки таблицы exams и ответ exam_practice_pool → типы приложения. Общие
 * для браузера (client.ts) и сервера (Blink, platform-server.ts).
 */
import type { Exam, ExamFormat, ExamInput, ExamKind } from "./exams";
import type { ExamPool } from "./readiness";

export type ExamRow = {
  id: string;
  group_id: string;
  subject: string;
  module_id: string | null;
  kind: ExamKind;
  format: ExamFormat;
  date: string;
  starts_at: string;
  ends_at: string;
  building: string;
  room: string;
  room_type: string;
  teacher_id: string | null;
  teacher_name: string;
  note: string;
};

export const EXAM_COLUMNS =
  "id, group_id, subject, module_id, kind, format, date, starts_at, ends_at, building, room, room_type, teacher_id, teacher_name, note";

export const mapExam = (r: ExamRow): Exam => ({
  id: r.id,
  group: r.group_id,
  subject: r.subject,
  moduleId: r.module_id,
  kind: r.kind,
  format: r.format,
  date: r.date,
  startsAt: r.starts_at.slice(0, 5),
  endsAt: r.ends_at.slice(0, 5),
  building: r.building ?? "",
  room: r.room ?? "",
  roomType: r.room_type ?? "",
  teacherId: r.teacher_id,
  teacherName: r.teacher_name ?? "",
  note: r.note ?? "",
});

export const examRow = (e: ExamInput) => ({
  group_id: e.group,
  subject: e.subject,
  module_id: e.moduleId,
  kind: e.kind,
  format: e.format,
  date: e.date,
  starts_at: e.startsAt,
  ends_at: e.endsAt,
  building: e.building,
  room: e.room,
  room_type: e.roomType,
  teacher_id: e.teacherId,
  teacher_name: e.teacherId ? "" : e.teacherName,
  note: e.note,
});

export type PoolJson = {
  tests: {
    id: string;
    title: string;
    questions: {
      id: string;
      position: number;
      text: string;
      options: string[];
      correct: number[];
    }[];
  }[];
  modules: { id: string; title: string; description: string; materials: string[] }[];
};

export const mapPool = (p: PoolJson | null): ExamPool => ({
  topics: (p?.tests ?? []).map((t) => ({
    testId: t.id,
    title: t.title,
    questions: t.questions.map((q) => ({
      id: q.id,
      testId: t.id,
      position: q.position,
      text: q.text,
      options: Array.isArray(q.options) ? q.options.map(String) : [],
      correct: (q.correct ?? []).map(Number),
    })),
  })),
  modules: (p?.modules ?? []).map((m) => ({
    id: m.id,
    title: m.title,
    description: m.description ?? "",
    materials: m.materials ?? [],
  })),
});

