import {
  addDays,
  attendancePercent,
  findNextLesson,
  LATE_AFTER_MIN,
  pairsLabel,
  passScore,
  toMinutes,
  weekdayIndex,
  type SubjectResult,
} from "@/lib/data";
import {
  COMMON_STEMS,
  dayName,
  dayQuestion,
  duration,
  exact,
  has,
  mentions,
  minutesOf,
  nextLessonAnswer,
  plural,
  sentence,
  start,
  upcomingAnswer,
  dayAnswer,
  asksForHelp,
  explains,
  GREETING_MAX_WORDS,
  MODULE_STEMS,
  words,
  type Words,
} from "./shared";
import { CONTINUE_TEST } from "./ai";
import { detectLanguage, testText } from "./refusals";
import type {
  BlinkAnswer,
  BlinkDeadline,
  BlinkHint,
  StudentBlinkContext as Ctx,
} from "./types";

/** Ответы студенту: расписание, «я опаздываю», оценки, дедлайны. */

export const STUDENT_CHIPS = [
  "Пары завтра",
  "Мои оценки",
  "Дедлайны",
  "Я опаздываю",
  "Следующая пара",
];

const STEMS = {
  late: ["опазд", "опозд", "задерж", "кешіг", "кешік", "кешіп"],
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
};
const EXACT = { deadlines: ["дз"], grades: ["рк", "рк1", "рк2"] };
/** Экзамены, зачёты, ИГА, сессия — расписание экзаменов (не оценки). */
const EXAM_STEMS = ["экзамен", "емтихан", "сесси", "зачет", "сынақ", "сынак"];
const EXAM_EXACT = ["ига", "гиа"];
/** С этими словами «экзамен» — про оценку (РК1, РК2, экзамен в ведомости). */
const EXAM_GRADE_WORDS = ["оценк", "оценок", "получ", "набрал", "балл", "итог", "баға", "бағал", "ұпай", "gpa", "гпа", "рейтинг"];
const ATTENDANCE = [
  "посещ",
  "пропуск",
  "пропуст",
  "прогул",
  "отметк",
  "қатыс",
  "келмеге",
];

/** Вопрос не о своих данных — ответит ИИ (unknown → index.ts). */
const UNKNOWN: BlinkAnswer = {
  text: "Пока я умею отвечать про расписание, оценки и дедлайны. Скоро научусь большему",
  suggestions: STUDENT_CHIPS,
  unknown: true,
};

const MY_TESTS = { label: "Мои тесты", target: "tests" } as const;
const MY_TESTS_SHOWN = 3;
/** «Мои тесты», «результаты тестов», «пройденные», «тесттерім» — вместе со словом о тесте. */
const MY_TESTS_STEMS = [
  "мои",
  "моих",
  "мой",
  "результат",
  "пройден",
  "сданн",
  "прошл",
  "нәтиже",
];
const MY_TESTS_KK = ["тесттерім", "тестілерім"];

const OPEN_SCHEDULE = {
  label: "Открыть расписание",
  target: "schedule",
} as const;

const mentionedSubjects = (w: Words, results: SubjectResult[]) =>
  results.filter((r) => mentions(w, r.subject));

function lateAnswer(ctx: Ctx): BlinkAnswer {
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
        who: "teacher",
      },
      action: OPEN_SCHEDULE,
    };
  }
  const l = next.lesson;
  const minutes = minutesOf(ctx.now) - toMinutes(start(l));
  const where = sentence(`Кабинет ${l.room}, ${l.teacher}`);
  const text =
    minutes < 0
      ? `Пара ещё не началась: ${l.subject} в ${start(l)}, через ${duration(-minutes)}. ${where}`
      : minutes <= LATE_AFTER_MIN
        ? `Идёт ${l.subject}, прошло ${duration(minutes)}. Ещё ${duration(Math.max(1, LATE_AFTER_MIN - minutes))} отметка будет без опоздания. ${where}`
        : `Идёт ${l.subject}, прошло ${duration(minutes)} — отметка уже будет «опоздал». ${where}`;
  return {
    text,
    card: { kind: "late", lesson: l, minutes, lateAfter: LATE_AFTER_MIN },
  };
}

