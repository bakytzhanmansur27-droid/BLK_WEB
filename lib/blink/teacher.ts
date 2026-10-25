import {
  DAYS,
  findNextLesson,
  formatShortDate,
  isoDate,
  pairsLabel,
  toMinutes,
} from "@/lib/data";
import {
  COMMON_STEMS,
  dayAnswer,
  dayQuestion,
  duration,
  exact,
  has,
  mentions,
  minutesOf,
  nextLessonAnswer,
  plural,
  start,
  upcomingAnswer,
  explains,
  GREETING_MAX_WORDS,
  MODULE_STEMS,
  words,
  type Words,
} from "./shared";
import type {
  BlinkAnswer,
  BlinkGroupStats,
  BlinkHint,
  TeacherBlinkContext as Ctx,
} from "./types";

/**
 * Ответы преподавателю: свои пары и QR, отсутствовавшие на последней паре,
 * работы на проверку, успеваемость своих групп по своим дисциплинам.
 */

export const TEACHER_CHIPS = [
  "Следующая пара",
  "Кто отсутствовал",
  "Работы на проверку",
  "Успеваемость группы",
  "Мои пары сегодня",
];

/** Отстающий — итог/текущий средний ниже этого балла. */
export const BEHIND_SCORE = 60;

const STEMS = {
  absent: [
    "отсутств",
    "пропуст",
    "пропуск",
    "прогул",
    "неявк",
    "келмед",
    "келмег",
    "қатыспа",
    "болмад",
  ],
  review: [
    "провер",
    "работ",
    "сдач",
    "сдал",
    "сдан",
    "решени",
    "тексер",
    "жұмыс",
    "тапсырм",
  ],
  performance: [
    "успеваем",
    "средн",
    "балл",
    "оценк",
    "отста",
    "рейтинг",
    "ведомост",
    "двоечн",
    "неуспев",
    "үлгерім",
    "баға",
    "бағал",
    "ұпай",
    "қалып",
  ],
  qr: ["qr", "кьюар", "куар", "отмет", "белгіле"],
  /** «Мои пары на неделе» — вся неделя, а не ближайший день */
  week: ["недел", "апта"],
};

const OPEN_JOURNAL = { label: "Открыть журнал", target: "journal" } as const;

/** Вопрос не о своих данных — ответит ИИ (unknown → index.ts). */
const UNKNOWN: BlinkAnswer = {
  text: "Пока я умею отвечать про пары, посещаемость, проверку работ и успеваемость. Скоро научусь большему",
  suggestions: TEACHER_CHIPS,
  unknown: true,
};

/**
 * Пары на неделе: сколько всего, у скольких групп и по дням — подробно на
 * экране «Расписание» (кнопка; в полной версии — вкладка /teacher#schedule).
 */
function weekAnswer(ctx: Ctx): BlinkAnswer {
  if (!ctx.lessons.length) return { text: "В расписании пока нет ваших пар." };
  const groups = new Set(ctx.lessons.map((l) => l.group)).size;
  const byDay = DAYS.flatMap((d, i) => {
    const n = ctx.lessons.filter((l) => l.day === i).length;
    return n ? [`${d.short} — ${n}`] : [];
  });
  return {
    text: `На неделе у вас ${pairsLabel(ctx.lessons.length)} у ${groups} ${plural(groups, ["группы", "групп", "групп"])}: ${byDay.join(", ")}.`,
    action: { label: "Открыть расписание", target: "schedule" },
  };
}

function testsAnswer(ctx: Ctx): BlinkAnswer {
  const action = { label: "Открыть тесты", target: "tests" } as const;
  if (!ctx.tests.length)
    return {
      text: "Активных тестов нет. Результаты прошлых — во вкладке «Тесты».",
      action,
    };
  const list = ctx.tests
    .map((t) => `«${t.title}» — ${t.group}, сдали ${t.submitted} из ${t.total}`)
    .join("; ");
  return {
    text: `Идёт ${ctx.tests.length} ${plural(ctx.tests.length, ["тест", "теста", "тестов"])}: ${list}.`,
    action,
  };
}

/** «Кто не был / не пришёл» — двумя словами. */
const notCame = (w: Words) =>
  exact(w, ["не"]) && has(w, ["был", "пришл", "пришел", "явил"]);

/**
 * Группа упомянута: весь код («CS-2401», «ИС 2-23 (каз)») или его
 * характерная часть с цифрами («2401», «23», «22к»). Одна цифра
 * («2» из «ИС 2-23») — не признак: «2 пара», «на 2 курсе».
 */
