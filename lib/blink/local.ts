import {
  addDays,
  DAYS,
  findNextLesson,
  LATE_AFTER_MIN,
  lessonStatus,
  nearestDay,
  pairsLabel,
  passScore,
  slots,
  toMinutes,
  weekdayIndex,
  type LessonView,
  type SubjectResult,
} from "@/lib/data";
import type {
  BlinkAnswer,
  BlinkContext,
  BlinkDeadline,
  BlinkEngine,
  BlinkHint,
} from "./types";

/**
 * Blink без ИИ: тема вопроса — по ключевым словам (рус/каз), ответ —
 * из данных студента теми же селекторами, что и экраны мобилки.
 */

/** Быстрые вопросы — чипы на экране. Каждый распознаётся detect(). */
export const BLINK_CHIPS = [
  "Пары завтра",
  "Мои оценки",
  "Дедлайны",
  "Я опаздываю",
  "Следующая пара",
];

const UNKNOWN_TEXT =
  "Пока я умею отвечать про расписание, оценки и дедлайны. Скоро научусь большему";

// ─── Распознавание ──────────────────────────────────────────────────────────

/** Слово вопроса начинается с одной из основ. */
const STEMS = {
  late: ["опазд", "опозд", "задерж", "кешіг", "кешік", "кешіп", "кешiг"],
  deadlines: [
    "дедлайн",
    "задани",
    "задан",
    "сдать",
    "сдач",
    "сдава",
    "домашк",
    "срок",
    "тапсырм",
    "мерзім",
  ],
  grades: [
    "оценк",
    "оценок",
    "балл",
    "gpa",
    "гпа",
    "успеваем",
    "экзамен",
    "итог",
    "рейтинг",
    "баға",
    "бағал",
    "ұпай",
    "емтихан",
  ],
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
  today: ["сегодня", "бүгін", "бугин"],
  tomorrow: ["завтра", "ертең", "ертен"],
  afterTomorrow: ["послезавтра", "бүрсігүні", "арғы күні"],
  thanks: ["спасиб", "спс", "благодар", "рахмет", "рақмет"],
  greet: ["привет", "здравств", "салем", "сәлем", "хай", "hello", "hi"],
  help: ["умеешь", "помоги", "помощь", "көмек", "кто"],
};

/** Короткие слова — только целиком */
const EXACT = { deadlines: ["дз"], grades: ["рк", "рк1", "рк2"] };

/** Дни недели: индекс как в DAYS (0 = Пн). */
const WEEKDAY_STEMS = [
  ["понедельн", "дүйсенбі"],
  ["вторник", "сейсенбі"],
  ["сред", "сәрсенбі"],
  ["четверг", "бейсенбі"],
  ["пятниц", "жұма"],
  ["суббот", "сенбі"],
];

