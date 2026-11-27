/**
 * Перемешивание попытки подготовки к экзамену («Тренировка», «Экзамен»,
 * «Работа над ошибками»): порядок вопросов и порядок вариантов внутри
 * вопроса — свои у каждой попытки и фиксированы на её время (seed и выбранные
 * вопросы хранятся в sessionStorage: «Назад», обновление страницы и возврат
 * в попытку ничего не перемешивают заново).
 *
 * Ответ хранится и уходит в базу в ИСХОДНЫХ индексах вариантов
 * (check_exam_answer / submit_exam_practice сравнивают с ключом банка):
 * перемешивание — только на экране, проверка и защита ключей не меняются.
 * В файлах Платонуса правильный всегда первый — без перемешивания верным
 * всегда был бы A.
 *
 * Не перемешиваются варианты, которые ссылаются друг на друга («Все
 * перечисленное», «Ничего из перечисленного», «Оба варианта», «A и B»;
 * ru / kk / en) — keepsOptionOrder(). Выключить у экзамена — настройка
 * «Перемешивать варианты» (exams.shuffle_options, миграция
 * 20261130140000_exam_shuffle).
 */
import type { PoolQuestion, PracticeMode } from "./readiness";

/** Детерминированный ГПСЧ (mulberry32): тот же seed — тот же порядок. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const newSeed = () => Math.floor(Math.random() * 2 ** 31);

function shuffled<T>(items: T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Варианты, которые ссылаются на другие по позиции или смыслу. */
const REFERS = [
  // ru
  /(?:вс[её]|все)\s+(?:выше|ниже)?\s*перечисленн/i,
  /(?:вс[её]|все)\s+(?:выше|ниже)?\s*указанн/i,
  /(?:вс[её]|все)\s+(?:ответы|варианты)\s+(?:верны|правильны|неверны)/i,
  /ничего\s+из\s+(?:выше|ниже)?\s*(?:перечисленн|указанн)/i,
  /ни\s+од(?:ин|на|но)\s+из/i,
  /нет\s+правильного/i,
  /оба\s+(?:варианта|ответа|верны|правильны)/i,
  /(?:вышеперечисленн|нижеперечисленн)/i,
  // kk
  /барлығы\s+(?:да\s+)?(?:дұрыс|дұрыс емес)/i,
  /(?:жоғарыдағы|жоғарыда\s+аталған|аталған)\p{L}*\s+(?:барлығы|бәрі|ешқайсысы)/iu,
  /барлық\s+(?:жауаптар|нұсқалар)/i,
  /ешқайсысы/i,
  /екеуі\s+де/i,
  // en
  /\ball\s+of\s+the\s+(?:above|below)\b/i,
  /\bnone\s+of\s+the\s+(?:above|below)\b/i,
  /\bboth\s+(?:a|b|of\s+the\s+above|answers|options)\b/i,
  /\ball\s+(?:answers|options)\s+are\s+(?:correct|wrong)\b/i,
  // «A и B», «а и в», «1 и 2», «A and B», «A және B», «A, B и C»
  /(?:^|[^\p{L}\p{N}])[A-FА-Еa-fа-е1-6]\s*\)?\s*(?:,\s*[A-FА-Еa-fа-е1-6]\s*\)?\s*)*(?:и|and|және|мен|&)\s+[A-FА-Еa-fа-е1-6](?:\s*\))?(?=$|[^\p{L}\p{N}])/u,
];

/** Вопрос, где варианты ссылаются друг на друга — порядок не трогаем. */
export function keepsOptionOrder(options: string[]): boolean {
  return options.some((o) => REFERS.some((re) => re.test(o)));
}

/** Вопрос попытки: варианты — в порядке экрана, order[экран] = исходный индекс. */
export type AttemptQuestion = PoolQuestion & { order: number[] };

/**
 * Вопросы попытки: ids — какие и в каком порядке (сохранённая попытка);
 * иначе — весь пул в случайном порядке, первые size. Варианты — в порядке
 * seed (кроме keepsOptionOrder и shuffleOptions = false).
 */
export function attemptQuestions(
  pool: PoolQuestion[],
  opts: { seed: number; size?: number; ids?: string[]; shuffleOptions: boolean },
): AttemptQuestion[] {
  const random = seededRandom(opts.seed);
  let list: PoolQuestion[];
  if (opts.ids) {
    const byId = new Map(pool.map((q) => [q.id, q]));
    list = opts.ids.map((id) => byId.get(id)).filter((q): q is PoolQuestion => !!q);
  } else {
    list = shuffled(pool, random).slice(0, opts.size ?? pool.length);
  }
  return list.map((q) => {
    const natural = q.options.map((_, i) => i);
    // Свой ГПСЧ у вопроса: порядок вариантов не зависит от состава попытки
    const order =
      opts.shuffleOptions && !keepsOptionOrder(q.options)
        ? shuffled(natural, seededRandom(opts.seed ^ hash(q.id)))
        : natural;
    return { ...q, options: order.map((i) => q.options[i]), order };
  });
}

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ─── Сохранённая попытка ────────────────────────────────────────────────────

export type StoredAttempt = {
  v: 1;
  seed: number;
  ids: string[];
  /** Ответы — в исходных индексах вариантов */
  answers: Record<string, number[]>;
  index: number;
  startedAt: string;
};

export const attemptKey = (examId: string, studentId: string, mode: PracticeMode) =>
  `blk:exam-attempt:${examId}:${studentId}:${mode}`;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const session = (): Store | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

/** Сохранённая попытка, если все её вопросы ещё в пуле. */
export function loadAttempt(key: string, pool: PoolQuestion[], store: Store | null = session()): StoredAttempt | null {
  try {
    const raw = store?.getItem(key);
    if (!raw) return null;
    const a = JSON.parse(raw) as StoredAttempt;
    if (a?.v !== 1 || !Array.isArray(a.ids) || !a.ids.length) return null;
    const ids = new Set(pool.map((q) => q.id));
    return a.ids.every((id) => ids.has(id)) ? a : null;
  } catch {
    return null;
  }
}

export function saveAttempt(key: string, a: StoredAttempt, store: Store | null = session()) {
  try {
    store?.setItem(key, JSON.stringify(a));
  } catch {
    // нет хранилища — попытка живёт до перезагрузки
  }
}

export function clearAttempt(key: string, store: Store | null = session()) {
  try {
    store?.removeItem(key);
  } catch {
    // нет хранилища
  }
}
