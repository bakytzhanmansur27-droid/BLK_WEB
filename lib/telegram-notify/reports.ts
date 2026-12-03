/**
 * Утренняя и недельная сводки: данные — RPC telegram_platform_stats /
 * telegram_pilot_stats (миграция 20261202120100_telegram_reports), здесь —
 * только текст. Чистые функции: проверки — scripts/telegram-duty.test.ts.
 */
import { escapeHtml, num, pct } from "./format";
import { daysWord, percent, shortDate, trend } from "./rules";

export type InstitutionStats = {
  name: string;
  students: number;
  teachers: number;
  admins: number;
  logins: number;
  qr: number;
  tests: number;
  blink: number;
  blink_errors: number;
  top_groups: { group: string; n: number }[];
};

export type PlatformStats = {
  institutions: InstitutionStats[];
  server_errors: { route: string; n: number }[];
};

export type PilotStats = {
  groups: number;
  students: number;
  invited: number;
  signed_in: number;
  active: number;
  returning: number;
  qr_lessons: number;
  qr_students: number;
  qr_marks: number;
  present_marks: number;
  tests: number;
  prep_students: number;
  practice: number;
  blink_students: number;
  blink_requests: number;
  blink_calls: number;
  blink_errors: number;
  teachers: number;
  teachers_active: number;
  lessons_marked: number;
};

/** Учреждения без единого действия за период в сводку не попадают. */
const hasActivity = (i: InstitutionStats) =>
  i.students + i.teachers + i.admins + i.logins + i.qr + i.tests + i.blink > 0;

/** Сумма по учреждениям; топ групп — общий (с учреждением, если их несколько). */
export function platformTotals(stats: PlatformStats) {
  const list = stats.institutions;
  const sum = (k: keyof Omit<InstitutionStats, "name" | "top_groups">) =>
    list.reduce((a, i) => a + (Number(i[k]) || 0), 0);
  return {
    students: sum("students"),
    teachers: sum("teachers"),
    admins: sum("admins"),
    logins: sum("logins"),
    qr: sum("qr"),
    tests: sum("tests"),
    blink: sum("blink"),
    blink_errors: sum("blink_errors"),
    server_errors: stats.server_errors.reduce((a, r) => a + r.n, 0),
  };
}

function institutionLines(i: Omit<InstitutionStats, "name" | "top_groups">) {
  return [
    `Активные: студенты ${num(i.students)} · преподаватели ${num(i.teachers)} · админы ${num(i.admins)}`,
    `Входов: ${num(i.logins)} · QR-отметок: ${num(i.qr)} · тестов: ${num(i.tests)}`,
    `Blink: ${num(i.blink)} запросов, ошибок ${pct(percent(i.blink_errors, i.blink))}`,
  ];
}

const topLine = (top: { group: string; n: number }[]) =>
  top.length
    ? `Топ групп: ${top.map((g) => `${escapeHtml(g.group)} (${num(g.n)})`).join(", ")}`
    : "Топ групп: —";

function serverLine(errors: { route: string; n: number }[]) {
  const total = errors.reduce((a, r) => a + r.n, 0);
  if (!total) return "Ошибок сервера: 0";
  const top = errors
    .slice(0, 3)
    .map((r) => `${escapeHtml(r.route)} ${num(r.n)}`)
    .join(", ");
  return `Ошибок сервера: ${num(total)} (${top})`;
}

/** Блок «Вся платформа»: одно учреждение — строки сразу, несколько — по каждому. */
export function platformBlock(stats: PlatformStats, label: string) {
  const active = stats.institutions.filter(hasActivity);
  const lines = [`<b>Вся платформа · ${escapeHtml(label)}</b>`];
  if (active.length <= 1) {
    const one = active[0] ?? stats.institutions[0];
    lines.push(...institutionLines(platformTotals(stats)));
    lines.push(topLine(one?.top_groups ?? []));
  } else {
    lines.push(...institutionLines(platformTotals(stats)));
    for (const i of active) {
      lines.push("", `<b>${escapeHtml(i.name)}</b>`, ...institutionLines(i), topLine(i.top_groups));
    }
    lines.push("");
  }
  lines.push(serverLine(stats.server_errors));
  return lines.join("\n");
}

const both = (day: number | string, total: number | string) => `${day} · всего ${total}`;

