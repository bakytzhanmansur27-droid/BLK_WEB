/**
 * Данные платформы для Blink (lib/blink/platform-context.ts,
 * platform-server.ts): «сегодня / завтра» по Алматы, выходные — ближайший
 * учебный день, нет пар, нет оценок, без личных данных и данных других
 * студентов; маршрут /api/ai/blink кладёт данные в <context>, сводка
 * карточки «Пары завтра» уходит в историю модели. Gemini и Supabase —
 * стенд route-harness.
 *
 *   npm test
 */
import * as h from "./support/route-harness";
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { resetModelPauses } from "../lib/ai/server";
import { aiHistory, cardSummary } from "../lib/blink/ai";
import {
  PLATFORM_CONTEXT_MAX,
  almatyDay,
  studentPlatformContext,
  teacherPlatformContext,
} from "../lib/blink/platform-context";
import { lessonView } from "../lib/data/selectors";
import { createSeed } from "../lib/data/seed";
import { CURRENT_STUDENT_ID, CURRENT_TEACHER_ID } from "../lib/data/session";
import { seedSnapshot } from "./support/seed-rows";

// Четверг 26.11.2026 20:00 UTC = пятница 27.11 01:00 в Алматы (UTC+5)
const FRI_NIGHT = new Date("2026-11-26T20:00:00Z");
// Суббота 28.11 10:00 Алматы: завтра — воскресенье
const SATURDAY = new Date("2026-11-28T05:00:00Z");

describe("контекст студента", () => {
  it("«сегодня» и «завтра» — по Алматы, а не по часам сервера", () => {
    assert.deepEqual(almatyDay(FRI_NIGHT), { iso: "2026-11-27", weekday: 4 });
    const text = studentPlatformContext(createSeed(), CURRENT_STUDENT_ID, FRI_NIGHT)!;
    assert.match(text, /Сегодня пятница, 27\.11:/);
    assert.match(text, /Завтра суббота, 28\.11:\n {2}— 08:30–09:50 Дискретная математика \(Лекция\), ауд\. 501, Жуматаев Н\. О\./);
  });

  it("в субботу «завтра» без пар — ближайший учебный день с пометкой", () => {
    const text = studentPlatformContext(createSeed(), CURRENT_STUDENT_ID, SATURDAY)!;
    assert.match(
      text,
      /Завтра воскресенье, 29\.11: пар нет\. Ближайший учебный день — понедельник, 30\.11:\n {2}— 08:30–09:50 Алгоритмы и структуры данных \(Лекция\)/,
    );
  });

  it("нет пар и оценок — так и написано", () => {
    const db = createSeed();
    const group = db.students.find((s) => s.id === CURRENT_STUDENT_ID)!.group;
    db.lessons = db.lessons.filter((l) => l.group !== group);
    db.grades = [];
    db.attendance = [];
    db.submissions = [];
    db.testResults = [];
    const text = studentPlatformContext(db, CURRENT_STUDENT_ID, FRI_NIGHT)!;
    assert.match(text, /Сегодня пятница, 27\.11:\n {2}пар нет/);
    assert.match(text, /Завтра суббота, 28\.11: пар нет\./);
    assert.match(text, /Неделя:\n {2}пар нет/);
    assert.match(text, /Оценки: пока нет\./);
  });

  it("без личных данных, чужих оценок и ключей тестов; не длиннее потолка", () => {
    const db = createSeed();
    const me = db.students.find((s) => s.id === CURRENT_STUDENT_ID)!;
    me.iin = "050401300123";
    const text = studentPlatformContext(db, CURRENT_STUDENT_ID, FRI_NIGHT)!;
    assert.ok(text.length <= PLATFORM_CONTEXT_MAX, String(text.length));
    assert.doesNotMatch(text, /050401300123/);
    assert.doesNotMatch(text, /@/);
    assert.doesNotMatch(text, /\+7|8 7\d\d/);
    for (const other of db.students.filter((s) => s.id !== me.id))
      assert.ok(!text.includes(other.name), `чужое ФИО: ${other.name}`);
    // Тесты — только название и дисциплина, без вопросов и вариантов
    for (const q of db.testQuestions) assert.ok(!text.includes(q.text), q.text);
  });

  it("преподаватель: свои пары с группой, группы, дисциплины, работы на проверке", () => {
    const text = teacherPlatformContext(createSeed(), CURRENT_TEACHER_ID, FRI_NIGHT)!;
    assert.match(text, /^Преподаватель: Сарсенбаев Б\. К\./);
    assert.match(text, /Группы: .*CS-2401/);
    assert.match(text, /группа CS-2401/);
    assert.match(text, /Работ ждут проверки: \d+\./);
  });
});

describe("карточка → история модели", () => {
  it("«Пары завтра» уходит сводкой: время, дисциплина, тип, аудитория, преподаватель", () => {
    const db = createSeed();
    const lessons = db.lessons
      .filter((l) => l.group === "CS-2401" && l.day === 5)
      .map((l) => lessonView(db, l));
    const card = { kind: "lessons" as const, title: "Завтра, сб", lessons, who: "teacher" as const };
    const summary = cardSummary(card);
    assert.match(summary, /^Показал: Завтра, сб: 08:30–09:50 Дискретная математика, Лекция, ауд\. 501, Жуматаев Н\. О\.; 10:00–11:20 Базы данных/);
    const turns = aiHistory([
      { question: "Пары завтра", answer: { text: "Завтра у тебя 2 пары", card } },
    ]);
    assert.deepEqual(turns, [
      { role: "user", text: "Пары завтра" },
      { role: "assistant", text: summary },
    ]);
  });

  it("отсутствовавшие и авторы сдач — без ФИО", () => {
    const summary = cardSummary({
      kind: "absent",
      title: "Отсутствовали на паре",
      students: [{ id: "1", name: "Иванов Иван" }],
    });
    assert.doesNotMatch(summary, /Иванов/);
  });
});