function mentionsGroup(w: Words, group: string) {
  const parts = words(group);
  return (
    parts.every((p) => w.includes(p)) ||
    parts.some((p) => /\d/.test(p) && p.length > 1 && w.includes(p))
  );
}

function nextAnswer(ctx: Ctx): BlinkAnswer {
  const answer = nextLessonAnswer(ctx);
  return answer.card
    ? { ...answer, action: { label: "Открыть QR", target: "qr" } }
    : answer;
}

function absentAnswer(ctx: Ctx): BlinkAnswer {
  const past = ctx.lastLesson;
  if (!past) return { text: "Прошедших пар пока нет." };
  const l = past.lesson;
  const when =
    past.iso === isoDate(ctx.now) ? "сегодня" : formatShortDate(past.iso);
  const title = `${l.subject} · ${l.group} · ${when}, ${start(l)}`;
  if (!past.marked)
    return {
      text: `Прошлая пара (${l.subject}, ${l.group}) ещё не отмечена в журнале.`,
      action: OPEN_JOURNAL,
    };
  if (!past.absent.length)
    return {
      text: `На прошлой паре (${l.subject}, ${l.group}) были все.`,
      action: OPEN_JOURNAL,
    };
  const n = past.absent.length;
  return {
    text: `На прошлой паре ${plural(n, ["отсутствовал", "отсутствовали", "отсутствовали"])} ${n} ${plural(n, ["студент", "студента", "студентов"])}.`,
    card: { kind: "absent", title, students: past.absent },
    action: OPEN_JOURNAL,
  };
}

function reviewAnswer(ctx: Ctx, w: Words): BlinkAnswer {
  const groups = [...new Set(ctx.toReview.map((s) => s.group))].filter((g) =>
    mentionsGroup(w, g),
  );
  const list = groups.length
    ? ctx.toReview.filter((s) => groups.includes(s.group))
    : ctx.toReview;
  const action = { label: "Проверить", target: "review" } as const;
  if (!list.length) return { text: "Новых сдач нет — всё проверено.", action };
  const n = list.length;
  const late = list.filter((s) => s.late).length;
  return {
    text: `${n} ${plural(n, ["работа ждёт", "работы ждут", "работ ждут"])} проверки${late ? `, из них после срока — ${late}` : ""}.`,
    card: { kind: "submissions", items: list.slice(0, 5) },
    action,
  };
}

const behind = (g: BlinkGroupStats) =>
  g.students.filter((s) => s.score !== null && s.score < BEHIND_SCORE);

function performanceAnswer(ctx: Ctx, w: Words): BlinkAnswer {
  if (!ctx.groups.length) return { text: "У вас пока нет групп в расписании." };
  const byGroup = ctx.groups.filter((g) => mentionsGroup(w, g.group));
  const bySubject = (byGroup.length ? byGroup : ctx.groups).filter((g) =>
    mentions(w, g.subject),
  );
  const items = bySubject.length
    ? bySubject
    : byGroup.length
      ? byGroup
      : ctx.groups;

  let text: string;
  if (items.length === 1) {
    const g = items[0];
    const late = behind(g);
    text =
      g.average === null
        ? `${g.group} · ${g.subject}: баллов пока нет.`
        : `${g.group} · ${g.subject}: средний балл ${g.average}. ${
            late.length
              ? `Отстают (ниже ${BEHIND_SCORE}): ${late.length}.`
              : "Отстающих нет."
          }`;
  } else {
    const total = items.reduce((a, g) => a + behind(g).length, 0);
    text = `Средний балл по вашим группам. ${
      total
        ? `Всего отстают (ниже ${BEHIND_SCORE}): ${total}.`
        : "Отстающих нет."
    }`;
  }
  return {
    text,
    card: { kind: "groups", items, behindBelow: BEHIND_SCORE },
    action: { label: "Открыть ведомость", target: "gradebook" },
  };
}

/**
 * Свои модули: сколько, скрытые, работы на проверке; группа или дисциплина
 * в вопросе сужают список. Ведутся в полной версии (/teacher#assignments).
 */
