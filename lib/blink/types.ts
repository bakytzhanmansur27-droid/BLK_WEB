import type { LessonView, SubjectResult } from "@/lib/data";

/**
 * Что Blink знает о студенте — снимок того, что студент и так видит в
 * мобилке. Собирает useBlinkContext() теми же функциями, что и экраны;
 * настоящему ИИ-API этот снимок уйдёт как контекст запроса.
 */
export type BlinkContext = {
  now: Date;
  /** Ник, иначе имя — для обращения */
  name: string;
  group: string;
  /** Расписание группы на неделю */
  lessons: LessonView[];
  /** Дисциплины: РК, итог, текущий средний (studentResults) */
  results: SubjectResult[];
  /** null — итоговых оценок ещё нет */
  gpa: number | null;
  /** Несданные задания: просроченные первыми, затем по сроку (pendingByUrgency) */
  deadlines: BlinkDeadline[];
};

export type BlinkDeadline = {
  id: string;
  title: string;
  subject: string;
  /** ISO */
  deadlineAt: string;
  /** «27 сент., 23:59» */
  deadline: string;
  overdue: boolean;
  /** «осталось 2 дн.» / «просрочено на 3 ч» */
  left: string;
};

/** Экран мобилки, куда ведёт кнопка под ответом. */
export type BlinkTarget = "schedule" | "grades" | "study";

/** Визуальный блок ответа — экран рисует его карточками. */
export type BlinkCard =
  | { kind: "lessons"; title: string; lessons: BlinkLesson[] }
  | { kind: "grades"; results: SubjectResult[] }
  | { kind: "deadlines"; items: BlinkDeadline[] }
  | {
      kind: "late";
      lesson: LessonView;
      /** Минут с начала пары; < 0 — пара ещё не началась */
      minutes: number;
      /** После этого отметка уже «опоздал» */
      lateAfter: number;
    };

export type BlinkLesson = LessonView & { live?: boolean };

export type BlinkAnswer = {
  text: string;
  card?: BlinkCard;
  action?: { label: string; target: BlinkTarget };
  /** Подсказки-чипы под ответом */
  suggestions?: string[];
};

/** Подсказка до первого сообщения: текст и вопрос, который она задаёт. */
export type BlinkHint = { text: string; question: string };

/**
 * Ассистент: вопрос + контекст → ответ. Сейчас — локальные правила
 * (local.ts), позже — ИИ-API с той же сигнатурой; экрану всё равно.
 */
export type BlinkEngine = (
  question: string,
  context: BlinkContext,
) => Promise<BlinkAnswer>;
