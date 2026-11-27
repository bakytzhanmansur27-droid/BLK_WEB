/**
 * E2E-сид экзаменов (миграции 20261128120000_exams, 20261130120000_exam_bank):
 * группа E2E-1 — 9 экзаменов 14–23 декабря 2026 (дисциплины как в
 * референсе, преподаватели вымышленные). Преподаватель E2E назначен на
 * «Алгоритмы» (опубликованный банк из 4 вопросов — тренировка), «Философию»
 * (опубликованный банк из 20 вопросов по темам, с пояснениями) и «Цифровые
 * технологии» (черновик: вопросы без ключа и ответы ИИ, ждущие
 * подтверждения). Группа E2E-2 — свой экзамен с опубликованным банком
 * (студент E2E-1 его не видит). Таблиц ещё нет (миграция на TEST не
 * применена) — false, сценарии пропускаются.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export const E2E_EXAMS = {
  otherGroup: "E2E-2",
  otherSubject: "Чужая дисциплина E2E",
  algoSubject: "Алгоритмы и структуры данных",
  philosophySubject: "Философия",
  /** Тема банка «Алгоритмов» */
  algoTopic: "Структуры данных",
  draftSubject: "Цифровые технологии",
  /** Вопросов в опубликованном банке «Философии» */
  philosophyCount: 20,
  longSubject: "Компьютерная графика и анимация",
  longRoom: "2.4-310 (Лаборатория мультимедиа и дизайна интерфейсов)",
  /** Студент группы E2E-2 — проверки RLS «чужая группа» с настоящей сессией */
  otherStudent: "E2E-S9",
  otherStudentName: "Другая Группа Тест",
  otherEmail: "e2e.other@example.com",
  /** Правильные ответы теста подготовки — по тексту вопроса */
  answers: {
    "Какая структура работает по принципу FIFO?": "Очередь",
    "Сложность бинарного поиска:": "O(log n)",
    "Двусторонняя очередь называется:": "deque",
    "Доступ к элементу массива по индексу:": "O(1)",
  } as Record<string, string>,
} as const;

