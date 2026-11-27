import type { LessonView, SubjectResult } from "@/lib/data";
import type { BlinkAttachment } from "./attachments";

/**
 * Что Blink знает о пользователе — снимок того, что он и так видит в своей
 * мобилке (только свои данные: права те же, что в кабинете). Собирают
 * обёртки экрана теми же функциями, что и экраны; настоящему ИИ-API этот
 * снимок уйдёт как контекст запроса. Роль различает два набора ответов.
 */
export type BlinkContext = StudentBlinkContext | TeacherBlinkContext;

export type BlinkRole = BlinkContext["role"];

type BaseContext = {
  now: Date;
  /** Ник / имя — для обращения */
  name: string;
  /** Пары на неделю: группы студента или свои пары преподавателя */
  lessons: LessonView[];
};

export type StudentBlinkContext = BaseContext & {
  role: "student";
  group: string;
  /** Дисциплины: РК, итог, текущий средний (studentResults) */
  results: SubjectResult[];
  /** null — итоговых оценок ещё нет */
  gpa: number | null;
  /** Несданные задания: просроченные первыми, затем по сроку (pendingByUrgency) */
  deadlines: BlinkDeadline[];
  /** Нескрытые модули своей группы (studentCourse) */
  modules: BlinkModule[];
  /** Тест с карточки на Главной (activeTest); null — нет */
  test: BlinkStudentTest | null;
  /** Последние сданные тесты, свежие первыми (studentTestResults) */
  passedTests: BlinkPassedTest[];
};

export type TeacherBlinkContext = BaseContext & {
  role: "teacher";
  /** Сдачи по своим заданиям, ждущие проверки (submissionViews) */
  toReview: BlinkSubmission[];
  /** Последняя прошедшая пара (lastPastLesson) с отсутствовавшими */
  lastLesson: BlinkPastLesson | null;
  /** Успеваемость: группа × своя дисциплина */
  groups: BlinkGroupStats[];
  /** Свои активные тесты */
  tests: BlinkTeacherTest[];
  /** Свои модули по группам и дисциплинам */
  modules: BlinkModule[];
};

/** Модуль курса: что внутри — только названия и количества. */
export type BlinkModule = {
  id: string;
  title: string;
  subject: string;
  /** Группа (у преподавателя) */
  group: string;
  checkpoint: "РК1" | "РК2" | null;
  files: number;
  videos: number;
  assignments: number;
  /** Студенту — несданные задания; преподавателю — работы на проверке */
  pending: number;
  /** Скрыт от студентов (видит только преподаватель) */
  hidden: boolean;
};

/** Сданный тест: название, дисциплина и результат (разбор — экран «Мои тесты»). */
export type BlinkPassedTest = {
  title: string;
  /** "" — тест прежней группы */
  subject: string;
  score: number;
  correct: number;
  total: number;
};

export type BlinkStudentTest = {
  title: string;
  subject: string;
  minutes: number;
  /** Преподаватель завершил тест — открыт разбор */
  finished: boolean;
  /** Балл из 100; null — не сдан */
  score: number | null;
  /**
   * Попытка начата (start_test) и не сдана: минут до конца по часам
   * сервера, 0 — время вышло; null — не начат или сдан.
   */
  attempt: { minutesLeft: number } | null;
};

export type BlinkTeacherTest = {
  title: string;
  group: string;
  subject: string;
  /** Сдали / активных студентов группы */
  submitted: number;
  total: number;
};

export type BlinkDeadline = {
  id: string;
  title: string;
  subject: string;
  /** ISO */
  deadlineAt: string;
  /** «27 сент., 23:59» */
  deadline: string;
  /** Модуль задания */
  module?: string;
  overdue: boolean;
  /** «осталось 2 дн.» / «просрочено на 3 ч» */
  left: string;
};

export type BlinkSubmission = {
  id: string;
  studentId: string;
  student: string;
  group: string;
  assignment: string;
  /** «28 сент., 21:14» */
  submittedAt: string;
  /** Сдано после срока */
  late: boolean;
};

export type BlinkPerson = { id: string; name: string };

