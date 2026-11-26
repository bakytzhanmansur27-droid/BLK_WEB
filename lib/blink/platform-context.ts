/**
 * Данные платформы для Blink: компактный текст о самом пользователе для
 * системного промпта (блок «Данные студента» / «Данные преподавателя» в
 * <context>). Чистые функции над снимком базы (Database): сервер собирает
 * снимок под сессией пользователя (lib/blink/platform-server.ts, RLS — только
 * его данные) и зовёт platformContext().
 *
 * Только то, что пользователь и так видит в своём кабинете. НИКОГДА: ключи и
 * ответы тестов, данные других студентов (ФИО, оценки), ИИН, email, телефоны,
 * адреса. Время — Asia/Almaty: «сегодня» и «завтра» считаются по Алматы,
 * в воскресенье «завтра» без пар — ближайший учебный день с пометкой.
 * Длина — не больше PLATFORM_CONTEXT_MAX символов (~1500 токенов).
 */
import { DAYS_SHORT_RU, LESSON_DAY_NAMES } from "./platform-days";
import { slots, activeTerm } from "@/lib/data/calendar";
import { studentVisibleModules } from "@/lib/data/modules";
import {
  lessonView,
  shortName,
  studentAttendance,
  studentGpa,
  studentResults,
} from "@/lib/data/selectors";
import type { LessonView } from "@/lib/data/selectors";
import type { Database } from "@/lib/data/types";

/** Потолок текста контекста: ~1500 токенов. */
export const PLATFORM_CONTEXT_MAX = 6000;

/** Сколько ближайших дедлайнов, последних оценок и модулей показать. */
const DEADLINES_MAX = 8;
const RECENT_SCORES_MAX = 6;
const MODULES_MAX = 15;
/** Просроченное старше этого — уже не «горит». */
const OVERDUE_DAYS = 14;

/** Сегодня по Алматы: дата YYYY-MM-DD и день недели 0 = Пн … 6 = Вс. */
export function almatyDay(now: Date): { iso: string; weekday: number } {
  const iso = now.toLocaleDateString("sv-SE", { timeZone: "Asia/Almaty" });
  const [y, m, d] = iso.split("-").map(Number);
  const js = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { iso, weekday: (js + 6) % 7 };
}

/** Дата + n дней (YYYY-MM-DD, без часовых поясов). */
export function shiftIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** «28.11» */
const dm = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;

/** Строка пары: «12:50–13:40 Цифровые технологии (Лабораторная), ауд. 2.2-205, Маматаева Д. У.» */
function lessonLine(l: LessonView, who: "teacher" | "group"): string {
  const s = slots()[l.slot];
  const time = s ? `${s.start}–${s.end}` : `пара ${l.slot + 1}`;
  const room = l.room && l.room !== "—" ? `, ауд. ${l.room}` : "";
  const second = who === "group" ? `группа ${l.group}` : l.teacher;
  return `${time} ${l.subject} (${l.type})${room}${second && second !== "—" ? `, ${second}` : ""}`;
}

/** Пары дня недели (0 = Пн … 5 = Сб) по времени. */
const dayLessons = (lessons: LessonView[], weekday: number) =>
  lessons.filter((l) => l.day === weekday).sort((a, b) => a.slot - b.slot);

/**
 * Расписание: сегодня, завтра (в выходной — ближайший учебный день с
 * пометкой) и вся неделя кратко.
 */