type Ids = {
  inst: string;
  group: string;
  teacher: string;
  algo: string;
  /** Аккаунт с паролем прогона: создать или найти (ensureUser сида) */
  user: (email: string) => Promise<string>;
  termsVersion: string;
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

/** Экзамены, где назначен преподаватель E2E */
const ASSIGNED: string[] = ["Алгоритмы и структуры данных", "Философия", "Цифровые технологии"];

/** Философия: 20 вопросов по 4 темам, правильный — индекс, у части — пояснение */
export const PHILOSOPHY: [string, string, string[], number, string][] = [
  ["Онтология", "Что изучает онтология?", ["Познание", "Бытие", "Ценности", "Язык"], 1, "Онтология — учение о бытии и сущем."],
  ["Онтология", "Кто ввёл понятие «идея» как истинное бытие?", ["Платон", "Аристотель", "Демокрит", "Сократ"], 0, "У Платона идеи — подлинное бытие, вещи — их тени."],
  ["Онтология", "Монизм утверждает, что в основе мира:", ["Одно начало", "Два начала", "Много начал", "Нет начал"], 0, ""],
  ["Онтология", "Материализм считает первичным:", ["Сознание", "Материю", "Бога", "Язык"], 1, ""],
  ["Онтология", "Автор понятия «субстанция — причина самой себя»:", ["Спиноза", "Кант", "Юм", "Локк"], 0, ""],
  ["Гносеология", "Гносеология — это учение о:", ["Бытии", "Познании", "Морали", "Красоте"], 1, "Гносеология (теория познания) изучает природу и границы знания."],
  ["Гносеология", "Эмпиризм считает источником знания:", ["Разум", "Опыт", "Откровение", "Интуицию"], 1, ""],
  ["Гносеология", "Автор «Критики чистого разума»:", ["Гегель", "Кант", "Декарт", "Юм"], 1, ""],
  ["Гносеология", "«Мыслю, следовательно, существую» — слова:", ["Декарта", "Бэкона", "Локка", "Канта"], 0, "Cogito ergo sum — исходный пункт философии Декарта."],
  ["Гносеология", "Скептицизм сомневается в:", ["Существовании бога", "Возможности достоверного знания", "Ценности искусства", "Пользе науки"], 1, ""],
  ["Логика", "Вывод от общего к частному называется:", ["Индукция", "Дедукция", "Аналогия", "Абдукция"], 1, "Дедукция идёт от общих посылок к частному выводу."],
  ["Логика", "Вывод от частного к общему:", ["Дедукция", "Индукция", "Силлогизм", "Определение"], 1, ""],
  ["Логика", "Закон тождества: A есть…", ["не-A", "A", "B", "ничто"], 1, ""],
  ["Логика", "Основатель формальной логики:", ["Аристотель", "Платон", "Сократ", "Зенон"], 0, ""],
  ["Логика", "Силлогизм состоит из:", ["Одной посылки", "Двух посылок и вывода", "Трёх выводов", "Определения"], 1, ""],
  ["Этика", "Этика изучает:", ["Мораль", "Природу", "Число", "Язык"], 0, "Этика — философское учение о морали и нравственности."],
  ["Этика", "Категорический императив сформулировал:", ["Кант", "Милль", "Ницше", "Гоббс"], 0, ""],
  ["Этика", "Утилитаризм оценивает поступок по:", ["Намерению", "Последствиям для счастья", "Традиции", "Закону"], 1, ""],
  ["Этика", "Автор «Никомаховой этики»:", ["Аристотель", "Эпикур", "Сенека", "Платон"], 0, ""],
  ["Этика", "Гедонизм считает высшим благом:", ["Долг", "Удовольствие", "Знание", "Власть"], 1, ""],
];

/** Черновик «Цифровых технологий»: без ключа и ответы ИИ (high, medium) */
export const DRAFT: [string, string[], number | null, "high" | "medium" | null][] = [
  ["Что такое облачные вычисления?", ["Вычисления в сети по запросу", "Расчёт погоды", "Работа без интернета", "Сжатие файлов"], null, null],
  ["Единица измерения информации:", ["Бит", "Герц", "Ватт", "Ом"], null, null],
  ["Протокол защищённого веба:", ["HTTP", "HTTPS", "FTP", "SMTP"], 1, "high"],
  ["Что такое фишинг?", ["Вид рыбалки", "Мошенничество с поддельными сайтами", "Антивирус", "Тип кабеля"], 1, "medium"],
];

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
  // Студент другой группы с аккаунтом: «чужая группа» — настоящей сессией
  await ok(
    "студент E2E-2",
    db.from("students").upsert(
      [
        {
          institution_id: ids.inst,
          id: E2E_EXAMS.otherStudent,
          full_name: E2E_EXAMS.otherStudentName,
          email: E2E_EXAMS.otherEmail,
          group_id: E2E_EXAMS.otherGroup,
          status: "active",
          archived_at: null,
        },
      ],
      { onConflict: "institution_id,id" },
    ),
  );
  const otherUid = await ids.user(E2E_EXAMS.otherEmail);
  await ok(
    "профиль студента E2E-2",
    db
      .from("profiles")
      .update({
        role: "student",
        institution_id: ids.inst,
        must_change_password: false,
        terms_version: ids.termsVersion,
        terms_accepted_at: new Date().toISOString(),
      })
      .eq("id", otherUid),
  );
  await ok(
    "привязка студента E2E-2",
    db
      .from("students")
      .update({ profile_id: otherUid })
      .eq("institution_id", ids.inst)
      .eq("id", E2E_EXAMS.otherStudent),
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
        teacher_id: ASSIGNED.includes(subject.replace(/\*/g, "")) ? ids.teacher : null,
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

/**
 * Банки вопросов (миграция 20261130120000_exam_bank). Таблиц нет — false.
 * Публикация идёт через триггер (проверка готовности); уведомления о
 * публикации сид потом чистит вместе с inbox.
 */
export async function seedExamBanks(db: SupabaseClient, inst: string): Promise<boolean> {
  const probe = await db.from("exam_banks").select("id").limit(1);
  if (probe.error) {
    if (missingTable(probe.error)) return false;
    throw new Error(`exam_banks: ${(probe.error as { message?: string }).message}`);
  }
  const { data: exams, error } = await db
    .from("exams")
    .select("id, subject, group_id")
    .eq("institution_id", inst);
  if (error) throw new Error(`exams: ${error.message}`);
  const examOf = (subject: string) =>
    (exams as { id: string; subject: string }[]).find((e) => e.subject === subject)!.id;

  async function bank(
    examId: string,
    questions: Record<string, unknown>[],
    publish: boolean,
  ) {
    const { data, error: e } = await db
      .from("exam_banks")
      .insert({ institution_id: inst, exam_id: examId })
      .select("id")
      .single();
    if (e) throw new Error(`банк: ${e.message}`);
    const id = (data as { id: string }).id;
    await ok(
      "вопросы банка",
      db.from("exam_bank_questions").insert(
        questions.map((q, i) => ({ institution_id: inst, bank_id: id, position: i + 1, ...q })),
      ),
    );
    if (publish)
      await ok("публикация банка", db.from("exam_banks").update({ status: "published" }).eq("id", id));
  }

  await bank(
    examOf(E2E_EXAMS.algoSubject),
    QUESTIONS.map(([text, options, correct]) => ({
      text,
      options,
      correct,
      topic: E2E_EXAMS.algoTopic,
    })),
    true,
  );
  await bank(
    examOf(E2E_EXAMS.philosophySubject),
    PHILOSOPHY.map(([topic, text, options, correct, explanation]) => ({
      text,
      options,
      correct,
      topic,
      explanation,
    })),
    true,
  );
  await bank(
    examOf(E2E_EXAMS.draftSubject),
    DRAFT.map(([text, options, correct, confidence]) => ({
      text,
      options,
      correct,
      answer_source: confidence ? "ai" : "file",
      ai_confidence: confidence,
      explanation: confidence ? "Пояснение ИИ (E2E)." : "",
    })),
    false,
  );
  await bank(
    examOf(E2E_EXAMS.otherSubject),
    [{ text: "Вопрос чужой группы E2E?", options: ["да", "нет"], correct: 0 }],
    true,
  );
  return true;
}