function words(text: string) {
  return text
    .toLowerCase()
    .replace(/ё/g, "е")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

type Words = string[];

const has = (w: Words, stems: string[]) =>
  w.some((t) => stems.some((s) => t.startsWith(s)));

function weekday(w: Words) {
  return WEEKDAY_STEMS.findIndex((stems) => has(w, stems));
}

/** Предметы, упомянутые в вопросе: по основе слов названия (≥ 5 букв). */
function mentionedSubjects(w: Words, results: SubjectResult[]) {
  return results.filter((r) =>
    words(r.subject)
      .filter((x) => x.length >= 5)
      .some((x) => has(w, [x.slice(0, 5)])),
  );
}

// ─── Время и слова ──────────────────────────────────────────────────────────

function plural(n: number, [one, few, many]: [string, string, string]) {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** «7 мин», «1 ч 20 мин» */
function duration(min: number) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} мин`;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

/** Минуты от полуночи — как lessonStatus() / findNextLesson(). */
const minutesOf = (now: Date) => now.getHours() * 60 + now.getMinutes();

function dayName(daysAhead: number, day: number) {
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

/** «Кабинет 402, Ахметова Г. Р.» — без двойной точки после инициалов */
function where(l: LessonView) {
  const text = `Кабинет ${l.room}, ${l.teacher}`;
  return text.endsWith(".") ? text : `${text}.`;
}

const start = (l: LessonView) => slots()[l.slot].start;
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

// ─── Ответы ─────────────────────────────────────────────────────────────────

const OPEN_SCHEDULE = {
  label: "Открыть расписание",
  target: "schedule",
} as const;

/** Пары дня: offset — сколько дней вперёд от сегодня. */
function dayAnswer(ctx: BlinkContext, offset: number): BlinkAnswer {
  const date = addDays(ctx.now, offset);
  const day = weekdayIndex(date);
  const label = day === -1 ? "" : dayName(offset, day);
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
      },
      action: OPEN_SCHEDULE,
    };
  }

  const nowMin = minutesOf(ctx.now);
  const marked = lessons.map((l) => ({
    ...l,
    live: offset === 0 && lessonStatus(l, nowMin) === "live",
  }));
  let text = `${whenDay(offset, day)} у тебя ${pairsLabel(lessons.length)}, первая — в ${start(lessons[0])}.`;
  if (offset === 0) {
    const left = lessons.filter((l) => lessonStatus(l, nowMin) !== "done");
    const live = marked.find((l) => l.live);
    text = !left.length
      ? `Сегодня было ${pairsLabel(lessons.length)} — на сегодня всё.`
      : live
        ? `Сегодня ${pairsLabel(lessons.length)}. Сейчас идёт ${live.subject}.`
        : `Сегодня ${pairsLabel(lessons.length)}, ещё впереди — ${left.length}.`;
  }
  return {
    text,
    card: { kind: "lessons", title: label, lessons: marked },
    action: OPEN_SCHEDULE,
  };
}

/** Пары без указания дня: оставшиеся сегодня, иначе ближайший учебный день. */
function upcomingAnswer(ctx: BlinkContext): BlinkAnswer {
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
function weekdayAnswer(ctx: BlinkContext, day: number): BlinkAnswer {
  for (let offset = 0; offset < 7; offset++)
    if (weekdayIndex(addDays(ctx.now, offset)) === day)
      return dayAnswer(ctx, offset);
  return upcomingAnswer(ctx);
}

function nextAnswer(ctx: BlinkContext): BlinkAnswer {
  const next = findNextLesson(ctx.lessons, ctx.now);
  if (!next) return { text: "На этой неделе пар больше нет." };
  const l = next.lesson;
  const text = next.live
    ? `Сейчас идёт ${l.subject} — до ${slots()[l.slot].end}.`
    : next.daysAhead === 0
      ? `Следующая пара — ${l.subject}, в ${start(l)} (через ${duration(toMinutes(start(l)) - minutesOf(ctx.now))}).`
      : `Следующая пара — ${l.subject}, ${dayName(next.daysAhead, l.day).toLowerCase()} в ${start(l)}.`;
  return {
    text,
    card: {
      kind: "lessons",
      title: next.live ? "Идёт сейчас" : dayName(next.daysAhead, l.day),
      lessons: [{ ...l, live: next.live }],
    },
    action: OPEN_SCHEDULE,
  };
}

function lateAnswer(ctx: BlinkContext): BlinkAnswer {
  const next = findNextLesson(ctx.lessons, ctx.now);
  if (!next || next.daysAhead > 0) {
    const base = "Сегодня пар больше нет — опоздать некуда.";
    if (!next) return { text: base };
    return {
      text: `${base} Следующая — ${next.lesson.subject}, ${dayName(next.daysAhead, next.lesson.day).toLowerCase()} в ${start(next.lesson)}.`,
      card: {
        kind: "lessons",
        title: dayName(next.daysAhead, next.lesson.day),
        lessons: [next.lesson],
      },
      action: OPEN_SCHEDULE,
    };
  }
  const l = next.lesson;
  const minutes = minutesOf(ctx.now) - toMinutes(start(l));

  const text =
    minutes < 0
      ? `Пара ещё не началась: ${l.subject} в ${start(l)}, через ${duration(-minutes)}. ${where(l)}`
      : minutes <= LATE_AFTER_MIN
        ? `Идёт ${l.subject}, прошло ${duration(minutes)}. Ещё ${duration(Math.max(1, LATE_AFTER_MIN - minutes))} отметка будет без опоздания. ${where(l)}`
        : `Идёт ${l.subject}, прошло ${duration(minutes)} — отметка уже будет «опоздал». ${where(l)}`;
  return {
    text,
    card: { kind: "late", lesson: l, minutes, lateAfter: LATE_AFTER_MIN },
  };
}

function gradesAnswer(ctx: BlinkContext, w: Words): BlinkAnswer {
  if (!ctx.results.length)
    return { text: "В расписании группы пока нет дисциплин." };
  const asked = mentionedSubjects(w, ctx.results);
  const results = asked.length ? asked : ctx.results;
  const score = (r: SubjectResult) => r.final ?? r.current;
  const weak = results.filter((r) => {
    const s = score(r);
    return s !== null && s < passScore();
  });

  const parts: string[] = [];
  if (asked.length === 1) {
    const r = asked[0];
    parts.push(
      r.final !== null
        ? `${r.subject}: итог ${r.final}.`
        : r.current !== null
          ? `${r.subject}: текущий средний ${r.current}.`
          : `${r.subject}: баллов пока нет.`,
    );
  } else
    parts.push(
      ctx.gpa === null
        ? "Текущие баллы по предметам. GPA появится после первой итоговой оценки."
        : `Твой GPA — ${ctx.gpa.toFixed(2)}. Вот баллы по предметам.`,
    );
  if (weak.length && asked.length !== 1)
    parts.push(
      `Стоит подтянуть: ${weak.map((r) => r.subject).join(", ")} — ниже ${passScore()}.`,
    );

  return {
    text: parts.join(" "),
    card: { kind: "grades", results },
    action: { label: "Открыть оценки", target: "grades" },
  };
}

function deadlinesAnswer(ctx: BlinkContext, w: Words): BlinkAnswer {
  const subjects = mentionedSubjects(w, ctx.results).map((r) => r.subject);
  const list = subjects.length
    ? ctx.deadlines.filter((d) => subjects.includes(d.subject))
    : ctx.deadlines;
  if (!list.length)
    return {
      text: subjects.length
        ? `По предмету «${subjects[0]}» несданных заданий нет.`
        : "Несданных заданий нет — всё сдано.",
      action: { label: "Открыть в Учёбе", target: "study" },
    };

  const overdue = list.filter((d) => d.overdue).length;
  const first = list.find((d) => !d.overdue);
  const parts = [
    `Ждут сдачи: ${list.length} ${plural(list.length, ["задание", "задания", "заданий"])}.`,
  ];
  if (overdue) parts.push(`Просрочено: ${overdue}.`);
  if (first) parts.push(`Ближайший срок — «${first.title}», ${first.left}.`);
  return {
    text: parts.join(" "),
    card: { kind: "deadlines", items: list.slice(0, 5) },
    action: { label: "Открыть в Учёбе", target: "study" },
  };
}

/** Ответ на вопрос — без сети, по данным студента. */
export function localAnswer(question: string, ctx: BlinkContext): BlinkAnswer {
  const w = words(question);
  const exact = (list: string[]) => w.some((t) => list.includes(t));

  if (has(w, STEMS.late)) return lateAnswer(ctx);
  if (has(w, STEMS.deadlines) || exact(EXACT.deadlines))
    return deadlinesAnswer(ctx, w);
  if (has(w, STEMS.grades) || exact(EXACT.grades)) return gradesAnswer(ctx, w);

  const day = weekday(w);
  // «послезавтра» раньше «завтра»: оба начинаются по-разному, но слово одно
  if (has(w, STEMS.afterTomorrow)) return dayAnswer(ctx, 2);
  if (has(w, STEMS.tomorrow)) return dayAnswer(ctx, 1);
  if (day !== -1) return weekdayAnswer(ctx, day);
  if (has(w, STEMS.next)) return nextAnswer(ctx);
  if (has(w, STEMS.today)) return dayAnswer(ctx, 0);
  if (has(w, STEMS.schedule)) return upcomingAnswer(ctx);
  // Предмет без темы — покажем баллы по нему
  if (mentionedSubjects(w, ctx.results).length) return gradesAnswer(ctx, w);

  if (has(w, STEMS.thanks))
    return { text: "Всегда пожалуйста! Спрашивай ещё." };
  if (has(w, STEMS.greet) || has(w, STEMS.help))
    return {
      text: `Привет, ${ctx.name}! Я подскажу расписание, оценки и дедлайны. Выбери вопрос или напиши свой.`,
      suggestions: BLINK_CHIPS,
    };
  return { text: UNKNOWN_TEXT, suggestions: BLINK_CHIPS };
}

/**
 * Подсказка до первого сообщения: срочный дедлайн (≤ 3 дней), оставшиеся
 * пары сегодня, затем пары завтра. null — подсказать нечего.
 */
export function contextHint(ctx: BlinkContext): BlinkHint | null {
  const urgent: BlinkDeadline | undefined = ctx.deadlines[0];
  if (urgent?.overdue)
    return {
      text: `Есть просроченное задание по предмету «${urgent.subject}» — показать?`,
      question: "Дедлайны",
    };
  if (urgent) {
    const days = Math.floor(
      (Date.parse(urgent.deadlineAt) - ctx.now.getTime()) / 86_400_000,
    );
    if (days < 1)
      return {
        text: `Меньше суток до дедлайна по предмету «${urgent.subject}»`,
        question: "Дедлайны",
      };
    if (days <= 3)
      return {
        text: `Через ${days} ${plural(days, ["день", "дня", "дней"])} дедлайн по предмету «${urgent.subject}»`,
        question: "Дедлайны",
      };
  }

  const next = findNextLesson(ctx.lessons, ctx.now);
  if (next?.daysAhead === 0)
    return {
      text: next.live
        ? `Сейчас идёт ${next.lesson.subject}, кабинет ${next.lesson.room}`
        : `Следующая пара — ${next.lesson.subject} в ${start(next.lesson)}`,
      question: "Следующая пара",
    };
  const tomorrow = weekdayIndex(addDays(ctx.now, 1));
  const count = ctx.lessons.filter((l) => l.day === tomorrow).length;
  if (tomorrow !== -1 && count)
    return {
      text: `Завтра у тебя ${pairsLabel(count)} — показать?`,
      question: "Пары завтра",
    };
  return null;
}

/** Локальный движок — тот же интерфейс, что будет у ИИ-API. */
export const localEngine: BlinkEngine = async (question, context) =>
  localAnswer(question, context);
