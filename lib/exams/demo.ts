/**
 * Демо-экзамены (без Supabase): сессия группы демо-студента 14–23 декабря
 * 2026 и один прошедший зачёт. Преподаватели — вымышленные; у «Алгоритмов»
 * преподаватель из демо-данных и опубликованный банк (demoBankSeed).
 */
import { CURRENT_STUDENT_ID } from "@/lib/data/session";
import type { Database } from "@/lib/data/types";
import type { Bank, BankQuestion } from "./bank";
import type { Exam } from "./exams";

export type DemoBank = Bank & { questions: BankQuestion[] };

type Row = Omit<Exam, "id" | "group" | "moduleId" | "teacherId" | "note"> & {
  linkSubject?: string;
};

const ROWS: Row[] = [
  {
    subject: "Английский язык",
    kind: "credit",
    format: "oral",
    date: "2026-11-20",
    startsAt: "10:00",
    endsAt: "11:30",
    building: "Корпус 1",
    room: "1.2-108",
    roomType: "Лингафонный кабинет",
    teacherName: "Омарова А. Т.",
  },
  {
    subject: "Численные методы",
    kind: "exam",
    format: "computer_test",
    date: "2026-12-14",
    startsAt: "09:00",
    endsAt: "10:30",
    building: "Корпус 2",
    room: "2.4-305",
    roomType: "Компьютерный класс",
    teacherName: "Жаксыбеков Е. Н.",
  },
  {
    subject: "Философия",
    kind: "exam",
    format: "other",
    date: "2026-12-15",
    startsAt: "14:15",
    endsAt: "15:45",
    building: "Корпус 1",
    room: "1.3-214",
    roomType: "Лекционная аудитория",
    teacherName: "Мукашева Г. Р.",
  },
  {
    subject: "Цифровые технологии",
    kind: "exam",
    format: "computer_test",
    date: "2026-12-16",
    startsAt: "09:00",
    endsAt: "10:30",
    building: "Корпус 2",
    room: "2.2-205",
    roomType: "Компьютерный класс",
    teacherName: "Нурланова Д. А.",
  },
  {
    subject: "Алгоритмы и структуры данных",
    kind: "exam",
    format: "computer_test",
    date: "2026-12-17",
    startsAt: "11:00",
    endsAt: "12:30",
    building: "Корпус 2",
    room: "2.4-301",
    roomType: "Компьютерный класс",
    teacherName: "",
    linkSubject: "algo",
  },
  {
    subject: "Компьютерная графика и анимация",
    kind: "exam",
    format: "computer_test",
    date: "2026-12-18",
    startsAt: "12:50",
    endsAt: "14:20",
    building: "Корпус 2",
    room: "2.4-310 (Лаборатория мультимедиа и дизайна интерфейсов)",
    roomType: "Компьютерный класс",
    teacherName: "Сагындыкова-Абдрахманова М. К.",
  },
  {
    subject: "Физическая культура",
    kind: "credit",
    format: "practice",
    date: "2026-12-19",
    startsAt: "08:00",
    endsAt: "09:30",
    building: "Спорткомплекс",
    room: "СК-1",
    roomType: "Спорт зал",
    teacherName: "Ермеков Б. С.",
  },
  {
    subject: "Социология/Психология",
    kind: "exam",
    format: "other",
    date: "2026-12-22",
    startsAt: "10:40",
    endsAt: "12:10",
    building: "Корпус 1",
    room: "1.1-102",
    roomType: "Лекционная аудитория",
    teacherName: "Касымова Л. Б.",
  },
  {
    subject: "Визуальное программирование",
    kind: "exam",
    format: "computer_test",
    date: "2026-12-23",
    startsAt: "09:00",
    endsAt: "10:30",
    building: "Корпус 2",
    room: "2.4-305",
    roomType: "Компьютерный класс",
    teacherName: "Тлеубаев А. М.",
  },
];

export function demoExams(db: Database): Exam[] {
  const group =
    db.students.find((s) => s.id === CURRENT_STUDENT_ID)?.group ??
    db.groups[0]?.id ??
    "";
  return ROWS.map(({ linkSubject, ...row }, i) => {
    const mod = linkSubject
      ? db.modules
          .filter((m) => m.group === group && m.subjectId === linkSubject)
          .sort((a, b) => a.position - b.position)[0]
      : undefined;
    const teacher = mod
      ? db.teachers.find((t) => t.id === mod.teacherId)
      : undefined;
    return {
      ...row,
      id: `00000000-0000-4000-8000-0000000e${String(i + 1).padStart(4, "0")}`,
      group,
      moduleId: mod?.id ?? null,
      teacherId: teacher?.id ?? null,
      teacherName: teacher?.name ?? row.teacherName,
      note: "",
    };
  });
}

/**
 * Демо-банки (без Supabase): у экзамена с преподавателем из демо-данных —
 * опубликованный банк из вопросов завершённых демо-тестов группы по этой
 * дисциплине (тема — название теста). Остальные — без материалов.
 */
export function demoBankSeed(db: Database, exams: Exam[]): Record<string, DemoBank> {
  const keys = new Map(db.testKeys.map((k) => [k.questionId, k.correct]));
  const out: Record<string, DemoBank> = {};
  for (const exam of exams) {
    if (!exam.teacherId) continue;
    const subject = db.subjects.find((s) => s.name === exam.subject);
    if (!subject) continue;
    let position = 0;
    const questions: BankQuestion[] = db.tests
      .filter((t) => t.status === "Завершен" && t.group === exam.group && t.subjectId === subject.id)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      .flatMap((t) =>
        db.testQuestions
          .filter((q) => q.testId === t.id && keys.get(q.id)?.length === 1)
          .sort((a, b) => a.position - b.position)
          .map((q) => ({
            id: q.id,
            position: ++position,
            text: q.text,
            options: q.options,
            correct: keys.get(q.id)![0],
            topic: t.title,
            explanation: "",
            answerSource: "teacher" as const,
            aiConfidence: null,
            confirmed: true,
          })),
      );
    if (!questions.length) continue;
    out[exam.id] = {
      id: `demo-bank-${exam.id}`,
      examId: exam.id,
      status: "published",
      publishedAt: "2026-11-25T09:00:00+05:00",
      questions,
    };
  }
  return out;
}