// ─── Маршрут ───────────────────────────────────────────────────────────────

const INST = "11111111-1111-4111-8111-111111111111";
const UID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const post = (h.route("ai/blink") as Record<string, (r: Request) => Promise<Response>>).POST;

beforeEach(() => {
  h.reset();
  resetModelPauses();
});

describe("маршрут: данные студента в <context>", () => {
  it("снимок под сессией → «Данные студента» в запросе; сводка карточки — в истории", async () => {
    h.setSession({ uid: UID, role: "student", institutionId: INST, email: "s@blk.test" });
    h.table("tests", []);
    h.table("students", [{ id: CURRENT_STUDENT_ID, profile_id: UID }]);
    const snapshot = seedSnapshot(createSeed(), CURRENT_STUDENT_ID);
    let keys: unknown = null;
    h.rpc("cabinet_snapshot", (args) => {
      keys = (args as { p_keys: string[] }).p_keys;
      return { data: snapshot, error: null };
    });
    h.onGemini(() => h.geminiReply("Завтра: дискретная математика и базы данных — вот план."));
    const history = aiHistory([
      {
        question: "Пары завтра",
        answer: {
          text: "Завтра у тебя 2 пары",
          card: { kind: "lessons", title: "Завтра, сб", who: "teacher", lessons: [] },
        },
      },
    ]);
    const res = await post(
      h.request("POST", "/api/ai/blink", {
        body: { question: "Вот по этим предметам надо подготовиться", subjects: [], history },
      }),
    );
    assert.equal(res.status, 200);
    const body = h.geminiCalls()[0].body;
    assert.match(body, /Данные студента из платформы/);
    assert.match(body, /Дискретная математика \(Лекция\)/);
    assert.match(body, /Показал: Завтра, сб/);
    // Ключи и вопросы тестов, личные данные — не запрашиваются вовсе
    for (const k of ["testKeys", "testQuestions", "studentPrivate", "teacherPrivate"])
      assert.ok(!(keys as string[]).includes(k), k);
  });

  it("снимок не получен — Blink отвечает без данных", async () => {
    h.setSession({ uid: UID, role: "student", institutionId: INST, email: "s@blk.test" });
    h.table("tests", []);
    h.rpc("cabinet_snapshot", () => ({ data: null, error: { code: "PGRST202", message: "нет" } }));
    h.onGemini(() => h.geminiReply("Ответ."));
    const res = await post(
      h.request("POST", "/api/ai/blink", { body: { question: "Что такое рекурсия?", subjects: [] } }),
    );
    assert.equal(res.status, 200);
    const contents = JSON.stringify(JSON.parse(h.geminiCalls()[0].body).contents);
    assert.doesNotMatch(contents, /Данные студента из платформы/);
  });
});

describe("контекст преподавателя — только его пары", () => {
  it("в парах — группа, а не преподаватель; чужих преподавателей нет", () => {
    const db = createSeed();
    const text = teacherPlatformContext(db, CURRENT_TEACHER_ID, FRI_NIGHT)!;
    const me = db.teachers.find((t) => t.id === CURRENT_TEACHER_ID)!;
    for (const other of db.teachers.filter((t) => t.id !== me.id)) {
      const short = other.name.split(" ")[0];
      assert.ok(!text.includes(short), `чужой преподаватель: ${other.name}`);
    }
    // Каждая пара дня — с группой; неделя — тоже
    const lessonLines = text.split("\n").filter((l) => /^ {2}— \d\d:\d\d–/.test(l));
    assert.ok(lessonLines.length > 0);
    for (const l of lessonLines) assert.match(l, /группа /);
    const ownSubjects = new Set(
      db.lessons.filter((l) => l.teacherId === me.id).map((l) => l.subjectId),
    );
    for (const s of db.subjects.filter((x) => !ownSubjects.has(x.id)))
      assert.ok(!text.includes(`${s.name} (`), `чужая дисциплина: ${s.name}`);
    assert.match(text.split("Неделя:")[1], /группа /);
  });
});

describe("маршрут: роль — из профиля активной сессии", () => {
  it("преподаватель → «Данные преподавателя», расписание студента не берётся", async () => {
    h.setSession({ uid: UID, role: "teacher", institutionId: INST, email: "t@blk.test" });
    h.table("profiles", [{ id: UID, role: "teacher", institution_id: INST, settings: {} }]);
    h.table("teachers", [{ id: CURRENT_TEACHER_ID, profile_id: UID }]);
    // Даже если бы аккаунт был привязан и к записи студента — берётся роль сессии
    h.table("students", [{ id: CURRENT_STUDENT_ID, profile_id: UID }]);
    h.rpc("cabinet_snapshot", () => ({ data: seedSnapshot(createSeed()), error: null }));
    h.onGemini(() => h.geminiReply("Завтра у тебя пары."));
    const res = await post(
      h.request("POST", "/api/ai/blink", { body: { question: "Как подготовиться к завтрашним парам?", subjects: [] } }),
    );
    assert.equal(res.status, 200);
    const contents = JSON.stringify(JSON.parse(h.geminiCalls()[0].body).contents);
    assert.match(contents, /Данные преподавателя из платформы/);
    assert.match(contents, /Преподаватель: Сарсенбаев Б\. К\./);
    assert.doesNotMatch(contents, /Данные студента|Студент: /);
    assert.doesNotMatch(contents, /Смит Э\.|Жуматаев Н\. О\.|Ким Д\. В\./);
  });
});
