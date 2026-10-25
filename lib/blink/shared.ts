import {
  addDays,
  DAYS,
  findNextLesson,
  lessonStatus,
  nearestDay,
  pairsLabel,
  slots,
  toMinutes,
  weekdayIndex,
  type LessonView,
} from "@/lib/data";
import type { BlinkAnswer, BlinkContext } from "./types";

/**
 * Общее для обеих ролей: разбор вопроса по словам, время, склонения и
 * ответы про расписание (студенту — «у тебя» и преподаватель пары,
 * преподавателю — «у вас» и группа).
 */

// ─── Распознавание ──────────────────────────────────────────────────────────

export type Words = string[];

export function words(text: string): Words {
  return text
    .toLowerCase()
    .replace(/ё/g, "е")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** Слово вопроса начинается с одной из основ. */
export const has = (w: Words, stems: string[]) =>
  w.some((t) => stems.some((s) => t.startsWith(s)));

/** Короткие слова — только целиком. */
export const exact = (w: Words, list: string[]) =>
  w.some((t) => list.includes(t));

/** Основы, общие для обеих ролей. */
/** Модули курса: «модули», «материалы», «видео», «файлы» (рус/каз). */
export const MODULE_STEMS = ["модул", "материал", "видео", "файл", "бейне"];

export const COMMON_STEMS = {
  next: ["следующ", "ближайш", "келесі", "дальше", "сейчас", "қазір"],
  schedule: [
    "пар",
    "расписан",
    "заняти",
    "лекци",
    "практик",
    "сабақ",
    "сабак",
    "кесте",
    "дәріс",
  ],
  /** Когда / где пара — вопрос о расписании */
  where: ["когда", "где", "аудитор", "кабинет", "қашан", "қайда"],
  today: ["сегодня", "бүгін", "бугин"],
  tomorrow: ["завтра", "ертең", "ертен"],
  afterTomorrow: ["послезавтра", "бүрсігүні", "арғы"],
  thanks: ["спасиб", "спс", "благодар", "рахмет", "рақмет"],
  greet: ["привет", "здравств", "салем", "сәлем", "хай", "hello", "hi"],
  help: ["умеешь", "помоги", "помощь", "көмек", "кто"],
  tests: ["тест"],
};

/** Приветствие / «что умеешь» — только короткой фразой, иначе это вопрос. */
export const GREETING_MAX_WORDS = 3;

/**
 * Просьбы объяснить, рассказать, подготовиться — это вопросы к ИИ, даже
 * если в них есть дисциплина или «экзамен» («как подготовиться к экзамену
 * по философии»). Основы — от начала слова; фраза — слова подряд.
 */
const EXPLAIN = [
  /(^| )что так(ое|ая|ой|ие)( |$)/,
  /(^| )что (значит|означает)( |$)/,
  /(^| )кто так(ой|ая|ие)( |$)/,
  /(^| )объясн/,
  /(^| )расскаж/,
  /(^| )как (выучит|учить|запомн|решить|решать|понять)/,
  /(^| )(подготов|готовит|дайындал)/,
  /(^| )почему( |$)/,
  /(^| )зачем( |$)/,
  /(^| )пример(ы|а|ом|ов)?( |$)/,
  /(^| )помоги (понять|разобрат|разобраться)/,
  /(^| )чем отлича/,
  /(^| )деген (не|кім)( |$)/,
  /(^| )түсіндір/,
  /(^| )айтып бер/,
  /(^| )қалай (дайындал|оқу|үйрен|есте|шеш)/,
  /(^| )неге( |$)/,
  /(^| )не үшін( |$)/,
  /(^| )мысал/,
];

export function explains(w: Words): boolean {
  const text = w.join(" ");
  return EXPLAIN.some((re) => re.test(text));
}

/** Просьба помочь / подсказать ответ — во время теста не отвечаем. */
const HELP = [
  /(^| )помог/,
  /(^| )подскаж/,
  /(^| )ответ/,
  /(^| )реши(ть|те)?( |$)/,
  /(^| )как (решить|решать)/,
  /(^| )көмектес/,
  /(^| )айтшы/,
  /(^| )жауап/,
];

export function asksForHelp(w: Words): boolean {
  const text = w.join(" ");
  return HELP.some((re) => re.test(text));
}

/** Дни недели: индекс как в DAYS (0 = Пн). */
const WEEKDAY_STEMS = [
  ["понедельн", "дүйсенбі"],
  ["вторник", "сейсенбі"],
  ["сред", "сәрсенбі"],
  ["четверг", "бейсенбі"],
  ["пятниц", "жұма"],
  ["суббот", "сенбі"],
];

export function weekday(w: Words) {
  return WEEKDAY_STEMS.findIndex((stems) => has(w, stems));
}

/** Названия (предметов), упомянутые в вопросе: по основе слов (≥ 5 букв). */
export function mentions(w: Words, name: string) {
  return words(name)
    .filter((x) => x.length >= 5)
    .some((x) => has(w, [x.slice(0, 5)]));
}

// ─── Время и слова ──────────────────────────────────────────────────────────

export function plural(n: number, [one, few, many]: [string, string, string]) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** «7 мин», «1 ч 20 мин» */
export function duration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} мин`;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

/** Минуты от полуночи — как lessonStatus() / findNextLesson(). */
export const minutesOf = (now: Date) => now.getHours() * 60 + now.getMinutes();

export function dayName(daysAhead: number, day: number) {
  if (daysAhead === 0) return "Сегодня";
  if (daysAhead === 1) return "Завтра";
  if (daysAhead === 2) return "Послезавтра";
  return DAYS[day].full;
}

/** «в понедельник», «во вторник», «в среду» */
function onDay(day: number) {
  const acc = [
    "понедельник",
    "вторник",
    "среду",
    "четверг",
    "пятницу",
    "субботу",
  ];
  return `${day === 1 ? "во" : "в"} ${acc[day]}`;
}

/** Начало фразы: «Сегодня», «Завтра», «Послезавтра», «В пятницу» */
function whenDay(daysAhead: number, day: number) {
  if (daysAhead <= 2) return dayName(daysAhead, day);
  const s = onDay(day);
  return s[0].toUpperCase() + s.slice(1);
}

/** Без двойной точки после инициалов: «Ахметова Г. Р.» */
export const sentence = (text: string) =>
  text.endsWith(".") ? text : `${text}.`;

export const start = (l: LessonView) => slots()[l.slot].start;
const bySlot = (a: LessonView, b: LessonView) => a.slot - b.slot;

/** «Доброе утро», «Добрый день», «Добрый вечер», «Доброй ночи» */
export function greeting(now: Date, name: string) {
  const h = now.getHours();
  const hello =
    h >= 5 && h < 12
      ? "Доброе утро"
      : h >= 12 && h < 18
        ? "Добрый день"
        : h >= 18 && h < 23
          ? "Добрый вечер"
          : "Доброй ночи";
  return `${hello}, ${name}. Чем помочь?`;
}

// ─── Расписание ─────────────────────────────────────────────────────────────

const voice = (ctx: BlinkContext) => ({
  you: ctx.role === "student" ? "у тебя" : "у вас",
  who: ctx.role === "student" ? ("teacher" as const) : ("group" as const),
});

/** Кнопка под ответом про пары дня: студенту — расписание, преподавателю — журнал сегодня. */
function scheduleAction(
  ctx: BlinkContext,
  offset: number,
): BlinkAnswer["action"] {
  if (ctx.role === "student")
    return { label: "Открыть расписание", target: "schedule" };
  return offset === 0
    ? { label: "Открыть журнал", target: "journal" }
    : undefined;
}

/** Пары дня: offset — сколько дней вперёд от сегодня. */
export function dayAnswer(ctx: BlinkContext, offset: number): BlinkAnswer {
  const { you, who } = voice(ctx);
  const date = addDays(ctx.now, offset);
  const day = weekdayIndex(date);
  const lessons =
    day === -1 ? [] : ctx.lessons.filter((l) => l.day === day).sort(bySlot);

  if (!lessons.length) {
    const free =
      day === -1
        ? `${offset <= 2 ? dayName(offset, 0) : "В этот день"} воскресенье — пар нет.`
        : `${whenDay(offset, day)} пар нет.`;
    const next = nearestDay(ctx.lessons, date, { includeToday: false });
    if (!next) return { text: `${free} В расписании пока нет пар.` };
    const nextDay = next.lessons[0].day;
    return {
      text: `${free} Ближайшие — ${onDay(nextDay)}: ${pairsLabel(next.lessons.length)}.`,
      card: {
        kind: "lessons",
        title: dayName(offset + next.daysAhead, nextDay),
        lessons: next.lessons,
        who,
      },
      action: scheduleAction(ctx, offset + next.daysAhead),
    };
  }

  const nowMin = minutesOf(ctx.now);
  const marked = lessons.map((l) => ({
    ...l,
    live: offset === 0 && lessonStatus(l, nowMin) === "live",
  }));
  let text = `${whenDay(offset, day)} ${you} ${pairsLabel(lessons.length)}, первая — в ${start(lessons[0])}.`;
  if (offset === 0) {
    const left = lessons.filter((l) => lessonStatus(l, nowMin) !== "done");
    const live = marked.find((l) => l.live);
    text = !left.length
      ? `Сегодня ${plural(lessons.length, ["была", "были", "было"])} ${pairsLabel(lessons.length)} — на сегодня всё.`
      : live
        ? `Сегодня ${pairsLabel(lessons.length)}. Сейчас идёт ${live.subject}${ctx.role === "teacher" ? ` у ${live.group}` : ""}.`
        : `Сегодня ${pairsLabel(lessons.length)}, ещё впереди — ${left.length}.`;
  }
  return {
    text,
    card: {
      kind: "lessons",
      title: dayName(offset, day),
      lessons: marked,
      who,
    },
    action: scheduleAction(ctx, offset),
  };
}

/** Пары без указания дня: оставшиеся сегодня, иначе ближайший учебный день. */
export function upcomingAnswer(ctx: BlinkContext): BlinkAnswer {
  const today = weekdayIndex(ctx.now);
  const nowMin = minutesOf(ctx.now);
  const left = ctx.lessons.filter(
    (l) => l.day === today && lessonStatus(l, nowMin) !== "done",
  );
  if (left.length) return dayAnswer(ctx, 0);
  const next = nearestDay(ctx.lessons, ctx.now, { includeToday: false });
  if (!next) return { text: "В расписании пока нет пар." };
  return dayAnswer(ctx, next.daysAhead);
}

/** Пары в названный день недели — ближайший такой день, начиная с сегодня. */
export function weekdayAnswer(ctx: BlinkContext, day: number): BlinkAnswer {
  for (let offset = 0; offset < 7; offset++)
    if (weekdayIndex(addDays(ctx.now, offset)) === day)
      return dayAnswer(ctx, offset);
  return upcomingAnswer(ctx);
}

/** Вопрос про день: «завтра», «послезавтра», «в пятницу»; null — дня нет. */
export function dayQuestion(ctx: BlinkContext, w: Words): BlinkAnswer | null {
  if (has(w, COMMON_STEMS.afterTomorrow)) return dayAnswer(ctx, 2);
  if (has(w, COMMON_STEMS.tomorrow)) return dayAnswer(ctx, 1);
  const day = weekday(w);
  if (day !== -1) return weekdayAnswer(ctx, day);
  return null;
}

/** Текущая или следующая пара: текст и карточка (кнопку добавляет роль). */
export function nextLessonAnswer(ctx: BlinkContext): BlinkAnswer {
  const { who } = voice(ctx);
  const next = findNextLesson(ctx.lessons, ctx.now);
  if (!next) return { text: "На этой неделе пар больше нет." };
  const l = next.lesson;
  const at = ctx.role === "teacher" ? ` у ${l.group}` : "";
  const text = next.live
    ? `Сейчас идёт ${l.subject}${at} — до ${slots()[l.slot].end}, кабинет ${l.room}.`
    : next.daysAhead === 0
      ? `Следующая пара — ${l.subject}${at}, в ${start(l)} (через ${duration(toMinutes(start(l)) - minutesOf(ctx.now))}), кабинет ${l.room}.`
      : `Следующая пара — ${l.subject}${at}, ${dayName(next.daysAhead, l.day).toLowerCase()} в ${start(l)}, кабинет ${l.room}.`;
  return {
    text,
    card: {
      kind: "lessons",
      title: next.live ? "Идёт сейчас" : dayName(next.daysAhead, l.day),
      lessons: [{ ...l, live: next.live }],
      who,
    },
  };
}
