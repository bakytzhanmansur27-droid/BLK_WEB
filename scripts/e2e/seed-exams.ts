/**
 * E2E-сид экзаменов (миграция 20261128120000_exams): группа E2E-1 — 9
 * экзаменов 14–23 декабря 2026 (дисциплины как в референсе, преподаватели
 * вымышленные), «Алгоритмы» — с модулем и завершённым тестом (пул
 * тренировки); группа E2E-2 — свой экзамен (студент E2E-1 его не видит).
 * Таблиц ещё нет (миграция на TEST не применена) — false, сценарии
 * экзаменов пропускаются.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const E2E_EXAMS = {
  otherGroup: "E2E-2",
  otherSubject: "Чужая дисциплина E2E",
  module: "e2e0e0a0-0000-4000-8000-000000000001",
  practiceTest: "e2e0e0a0-0000-4000-8000-000000000002",
  practiceTitle: "Тест E2E: структуры данных (завершён)",
  algoSubject: "Алгоритмы и структуры данных",
  longSubject: "Компьютерная графика и анимация",
  longRoom: "2.4-310 (Лаборатория мультимедиа и дизайна интерфейсов)",
} as const;

type Ids = {
  inst: string;
  group: string;
  teacher: string;
  algo: string;
};

const ROWS = [
  ["Численные методы", "exam", "computer_test", "2026-12-14", "09:00", "10:30", "Корпус 2", "2.4-305", "Компьютерный класс", "Жаксыбеков Е. Н."],
  ["**Философия**", "exam", "other", "2026-12-15", "14:15", "15:45", "Корпус 1", "1.3-214", "Лекционная аудитория", "Мукашева Г. Р."],
  ["Цифровые технологии", "exam", "computer_test", "2026-12-16", "09:00", "10:30", "Корпус 2", "2.2-205", "Компьютерный класс", "Нурланова Д. А."],
  [E2E_EXAMS.algoSubject, "exam", "computer_test", "2026-12-17", "11:00", "12:30", "Корпус 2", "2.4-301", "Компьютерный класс", ""],
  [E2E_EXAMS.longSubject, "exam", "computer_test", "2026-12-18", "12:50", "14:20", "Корпус 2", "2.4-310", "Лаборатория мультимедиа и дизайна интерфейсов", "Сагындыкова-Абдрахманова М. К."],
  ["Физическая культура", "credit", "practice", "2026-12-19", "08:00", "09:30", "Спорткомплекс", "СК-1", "Спорт зал", "Ермеков Б. С."],
  ["Социология/Психология", "exam", "other", "2026-12-22", "10:40", "12:10", "Корпус 1", "1.1-102", "Лекционная аудитория", "Касымова Л. Б."],
  ["Визуальное программирование", "exam", "computer_test", "2026-12-23", "09:00", "10:30", "Корпус 2", "2.4-305", "Компьютерный класс", "Тлеубаев А. М."],
  ["Английский язык", "credit", "oral", "2026-12-21", "10:00", "11:30", "Корпус 1", "1.2-108", "Лингафонный кабинет", "Омарова А. Т."],
] as const;

const QUESTIONS = [
  ["Какая структура работает по принципу FIFO?", ["Стек", "Очередь", "Дерево", "Куча"], 1],
  ["Сложность бинарного поиска:", ["O(n)", "O(log n)", "O(1)", "O(n²)"], 1],
  ["Двусторонняя очередь называется:", ["heap", "deque", "trie", "set"], 1],
  ["Доступ к элементу массива по индексу:", ["O(1)", "O(n)", "O(log n)", "O(n²)"], 0],
] as const;

const missingTable = (e: unknown) => {
  const code = (e as { code?: string } | null)?.code ?? "";
  return code === "PGRST205" || code === "42P01";
};

async function ok(label: string, q: PromiseLike<{ error: unknown }>) {
  const { error } = await q;
  if (error)
    throw new Error(`${label}: ${(error as { message?: string }).message ?? error}`);
}

/** true — экзамены засеяны; false — таблиц нет (миграция не применена). */
export async function seedExams(db: SupabaseClient, ids: Ids): Promise<boolean> {
  const probe = await db.from("exams").select("id").limit(1);
  if (probe.error) {
    if (missingTable(probe.error)) return false;
    throw new Error(`exams: ${(probe.error as { message?: string }).message}`);
  }
  await ok("очистка exams", db.from("exams").delete().eq("institution_id", ids.inst));

  await ok(
    "группа E2E-2",
    db.from("groups").upsert(
      [{ institution_id: ids.inst, id: E2E_EXAMS.otherGroup, course: 2 }],
      { onConflict: "institution_id,id" },
    ),
  );
  // Модуль и завершённый тест «Алгоритмов» — пул тренировки
  await ok(
    "модуль экзамена",
    db.from("modules").insert({
      institution_id: ids.inst,
      id: E2E_EXAMS.module,
      teacher_id: ids.teacher,
      group_id: ids.group,
      subject_id: ids.algo,
      title: "Подготовка к экзамену: структуры данных",
    }),
  );
  await ok(
    "тест подготовки",
    db.from("tests").insert({
      institution_id: ids.inst,
      id: E2E_EXAMS.practiceTest,
      title: E2E_EXAMS.practiceTitle,
      subject_id: ids.algo,
      group_id: ids.group,
      teacher_id: ids.teacher,
      time_limit_min: 15,
      status: "finished",
      started_at: "2026-11-01T05:00:00Z",
      finished_at: "2026-11-01T06:00:00Z",
    }),
  );
  const qid = (i: number) => `e2e0e0a1-0000-4000-8000-00000000000${i + 1}`;
  await ok(
    "вопросы подготовки",
    db.from("test_questions").insert(
      QUESTIONS.map(([text, options], i) => ({
        institution_id: ids.inst,
        id: qid(i),
        test_id: E2E_EXAMS.practiceTest,
        position: i,
        text,
        options,
      })),
    ),
  );
  await ok(
    "ключи подготовки",
    db.from("test_question_keys").insert(
      QUESTIONS.map(([, , correct], i) => ({
        institution_id: ids.inst,
        question_id: qid(i),
        correct_options: [correct],
      })),
    ),
  );

  await ok(
    "экзамены",
    db.from("exams").insert([
      ...ROWS.map(([subject, kind, format, date, s, e, building, room, room_type, teacher_name]) => ({
        institution_id: ids.inst,
        group_id: ids.group,
        subject,
        kind,
        format,
        date,
        starts_at: s,
        ends_at: e,
        building,
        room,
        room_type,
        teacher_name,
        teacher_id: subject === E2E_EXAMS.algoSubject ? ids.teacher : null,
        module_id: subject === E2E_EXAMS.algoSubject ? E2E_EXAMS.module : null,
      })),
      {
        institution_id: ids.inst,
        group_id: E2E_EXAMS.otherGroup,
        subject: E2E_EXAMS.otherSubject,
        kind: "exam",
        format: "written",
        date: "2026-12-15",
        starts_at: "09:00",
        ends_at: "10:00",
      },
    ]),
  );
  return true;
}