function scheduleBlock(
  lessons: LessonView[],
  now: Date,
  who: "teacher" | "group",
): string[] {
  const today = almatyDay(now);
  const out: string[] = [];
  const dayText = (offset: number) => {
    const iso = shiftIso(today.iso, offset);
    const weekday = (today.weekday + offset) % 7;
    return { iso, weekday, name: LESSON_DAY_NAMES[weekday] };
  };
  const list = (weekday: number) => {
    const day = weekday <= 5 ? dayLessons(lessons, weekday) : [];
    return day.length
      ? day.map((l) => `  — ${lessonLine(l, who)}`).join("\n")
      : "  пар нет";
  };
  const t = dayText(0);
  out.push(`Сегодня ${t.name}, ${dm(t.iso)}:\n${list(t.weekday)}`);
  const tm = dayText(1);
  const tomorrow = tm.weekday <= 5 ? dayLessons(lessons, tm.weekday) : [];
  if (tomorrow.length) out.push(`Завтра ${tm.name}, ${dm(tm.iso)}:\n${list(tm.weekday)}`);
  else {
    // Ближайший учебный день с парами (в пределах недели)
    let next: ReturnType<typeof dayText> | null = null;
    for (let i = 2; i <= 7 && !next; i++) {
      const d = dayText(i);
      if (d.weekday <= 5 && dayLessons(lessons, d.weekday).length) next = d;
    }
    out.push(
      next
        ? `Завтра ${tm.name}, ${dm(tm.iso)}: пар нет. Ближайший учебный день — ${next.name}, ${dm(next.iso)}:\n${list(next.weekday)}`
        : `Завтра ${tm.name}, ${dm(tm.iso)}: пар нет.`,
    );
  }
  const week = [0, 1, 2, 3, 4, 5]
    .map((d) => {
      const day = dayLessons(lessons, d);
      if (!day.length) return null;
      return `  ${DAYS_SHORT_RU[d]}: ${day
        .map((l) => `${slots()[l.slot]?.start ?? ""} ${l.subject} (${l.type})${who === "group" ? `, группа ${l.group}` : ""}`)
        .join("; ")}`;
    })
    .filter(Boolean);
  out.push(`Неделя:\n${week.length ? week.join("\n") : "  пар нет"}`);
  return out;
}