/** Блок «Пилот»: вчера и накопительно со старта. */
export function pilotBlock(
  group: string,
  day: PilotStats,
  total: PilotStats,
  dayLabel: string,
  totalLabel: string,
) {
  const g = escapeHtml(group);
  if (!total.groups)
    return `<b>Пилот ${g}</b>\nГруппа ${g} не найдена.`;
  const qrShare = (s: PilotStats) => pct(percent(s.qr_marks, s.present_marks));
  const blinkErr = (s: PilotStats) => pct(percent(s.blink_errors, s.blink_calls));
  return [
    `<b>Пилот ${g}</b> (${escapeHtml(dayLabel)} · ${escapeHtml(totalLabel)})`,
    `Студентов в группе: ${num(total.students)} · приглашено: ${num(total.invited)}`,
    `Вошли хотя бы раз: ${num(total.signed_in)} из ${num(total.students)} (${pct(percent(total.signed_in, total.students))})`,
    `Активны: ${both(num(day.active), num(total.active))}`,
    `Вернулись 2+ дня: ${num(total.returning)}`,
    `Пар с QR: ${both(num(day.qr_lessons), num(total.qr_lessons))}`,
    `Студентов с QR: ${both(num(day.qr_students), num(total.qr_students))}`,
    `Доля QR среди отметок: ${both(qrShare(day), qrShare(total))}`,
    `Пройдено тестов: ${both(num(day.tests), num(total.tests))}`,
    `Занимались подготовкой к экзаменам: ${both(num(day.prep_students), num(total.prep_students))}`,
    `Тренировочных попыток: ${both(num(day.practice), num(total.practice))}`,
    `Писали в Blink: ${both(num(day.blink_students), num(total.blink_students))}`,
    `Запросов Blink: ${both(num(day.blink_requests), num(total.blink_requests))}, ошибок ${both(blinkErr(day), blinkErr(total))}`,
    `Преподаватели заходили: ${num(day.teachers_active)} из ${num(day.teachers)} · всего ${num(total.teachers_active)}`,
    `Пар отмечено преподавателями: ${both(num(day.lessons_marked), num(total.lessons_marked))}`,
  ].join("\n");
}

export const pilotNotStarted = (group: string, start: string) =>
  `<b>Пилот ${escapeHtml(group)}</b>\nПилот стартует ${shortDate(start)}.`;

/** Утренняя сводка целиком. */
export function dailyText(parts: { date: string; pilot: string; platform: string; extra?: string[] }) {
  return [
    `<b>Утренняя сводка · ${shortDate(parts.date)}</b>`,
    "",
    parts.pilot,
    "",
    parts.platform,
    ...(parts.extra?.length ? ["", ...parts.extra] : []),
  ].join("\n");
}

const cmp = (label: string, cur: number, prev: number) =>
  `${label}: ${num(cur)} (было ${num(prev)}, ${trend(cur, prev)})`;

export type ComparisonParts = {
  label: string;
  prevLabel: string;
  cur: PlatformStats;
  prev: PlatformStats;
  pilotGroup?: string;
  pilotCur?: PilotStats;
  pilotPrev?: PilotStats;
};

/** Недельная сводка: те же показатели за 7 дней против прошлых 7. */
export const weeklyText = (p: ComparisonParts) => comparisonText("Неделя", p);

/** Сводка «за последние N дней» (?days=N) против N дней перед ними. */
export const periodText = (days: number, p: ComparisonParts) =>
  comparisonText(`За ${daysWord(days)}`, p);

function comparisonText(title: string, p: ComparisonParts) {
  const c = platformTotals(p.cur);
  const v = platformTotals(p.prev);
  const lines = [
    `<b>${escapeHtml(title)} · ${escapeHtml(p.label)}</b>`,
    `Сравнение с ${escapeHtml(p.prevLabel)}`,
    "",
    "<b>Вся платформа</b>",
    cmp("Активные студенты", c.students, v.students),
    cmp("Активные преподаватели", c.teachers, v.teachers),
    cmp("Активные админы", c.admins, v.admins),
    cmp("Входов", c.logins, v.logins),
    cmp("QR-отметок", c.qr, v.qr),
    cmp("Тестов", c.tests, v.tests),
    cmp("Запросов Blink", c.blink, v.blink),
    `Ошибок Blink: ${pct(percent(c.blink_errors, c.blink))} (было ${pct(percent(v.blink_errors, v.blink))})`,
    cmp("Ошибок сервера", c.server_errors, v.server_errors),
  ];
  if (p.pilotGroup && p.pilotCur && p.pilotPrev && p.pilotCur.groups) {
    const a = p.pilotCur;
    const b = p.pilotPrev;
    lines.push(
      "",
      `<b>Пилот ${escapeHtml(p.pilotGroup)}</b>`,
      cmp("Активные студенты", a.active, b.active),
      cmp("Пар с QR", a.qr_lessons, b.qr_lessons),
      cmp("Студентов с QR", a.qr_students, b.qr_students),
      cmp("Пройдено тестов", a.tests, b.tests),
      cmp("Тренировочных попыток", a.practice, b.practice),
      cmp("Писали в Blink", a.blink_students, b.blink_students),
      cmp("Запросов Blink", a.blink_requests, b.blink_requests),
      cmp("Пар отмечено преподавателями", a.lessons_marked, b.lessons_marked),
    );
  }
  return lines.join("\n");
}
