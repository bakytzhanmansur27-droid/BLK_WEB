/**
 * Подготовка к экзамену: пул вопросов, попытки, готовность, слабые темы,
 * «работа над ошибками» и сводка группы для преподавателя. Чистые функции —
 * формулы описаны в docs/exams-bank-plan.md («Готовность»), проверки —
 * scripts/exams.test.ts. Без выдуманных чисел: нет пула или попыток — null
 * («Пока нет данных»), не 0 %.
 */
import { tr } from "@/lib/i18n";

export type PoolQuestion = {
  id: string;
  /** Тема из банка; "" — без темы («Общие вопросы») */
  topic: string;
  position: number;
  text: string;
  options: string[];
  /**
   * Индексы правильных вариантов (с 0). Студенту пул приходит без ключей —
   * [] (ключ и пояснение отдаёт база после ответа: check_exam_answer).
   */
  correct: number[];
  explanation: string;
};

/** Тема подготовки = поле «тема» вопросов банка (key = title, "" — без темы). */
export type PoolTopic = { key: string; title: string; questions: PoolQuestion[] };

/** Пул подготовки = вопросы опубликованного банка экзамена, по темам. */
/** shuffleOptions — «Перемешивать варианты» экзамена (нет — да). */
export type ExamPool = { published: boolean; topics: PoolTopic[]; shuffleOptions?: boolean };

/** Тема без названия — «Общие вопросы». */
export const topicTitle = (title: string) => title || tr("common.exam_bank.topic_general");

export const EMPTY_POOL: ExamPool = { published: false, topics: [] };

/** Вопросы → темы в порядке первого появления. */
export function poolFromQuestions(questions: PoolQuestion[], published: boolean): ExamPool {
  const topics = new Map<string, PoolTopic>();
  for (const q of [...questions].sort((x, y) => x.position - y.position)) {
    const key = q.topic.trim();
    const t = topics.get(key) ?? { key, title: key, questions: [] };
    t.questions.push(q);
    topics.set(key, t);
  }
  return { published, topics: [...topics.values()] };
}

export const PRACTICE_MODES = ["training", "exam", "mistakes"] as const;
export type PracticeMode = (typeof PRACTICE_MODES)[number];

export type PracticeAnswer = { q: string; a: number[]; ok: boolean };

export type PracticeAttempt = {
  id: string;
  examId: string;
  studentId: string;
  mode: PracticeMode;
  answers: PracticeAnswer[];
  correct: number;
  total: number;
  score: number;
  /** ISO */
  finishedAt: string;
};

/** Слабая тема — точность ниже этого (%), если на неё отвечали. */
export const WEAK_TOPIC_ACCURACY = 60;
/** Режим «Экзамен»: объём по умолчанию (пока студент не выбирал). */
export const EXAM_MODE_QUESTIONS = 20;
/** Режим «Экзамен»: секунд на вопрос. */
export const EXAM_MODE_SEC_PER_QUESTION = 90;

export const poolQuestions = (pool: ExamPool) =>
  pool.topics.flatMap((t) => t.questions);

/** Последний ответ на каждый вопрос (по времени попыток): верно ли. */
export function latestAnswers(attempts: PracticeAttempt[]): Map<string, boolean> {
  const out = new Map<string, boolean>();
  const ordered = [...attempts].sort((a, b) =>
    a.finishedAt.localeCompare(b.finishedAt),
  );
  for (const attempt of ordered)
    for (const answer of attempt.answers) out.set(answer.q, answer.ok);
  return out;
}

export type TopicReadiness = {
  key: string;
  title: string;
  total: number;
  answered: number;
  correct: number;
  /** Верных из отвеченных, %; null — ещё не отвечали */
  accuracy: number | null;
  /** Отвеченных из всех, % */
  coverage: number;
};

export type Readiness = {
  /** Верных последних ответов из всех вопросов пула, %; null — нет данных */
  percent: number | null;
  answered: number;
  total: number;
  topics: TopicReadiness[];
  /** Слабые темы: отвечали, точность < WEAK_TOPIC_ACCURACY */
  weak: TopicReadiness[];
  /** Вопросы, последний ответ на которые неверный, — «Работа над ошибками» */
  mistakes: string[];
  attempts: number;
};