/** Текст контекста студента; null — к аккаунту не привязана запись студента. */
export function studentPlatformContext(
  db: Database,
  studentId: string,
  now: Date,
): string | null {
  const student = db.students.find((s) => s.id === studentId);
  if (!student) return null;
  const group = db.groups.find((g) => g.id === student.group);
  const lessons = db.lessons
    .filter((l) => l.group === student.group)
    .map((l) => lessonView(db, l));
  const lines: string[] = [];
  lines.push(
    `Студент: ${student.name}; группа ${student.group}${group ? `, ${group.course} курс` : ""}${db.institution.name ? `; учреждение «${db.institution.name}»` : ""}.`,
  );
  lines.push(...scheduleBlock(lessons, now, "teacher"));

  // Оценки за текущий семестр: по дисциплинам и последние баллы
  const term = activeTerm(now);
  const results = studentResults(db, studentId, term);
  const gpa = studentGpa(db, studentId, term);
  if (results.length) {
    lines.push(
      `Оценки (текущий семестр${gpa !== null ? `, GPA ${gpa.toFixed(2)}` : ", итоговых пока нет"}):\n${results
        .map(
          (r) =>
            `  — ${r.subject}: РК1 ${r.rk1 ?? "—"}, РК2 ${r.rk2 ?? "—"}, экзамен ${r.exam ?? "—"}, итог ${r.final ?? "—"}, текущий средний ${r.current ?? "—"}${r.total ? `, посещаемость ${r.attended}/${r.total}` : ""}`,
        )
        .join("\n")}`,
    );
    const recent = results
      .flatMap((r) => r.items.map((i) => ({ ...i, subject: r.subject })))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, RECENT_SCORES_MAX);
    if (recent.length)
      lines.push(
        `Последние баллы:\n${recent.map((i) => `  — ${dm(i.date)} ${i.subject}: ${i.title} — ${i.score}`).join("\n")}`,
      );
  } else lines.push("Оценки: пока нет.");

  // Задания: несданные и на доработке, ближайшие сроки (просроченные — до 14 дней)
  const visible = studentVisibleModules(db, studentId);
  const nowMs = now.getTime();
  const pending = db.assignments
    .filter(
      (a) =>
        a.group === student.group &&
        (!a.moduleId || visible.has(a.moduleId)),
    )
    .map((a) => {
      const sub = db.submissions.find(
        (s) => s.assignmentId === a.id && s.studentId === studentId,
      );
      return { a, status: sub?.status ?? null };
    })
    .filter(
      ({ a, status }) =>
        (status === null || status === "На доработке") &&
        new Date(a.deadline).getTime() > nowMs - OVERDUE_DAYS * 86_400_000,
    )
    .sort((x, y) => x.a.deadline.localeCompare(y.a.deadline))
    .slice(0, DEADLINES_MAX);
  if (pending.length)
    lines.push(
      `Задания (не сдано или на доработке, по сроку):\n${pending
        .map(({ a, status }) => {
          const deadline = new Date(a.deadline);
          const overdue = deadline.getTime() < nowMs;
          const when = deadline.toLocaleString("ru-RU", {
            timeZone: "Asia/Almaty",
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          });
          const subject = db.subjects.find((s) => s.id === a.subjectId)?.name ?? "";
          return `  — «${a.title}» (${subject}) — срок ${when}${overdue ? ", просрочено" : ""}${status === "На доработке" ? ", на доработке" : ""}`;
        })
        .join("\n")}`,
    );
  else lines.push("Задания: несданных нет.");

  // Модули: названия нескрытых модулей своей группы
  const modules = db.modules
    .filter((m) => visible.has(m.id))
    .slice(0, MODULES_MAX)
    .map((m) => {
      const subject = db.subjects.find((s) => s.id === m.subjectId)?.name ?? "";
      return `«${m.title}» (${subject})`;
    });
  if (modules.length) lines.push(`Модули курса: ${modules.join("; ")}.`);

  const att = studentAttendance(db, studentId, undefined, term);
  if (att.total)
    lines.push(
      `Посещаемость за семестр: ${att.percent}% (${att.attended} из ${att.total} отмеченных пар).`,
    );

  // Активные тесты — только название и дисциплина (вопросов и ключей нет)
  const tests = db.tests
    .filter((t) => t.group === student.group && t.status === "Активен")
    .map((t) => {
      const done = db.testResults.some(
        (r) => r.testId === t.id && r.studentId === studentId,
      );
      const subject = db.subjects.find((s) => s.id === t.subjectId)?.name ?? "";
      return `«${t.title}» (${subject})${done ? " — сдан" : ""}`;
    });
  if (tests.length) lines.push(`Активные тесты: ${tests.join("; ")}.`);

  return fit(lines);
}

/** Текст контекста преподавателя: свои пары, группы, дисциплины, проверка. */
export function teacherPlatformContext(
  db: Database,
  teacherId: string,
  now: Date,
): string | null {
  const teacher = db.teachers.find((t) => t.id === teacherId);
  if (!teacher) return null;
  const lessons = db.lessons
    .filter((l) => l.teacherId === teacherId)
    .map((l) => lessonView(db, l));
  const groups = [...new Set(lessons.map((l) => l.group))];
  const subjects = [...new Set(lessons.map((l) => l.subject))];
  const lines: string[] = [];
  lines.push(
    `Преподаватель: ${shortName(teacher.name)}${db.institution.name ? `; учреждение «${db.institution.name}»` : ""}.`,
    `Группы: ${groups.length ? groups.join(", ") : "нет"}. Дисциплины: ${subjects.length ? subjects.join(", ") : "нет"}.`,
  );
  lines.push(...scheduleBlock(lessons, now, "group"));
  const own = new Set(
    db.assignments.filter((a) => a.teacherId === teacherId).map((a) => a.id),
  );
  const toReview = db.submissions.filter(
    (s) => own.has(s.assignmentId) && s.status === "На проверке",
  ).length;
  lines.push(`Работ ждут проверки: ${toReview}.`);
  return fit(lines);
}

/** Склеить и уложить в потолок (обрезка — целыми строками с конца). */
function fit(lines: string[]): string {
  let text = lines.join("\n");
  while (text.length > PLATFORM_CONTEXT_MAX && text.includes("\n"))
    text = text.slice(0, text.lastIndexOf("\n"));
  return text;
}