function gradesAnswer(ctx: Ctx, w: Words): BlinkAnswer {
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

/** Попытка теста начата, не сдана и время не вышло. */
const testRunning = (ctx: Ctx) =>
  !!ctx.test &&
  ctx.test.score === null &&
  (ctx.test.attempt?.minutesLeft ?? 0) > 0;

function attendanceAnswer(ctx: Ctx, w: Words): BlinkAnswer {
  const asked = mentionedSubjects(w, ctx.results);
  const list = asked.length ? asked : ctx.results;
  const attended = list.reduce((a, r) => a + r.attended, 0);
  const total = list.reduce((a, r) => a + r.total, 0);
  const head = asked.length === 1 ? `${asked[0].subject}: ` : "Посещаемость: ";
  if (!total) return { text: `${head}отметок пока нет.` };
  const missed = total - attended;
  return {
    text: `${head}${attendancePercent(attended, total)}% — был на ${attended} из ${total} ${plural(total, ["пары", "пар", "пар"])}, ${missed ? `пропусков: ${missed}` : "без пропусков"}.`,
  };
}

function testAnswer(ctx: Ctx): BlinkAnswer {
  const t = ctx.test;
  if (!t) return { text: "Активных тестов сейчас нет." };
  const name = `«${t.title}» (${t.subject})`;
  if (t.score === null && t.attempt)
    return {
      text:
        t.attempt.minutesLeft > 0
          ? `Тест ${name} идёт · осталось ${t.attempt.minutesLeft} мин.`
          : `Время теста ${name} вышло — открой его, и ответы сдадутся автоматически.`,
      action: CONTINUE_TEST,
    };
  if (t.score === null)
    return {
      text: `Открыт тест ${name}: ${t.minutes} мин. Начать можно на Главной.`,
      action: { label: "Открыть тест", target: "home" },
    };
  return {
    text: t.finished
      ? `Тест ${name}: ${t.score}/100. Разбор — в «Мои тесты».`
      : `Тест ${name} сдан: ${t.score}/100. Разбор откроется в «Мои тесты», когда преподаватель завершит тест.`,
    action: MY_TESTS,
  };
}

/** «Мои тесты», «результаты тестов»: последние сданные тесты с баллом. */
function myTestsAnswer(ctx: Ctx): BlinkAnswer {
  // Во время теста — как на любой вопрос о тесте, без результатов прошлых
  if (testRunning(ctx)) return testAnswer(ctx);
  const list = ctx.passedTests.slice(0, MY_TESTS_SHOWN);
  if (!list.length) return { text: "Сданных тестов пока нет." };
  const items = list.map(
    (t) =>
      `«${t.title}»${t.subject ? ` (${t.subject})` : ""} — ${t.score}/100, верно ${t.correct} из ${t.total}`,
  );
  return {
    text: `${list.length === 1 ? "Сданный тест" : "Последние тесты"}: ${items.join("; ")}. Разбор — в «Мои тесты».`,
    action: MY_TESTS,
  };
}

function deadlinesAnswer(ctx: Ctx, w: Words): BlinkAnswer {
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
  if (first)
    parts.push(
      `Ближайший срок — «${first.title}»${first.module ? ` (${first.module})` : ""}, ${first.left}.`,
    );
  return {
    text: parts.join(" "),
    card: { kind: "deadlines", items: list.slice(0, 5) },
    action: { label: "Открыть в Учёбе", target: "study" },
  };
}

/** Модули предметов: что внутри и сколько не сдано (только нескрытые). */
function modulesAnswer(ctx: Ctx, w: Words): BlinkAnswer {
  const subjects = mentionedSubjects(w, ctx.results).map((r) => r.subject);
  const list = subjects.length
    ? ctx.modules.filter((m) => subjects.includes(m.subject))
    : ctx.modules;
  const study = { label: "Открыть в Учёбе", target: "study" } as const;
  if (!list.length)
    return {
      text: subjects.length
        ? `По предмету «${subjects[0]}» модулей пока нет.`
        : "Преподаватели ещё не добавили модули.",
      action: study,
    };
  const count = `${list.length} ${plural(list.length, ["модуль", "модуля", "модулей"])}`;
  const pending = list.reduce((n, m) => n + m.pending, 0);
  const parts = [
    subjects.length === 1
      ? `${subjects[0]}: ${count}.`
      : `${count} по ${new Set(list.map((m) => m.subject)).size} ${plural(new Set(list.map((m) => m.subject)).size, ["предмету", "предметам", "предметам"])}.`,
  ];
  if (pending) parts.push(`Несданных заданий в них: ${pending}.`);
  return {
    text: parts.join(" "),
    card: { kind: "modules", items: list.slice(0, 6), who: "student" },
    action: study,
  };
}

export function studentAnswer(question: string, ctx: Ctx): BlinkAnswer {
  const w = words(question);

  // Тест идёт — ни подсказок, ни объяснений (R5, без ИИ); данные — как обычно
  if (testRunning(ctx) && (asksForHelp(w) || explains(w)))
    return {
      text: testText(
        detectLanguage(question, "ru"),
        ctx.test!.attempt!.minutesLeft,
      ),
      action: CONTINUE_TEST,
    };
  // «Объясни», «как подготовиться» — к ИИ, даже с дисциплиной или «экзаменом»
  if (explains(w)) return UNKNOWN;
  if (has(w, STEMS.late)) return lateAnswer(ctx);
  if (has(w, STEMS.deadlines) || exact(w, EXACT.deadlines))
    return deadlinesAnswer(ctx, w);
  if (
    has(w, MY_TESTS_KK) ||
    (has(w, COMMON_STEMS.tests) && has(w, MY_TESTS_STEMS))
  )
    return myTestsAnswer(ctx);
  if (has(w, COMMON_STEMS.tests)) return testAnswer(ctx);
  // Экзамены и сессия (расписание экзаменов, подготовка, «спроси меня») —
  // к ИИ с блоком «Экзамены»; «оценка за экзамен» — по-прежнему оценки
  if (
    (has(w, EXAM_STEMS) || exact(w, EXAM_EXACT)) &&
    !has(w, EXAM_GRADE_WORDS) &&
    !exact(w, EXACT.grades)
  )
    return UNKNOWN;
  if (has(w, STEMS.grades) || exact(w, EXACT.grades))
    return gradesAnswer(ctx, w);
  if (has(w, ATTENDANCE)) return attendanceAnswer(ctx, w);
  if (has(w, MODULE_STEMS)) return modulesAnswer(ctx, w);

  const day = dayQuestion(ctx, w);
  if (day) return day;
  if (has(w, COMMON_STEMS.next))
    return { ...nextLessonAnswer(ctx), action: OPEN_SCHEDULE };
  if (has(w, COMMON_STEMS.today)) return dayAnswer(ctx, 0);
  if (has(w, COMMON_STEMS.schedule) || has(w, COMMON_STEMS.where))
    return upcomingAnswer(ctx);
  // Название дисциплины само по себе — не вопрос о данных, а тема для ИИ

  if (has(w, COMMON_STEMS.thanks))
    return { text: "Всегда пожалуйста! Спрашивай ещё." };
  if (
    w.length <= GREETING_MAX_WORDS &&
    (has(w, COMMON_STEMS.greet) || has(w, COMMON_STEMS.help))
  )
    return {
      text: `Привет, ${ctx.name}! Я подскажу расписание, оценки и дедлайны. Выбери вопрос или напиши свой.`,
      suggestions: STUDENT_CHIPS,
    };
  return UNKNOWN;
}

/**
 * Подсказка до первого сообщения: срочный дедлайн (≤ 3 дней), оставшиеся
 * пары сегодня, затем пары завтра. null — подсказать нечего.
 */
export function studentHint(ctx: Ctx): BlinkHint | null {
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