function modulesAnswer(ctx: Ctx, w: Words): BlinkAnswer {
  const action = {
    label: "Модули — в полной версии",
    target: "modules",
  } as const;
  const byGroup = ctx.modules.filter((m) => mentionsGroup(w, m.group));
  const base = byGroup.length ? byGroup : ctx.modules;
  const bySubject = base.filter((m) => mentions(w, m.subject));
  const list = bySubject.length ? bySubject : base;
  if (!list.length)
    return {
      text: "Модулей пока нет — их создают во вкладке «Модули» полной версии.",
      action,
    };
  const n = list.length;
  const hidden = list.filter((m) => m.hidden).length;
  const pending = list.reduce((a, m) => a + m.pending, 0);
  const parts = [
    `У вас ${n} ${plural(n, ["модуль", "модуля", "модулей"])}${hidden ? `, скрыто от студентов — ${hidden}` : ""}.`,
  ];
  if (pending)
    parts.push(
      `Ждут проверки: ${pending} ${plural(pending, ["работа", "работы", "работ"])}.`,
    );
  return {
    text: parts.join(" "),
    card: { kind: "modules", items: list.slice(0, 6), who: "teacher" },
    action,
  };
}

export function teacherAnswer(question: string, ctx: Ctx): BlinkAnswer {
  const w = words(question);

  // «Объясни», «как подготовить» — к ИИ, даже с дисциплиной или группой
  if (explains(w)) return UNKNOWN;
  if (has(w, STEMS.absent) || notCame(w)) return absentAnswer(ctx);
  if (has(w, COMMON_STEMS.tests)) return testsAnswer(ctx);
  if (has(w, MODULE_STEMS)) return modulesAnswer(ctx, w);
  if (has(w, STEMS.review)) return reviewAnswer(ctx, w);
  if (has(w, STEMS.performance)) return performanceAnswer(ctx, w);

  const day = dayQuestion(ctx, w);
  if (day) return day;
  // «Пары / расписание на неделе» — сводка; просто «неделя» («нагрузка на
  // неделю») — вопрос к ИИ
  if (has(w, STEMS.week) && has(w, COMMON_STEMS.schedule))
    return weekAnswer(ctx);
  if (has(w, COMMON_STEMS.next) || has(w, STEMS.qr)) return nextAnswer(ctx);
  if (has(w, COMMON_STEMS.today)) return dayAnswer(ctx, 0);
  if (has(w, COMMON_STEMS.schedule) || has(w, COMMON_STEMS.where))
    return upcomingAnswer(ctx);
  // Группа без темы — успеваемость по ней; название дисциплины само по
  // себе — не вопрос о данных, а тема для ИИ
  if (ctx.groups.some((g) => mentionsGroup(w, g.group)))
    return performanceAnswer(ctx, w);

  if (has(w, COMMON_STEMS.thanks))
    return { text: "Всегда пожалуйста! Обращайтесь." };
  if (
    w.length <= GREETING_MAX_WORDS &&
    (has(w, COMMON_STEMS.greet) || has(w, COMMON_STEMS.help))
  )
    return {
      text: `Здравствуйте, ${ctx.name}! Подскажу пары, посещаемость, работы на проверку и успеваемость групп. Выберите вопрос или напишите свой.`,
      suggestions: TEACHER_CHIPS,
    };
  return UNKNOWN;
}

/** До пары — подсказка про QR, если до начала не больше часа. */
const QR_HINT_BEFORE_MIN = 60;

/**
 * Подсказка до первого сообщения: идущая или скорая пара (открыть QR),
 * работы на проверку, отсутствовавшие на прошлой паре, пары сегодня.
 */
export function teacherHint(ctx: Ctx): BlinkHint | null {
  const next = findNextLesson(ctx.lessons, ctx.now);
  const today = next?.daysAhead === 0 ? next : null;
  const left = today
    ? toMinutes(start(today.lesson)) - minutesOf(ctx.now)
    : null;
  if (today?.live)
    return {
      text: `Идёт пара у ${today.lesson.group} — открыть QR?`,
      question: "Следующая пара",
    };
  if (today && left !== null && left <= QR_HINT_BEFORE_MIN)
    return {
      text: `Через ${duration(left)} пара у ${today.lesson.group} — открыть QR?`,
      question: "Следующая пара",
    };

  const n = ctx.toReview.length;
  if (n)
    return {
      text: `${n} ${plural(n, ["работа ждёт", "работы ждут", "работ ждут"])} проверки`,
      question: "Работы на проверку",
    };

  const absent = ctx.lastLesson?.absent.length ?? 0;
  if (absent)
    return {
      text: `На прошлой паре отсутствовали: ${absent} — показать?`,
      question: "Кто отсутствовал",
    };

  if (today) {
    const count = ctx.lessons.filter((l) => l.day === today.lesson.day).length;
    return {
      text: `Сегодня у вас ${pairsLabel(count)}, следующая — в ${start(today.lesson)}`,
      question: "Мои пары сегодня",
    };
  }
  return null;
}
