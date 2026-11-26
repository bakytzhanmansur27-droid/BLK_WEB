/**
 * Демо-база (lib/data/seed.ts) → строки снимка кабинета, как их отдаёт RPC
 * cabinet_snapshot (обратное к mapDatabase). Только таблицы, которые читает
 * контекст Blink (lib/blink/platform-context.ts). Для стенда маршрута
 * (route-harness: rpc("cabinet_snapshot")) — проверки и живые сценарии.
 */
import type { Database } from "../../lib/data/types";
import {
  LESSON_TYPE_TO_DB,
  MODULE_CHECKPOINT_TO_DB,
  ROOM_TYPE_TO_DB,
  STUDENT_STATUS_TO_DB,
  SUBMISSION_STATUS_TO_DB,
  TEACHER_STATUS_TO_DB,
} from "../../lib/data/supabase-map";

const TEST_STATUS_TO_DB = { Черновик: "draft", Активен: "active", Завершен: "finished" } as const;

/** Снимок студента studentId: только своё (как RLS). */
export function seedSnapshot(db: Database, studentId?: string) {
  const own = <T extends { studentId: string }>(rows: T[]) =>
    studentId ? rows.filter((r) => r.studentId === studentId) : rows;
  const students = studentId ? db.students.filter((s) => s.id === studentId) : db.students;
  return {
    institution: [],
    groups: db.groups.map((g) => ({
      id: g.id,
      course: g.course,
      specialty_id: g.specialtyId,
      study_form: null,
      curator_id: g.curatorId,
      headman_id: g.headmanId,
    })),
    rooms: db.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      capacity: r.capacity,
      building: r.building,
      type: ROOM_TYPE_TO_DB[r.type],
    })),
    subjects: db.subjects.map((s) => ({ ...s })),
    students: students.map((s) => ({
      id: s.id,
      full_name: s.name,
      email: s.email,
      group_id: s.group,
      status: STUDENT_STATUS_TO_DB[s.status],
      archived_at: s.archivedAt ?? null,
      avatar_path: null,
    })),
    teachers: db.teachers.map((t) => ({
      id: t.id,
      full_name: t.name,
      email: t.email,
      department: t.department || null,
      position: t.position,
      status: TEACHER_STATUS_TO_DB[t.status],
      archived_at: t.archivedAt ?? null,
    })),
    lessons: db.lessons.map((l) => ({
      id: l.id,
      day: l.day,
      slot: l.slot,
      group_id: l.group,
      subject_id: l.subjectId,
      type: LESSON_TYPE_TO_DB[l.type],
      teacher_id: l.teacherId,
      room_id: l.roomId,
    })),
    grades: own(db.grades).map((g) => ({
      student_id: g.studentId,
      subject_id: g.subjectId,
      academic_year: g.year,
      semester: g.semester,
      rk1: g.rk1,
      rk2: g.rk2,
      exam: g.exam,
      updated_at: g.updatedAt ?? null,
    })),
    attendance: own(db.attendance).map((a) => ({
      lesson_id: a.lessonId,
      date: a.date,
      student_id: a.studentId,
      present: a.present,
      status: a.status ?? (a.present ? "present" : "absent"),
      method: a.method ?? "manual",
      marked_at: a.markedAt ?? null,
      score: a.score ?? null,
    })),
    modules: db.modules.map((m) => ({
      id: m.id,
      teacher_id: m.teacherId,
      group_id: m.group,
      subject_id: m.subjectId,
      title: m.title,
      description: m.description,
      checkpoint: m.checkpoint ? MODULE_CHECKPOINT_TO_DB[m.checkpoint] : null,
      position: m.position,
      hidden: m.hidden,
      created_at: m.createdAt,
    })),
    assignments: db.assignments.map((a) => ({
      id: a.id,
      module_id: a.moduleId,
      subject_id: a.subjectId,
      group_id: a.group,
      teacher_id: a.teacherId,
      title: a.title,
      description: a.description,
      deadline: a.deadline,
      max_score: a.maxScore,
    })),
    submissions: own(db.submissions).map((s) => ({
      id: s.id,
      assignment_id: s.assignmentId,
      student_id: s.studentId,
      file_name: s.fileName,
      storage_path: s.storagePath,
      size_bytes: s.size,
      answer: s.answer,
      status: SUBMISSION_STATUS_TO_DB[s.status],
      grade: s.grade,
      feedback: s.feedback,
      submitted_at: s.submittedAt,
      reviewed_at: s.reviewedAt ?? null,
    })),
    tests: db.tests.map((t) => ({
      id: t.id,
      title: t.title,
      subject_id: t.subjectId,
      group_id: t.group,
      teacher_id: t.teacherId,
      time_limit_min: t.timeLimit,
      status: TEST_STATUS_TO_DB[t.status],
      kind: null,
      started_at: t.startedAt,
      created_at: t.startedAt,
    })),
    testResults: own(db.testResults).map((r) => ({
      id: r.id,
      test_id: r.testId,
      student_id: r.studentId,
      answers: {},
      correct_count: r.correct,
      total: r.total,
      score: r.score,
      timed_out: r.timedOut,
      submitted_at: r.submittedAt,
    })),
  };
}