export type BlinkPastLesson = {
  lesson: LessonView;
  /** YYYY-MM-DD */
  iso: string;
  /** Журнал пары заполнен */
  marked: boolean;
  absent: BlinkPerson[];
};

export type BlinkGroupStats = {
  group: string;
  subject: string;
  /** Средний по группе; null — баллов нет */
  average: number | null;
  /** Итог, иначе текущий средний; null — баллов нет */
  students: (BlinkPerson & { score: number | null })[];
};

/** Куда ведёт кнопка под ответом (адреса — у обёртки экрана своей роли). */
export type BlinkTarget =
  | "home"
  | "test"
  | "schedule"
  | "grades"
  | "study"
  | "qr"
  | "journal"
  | "review"
  | "gradebook"
  | "tests"
  | "modules"
  /** Экран «Память Blink» (пометка «Blink запомнил») */
  | "memory"
  /** Сессия истекла: войти заново (экран делает это сам — signInAgain) */
  | "login";

/** Визуальный блок ответа — экран рисует его карточками. */
export type BlinkCard =
  | {
      kind: "lessons";
      title: string;
      lessons: BlinkLesson[];
      /** Что показать под предметом: преподавателя (студенту) или группу */
      who: "teacher" | "group";
    }
  | { kind: "grades"; results: SubjectResult[] }
  | { kind: "deadlines"; items: BlinkDeadline[] }
  | {
      kind: "late";
      lesson: LessonView;
      /** Минут с начала пары; < 0 — пара ещё не началась */
      minutes: number;
      /** После этого отметка уже «опоздал» */
      lateAfter: number;
    }
  | { kind: "absent"; title: string; students: BlinkPerson[] }
  | { kind: "submissions"; items: BlinkSubmission[] }
  | {
      kind: "modules";
      items: BlinkModule[];
      /** Что в правой колонке: «не сдано» студенту, «на проверке» и группа — преподавателю */
      who: "student" | "teacher";
    }
  | { kind: "groups"; items: BlinkGroupStats[]; behindBelow: number };

export type BlinkLesson = LessonView & { live?: boolean };

export type BlinkAnswer = {
  text: string;
  card?: BlinkCard;
  action?: { label: string; target: BlinkTarget };
  /** Подсказки-чипы под ответом */
  suggestions?: string[];
  /** "ai" — ответ Gemini (плашка «Blink»), иначе — по данным приложения */
  source?: "ai";
  /** Локальный движок не распознал вопрос — спросим ИИ (index.ts) */
  unknown?: boolean;
  /** Сбой связи или ИИ: тот же вопрос можно повторить */
  retryable?: boolean;
  /**
   * Что повторить по кнопке «Повторить» (экран ставит её у сбоя с
   * вложениями: файлы уже в Storage и не теряются)
   */
  retry?: { question: string; attachments: BlinkAttachment[] };
  /** После этого ответа Blink запомнил новый факт (пометка «Blink запомнил») */
  remembered?: boolean;
};

/** Подсказка до первого сообщения: текст и вопрос, который она задаёт. */
export type BlinkHint = { text: string; question: string };

/**
 * Ассистент: вопрос + контекст → ответ. Сначала локальные правила
 * (local.ts), нераспознанное — ИИ (ai.ts); одна сигнатура для обеих ролей.
 */
export type BlinkEngine = (
  question: string,
  context: BlinkContext,
  /** Прошлые обмены с ИИ (aiHistory) — в модель уходят только они */
  history?: { role: "user" | "assistant"; text: string }[],
  /** Названия с карточек последних ответов (shownCards) — без ФИО и оценок */
  shown?: string[],
  /** Вложения сообщения — сразу в ИИ (локальный движок файлы не читает) */
  attachments?: BlinkAttachment[],
  /** Последние вложения диалога — ИИ видит их и в следующих вопросах */
  earlier?: BlinkAttachment[],
  /** Ответ ИИ по мере генерации (стриминг): весь текст на данный момент */
  onText?: (textSoFar: string) => void,
  /** Уже после ответа: Blink запомнил новый факт */
  onMemory?: () => void,
) => Promise<BlinkAnswer>;