const pct = (part: number, whole: number) =>
  whole ? Math.floor((part * 100) / whole) : 0;

/**
 * Готовность студента: верных последних ответов / вопросов пула (вниз до
 * целого). Неотвеченный вопрос — как неверный: одно число учитывает и охват
 * тем, и точность. Нет пула или ни одной попытки — percent = null.
 */
export function examReadiness(
  pool: ExamPool,
  attempts: PracticeAttempt[],
): Readiness {
  const latest = latestAnswers(attempts);
  const topics: TopicReadiness[] = pool.topics.map((topic) => {
    let answered = 0;
    let correct = 0;
    for (const q of topic.questions) {
      const ok = latest.get(q.id);
      if (ok === undefined) continue;
      answered++;
      if (ok) correct++;
    }
    return {
      key: topic.key,
      title: topic.title,
      total: topic.questions.length,
      answered,
      correct,
      accuracy: answered ? pct(correct, answered) : null,
      coverage: pct(answered, topic.questions.length),
    };
  });
  const total = topics.reduce((n, t) => n + t.total, 0);
  const answered = topics.reduce((n, t) => n + t.answered, 0);
  const correct = topics.reduce((n, t) => n + t.correct, 0);
  const inPool = new Set(poolQuestions(pool).map((q) => q.id));
  return {
    percent: total && answered ? pct(correct, total) : null,
    answered,
    total,
    topics,
    weak: topics
      .filter((t) => t.accuracy !== null && t.accuracy < WEAK_TOPIC_ACCURACY)
      .sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0)),
    mistakes: [...latest]
      .filter(([q, ok]) => !ok && inPool.has(q))
      .map(([q]) => q),
    attempts: attempts.length,
  };
}

/**
 * Вопросы режима: тренировка и экзамен — весь пул (сколько из них — выбор
 * перед стартом, sizeOptions), ошибки — только неверные.
 */
export function questionsFor(
  mode: PracticeMode,
  pool: ExamPool,
  readiness: Readiness,
): PoolQuestion[] {
  const all = poolQuestions(pool);
  if (mode !== "mistakes") return all;
  const wrong = new Set(readiness.mistakes);
  return all.filter((q) => wrong.has(q.id));
}

/** Объёмы на выбор перед «Тренировкой» и «Экзаменом» (меньше пула) + «Все» и своё число. */
export const PRACTICE_SIZES = [10, 20, 30, 50] as const;

/**
 * Нужен ли выбор объёма перед стартом: «Тренировка» и «Экзамен», когда в
 * пуле больше наименьшего объёма (10; меньше — сразу все); «Работа над
 * ошибками» — всегда все неверные.
 */
export const needsSizeChoice = (mode: PracticeMode, available: number) =>
  mode !== "mistakes" && available > PRACTICE_SIZES[0];

/** Готовые объёмы для пула: те, что меньше него; «Все» — отдельно. */
export const sizeOptions = (available: number): number[] =>
  PRACTICE_SIZES.filter((n) => n < available);

/** Выбор объёма: число вопросов или «все». */
export type SizeChoice = number | "all";

/** Своё число: целое от 1 до max, иначе null. */
export function parseCustomSize(text: string, max: number): number | null {
  const t = text.trim();
  if (!/^\d{1,6}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= max ? n : null;
}

/** Сколько вопросов даст выбор при этом пуле. */
export const sizeCount = (choice: SizeChoice, available: number) =>
  choice === "all" ? available : Math.max(1, Math.min(choice, available));

/** Выбор по умолчанию: «Тренировка» — 10, «Экзамен» — 20 (или все, если меньше). */
export const defaultSize = (mode: PracticeMode, available: number): SizeChoice => {
  const n = mode === "exam" ? EXAM_MODE_QUESTIONS : PRACTICE_SIZES[0];
  return n < available ? n : "all";
};

/**
 * Последний выбор объёма (localStorage, не blk:* — выход его не стирает):
 * по режиму, «все» или число. Не подходит к пулу (больше него) — «Все».
 */
export const SIZE_STORE_KEY = "blk-exam-size";

export function rememberedSize(
  raw: string | null,
  mode: PracticeMode,
  available: number,
): SizeChoice {
  try {
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>)[mode] : null;
    if (v === "all") return "all";
    if (typeof v === "number" && Number.isInteger(v) && v >= 1)
      return v < available ? v : "all";
  } catch {
    // битая запись — по умолчанию
  }
  return defaultSize(mode, available);
}

/** Запомнить выбор режима, не трогая другой. */
export function rememberSize(
  raw: string | null,
  mode: PracticeMode,
  choice: SizeChoice,
): string {
  let prev: Record<string, unknown> = {};
  try {
    const p = raw ? JSON.parse(raw) : null;
    if (p && typeof p === "object" && !Array.isArray(p)) prev = p;
  } catch {
    // битая запись — заменяем
  }
  return JSON.stringify({ ...prev, [mode]: choice });
}

/**
 * Подборка из n вопросов: случайные, в порядке пула. Только выбор
 * подмножества — балл и запись попытки считаются по отвеченным, как раньше.
 */
export function pickQuestions(
  questions: PoolQuestion[],
  n: number,
  random: () => number = Math.random,
): PoolQuestion[] {
  if (n >= questions.length) return questions;
  const idx = questions.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const keep = new Set(idx.slice(0, Math.max(0, n)));
  return questions.filter((_, i) => keep.has(i));
}

/** Верен ли ответ (как submit_exam_practice: одинаковые множества вариантов). */
export function isCorrect(answer: number[], correct: number[]): boolean {
  const a = [...new Set(answer)].sort((x, y) => x - y);
  const c = [...new Set(correct)].sort((x, y) => x - y);
  return a.length === c.length && a.every((v, i) => v === c[i]);
}

/** Балл попытки — как в базе: верных × 100 / всего, вниз. */
export const practiceScore = (correct: number, total: number) =>
  total ? Math.floor((correct * 100) / total) : 0;

/** Таймер режима «Экзамен», секунды. */
export const examModeSeconds = (questions: number) =>
  questions * EXAM_MODE_SEC_PER_QUESTION;

export type GroupReadiness = {
  /** Студентов в группе (активных) */
  students: number;
  /** Тренировались хотя бы раз */
  trained: number;
  /** Средний балл последнего режима «Экзамен» у сдававших; null — никто */
  avgExamScore: number | null;
  /** Средняя готовность тренировавшихся; null — никто */
  avgReadiness: number | null;
  /** Слабые темы группы: у скольких студентов тема слабая */
  weak: { title: string; students: number }[];
  /** Кто не начинал — ФИО по порядку */
  notStarted: string[];
};

/**
 * Готовность группы (вид преподавателя): без рейтинга — только счётчики,
 * средние и список тех, кто не начинал. Студентам не показывается.
 */
export function groupReadiness(
  pool: ExamPool,
  attempts: PracticeAttempt[],
  roster: { id: string; name: string }[],
): GroupReadiness {
  const byStudent = new Map<string, PracticeAttempt[]>();
  for (const a of attempts) {
    const list = byStudent.get(a.studentId) ?? [];
    list.push(a);
    byStudent.set(a.studentId, list);
  }
  const trained = roster.filter((s) => byStudent.has(s.id));
  const examScores: number[] = [];
  const readiness: number[] = [];
  const weak = new Map<string, number>();
  for (const s of trained) {
    const list = byStudent.get(s.id)!;
    const lastExam = list
      .filter((a) => a.mode === "exam")
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt))[0];
    if (lastExam) examScores.push(lastExam.score);
    const r = examReadiness(pool, list);
    if (r.percent !== null) readiness.push(r.percent);
    for (const t of r.weak) weak.set(t.title, (weak.get(t.title) ?? 0) + 1);
  }
  const avg = (xs: number[]) =>
    xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  return {
    students: roster.length,
    trained: trained.length,
    avgExamScore: avg(examScores),
    avgReadiness: avg(readiness),
    weak: [...weak]
      .map(([title, students]) => ({ title, students }))
      .sort((a, b) => b.students - a.students || a.title.localeCompare(b.title)),
    notStarted: roster
      .filter((s) => !byStudent.has(s.id))
      .map((s) => s.name)
      .sort((a, b) => a.localeCompare(b)),
  };
}
