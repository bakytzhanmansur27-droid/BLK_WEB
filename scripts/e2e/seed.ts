/**
 * Сид E2E в Supabase staging (секретным ключом staging): учреждение «E2E»
 * пересоздаёт свои данные перед каждым прогоном, аккаунты остаются.
 *
 *   npm run e2e:seed   — вручную (Playwright зовёт его сам в global-setup)
 *
 * Что создаётся (всё — в учреждении E2E_INSTITUTION, адреса @example.com):
 * - звонки: 12 пар по 80 мин с 06:00 до 23:50 — почти всегда есть пара
 *   «сейчас», для неё открывается QR (вне этого времени и в воскресенье
 *   QR-сценарий пропускается: qrLesson = null);
 * - группа E2E-1, дисциплины «Алгоритмы» и «Базы данных», преподаватель
 *   E2E-T1, студенты E2E-S1 (аккаунт), E2E-S2, E2E-S3;
 * - пары: сейчас (Алгоритмы) и на каждый учебный день в 06:00 (Базы данных);
 * - посещаемость с баллами за прошлую неделю, РК1 студента;
 * - задание «Лабораторная 1» (сдаёт студент в E2E), «Эссе» со сдачей E2E-S2
 *   (проверяет преподаватель), активный тест на 3 вопроса;
 * - аккаунты admin / teacher / student с общим паролем, у админа — TOTP.
 */
import { randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { assertLooksLikeStaging } from "../load/prepare";
import {
  E2E_EMAIL,
  E2E_INSTITUTION as INST,
  TURNSTILE_DUMMY_TOKEN,
  e2eTarget,
  readAccounts,
  writeAccounts,
  type E2EAccounts,
  type E2ERole,
} from "./config";
import { totp, totpStep } from "./totp";
import { seedExamBanks, seedExams } from "./seed-exams";
import { activeTerm } from "../../lib/data/calendar";
import { TERMS_VERSION } from "../../lib/legal/terms";

export const E2E = {
  group: "E2E-1",
  subjects: { algo: "E2E-ALG", db: "E2E-DB" },
  room: "E2E-101",
  teacher: "E2E-T1",
  students: { me: "E2E-S1", second: "E2E-S2", third: "E2E-S3" },
  names: {
    teacher: "Тестов Арман Серикович",
    me: "Тестова Айгерим",
    second: "Пробный Ерлан",
    third: "Проверкина Мадина",
    // Длинное: строка согласия над «Принимаю» переносит, а не обрезает
    admin: "Тестова-Администраторова Гульжахан Нурсултановна",
  },
  assignments: {
    lab: "e2e0a551-0000-4000-8000-000000000001",
    essay: "e2e0a551-0000-4000-8000-000000000002",
  },
  labTitle: "Лабораторная 1: сортировки",
  essayTitle: "Эссе: история алгоритмов",
  test: "e2e07e57-0000-4000-8000-000000000001",
  testTitle: "Тест E2E: основы алгоритмов",
  qrLesson: "e2e01e55-0000-4000-8000-000000000001",
  submission: "e2e05b00-0000-4000-8000-000000000001",
  specialty: "e2e05bec-0000-4000-8000-000000000001",
  specialtyName: "Программная инженерия",
  /** Дисциплина, которую создаёт импорт учебного плана (сид её удаляет) */
  importSubject: "Теория вероятностей E2E",
} as const;

/** 12 пар: 06:00–07:20, 07:30–08:50, … 22:30–23:50 */
const FIRST_MIN = 6 * 60;
const SLOT_MIN = 80;
const STEP_MIN = 90;
const SLOTS = Array.from({ length: 12 }, (_, i) => {
  const hhmm = (m: number) =>
    `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const start = FIRST_MIN + i * STEP_MIN;
  return { start: hhmm(start), end: hhmm(start + SLOT_MIN) };
});

/** Дата и минуты по Алматы, день недели 0 = Пн … 6 = Вс. */
function almatyNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Almaty",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return {
    date,
    weekday,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

/**
 * Пара «сейчас» для QR: окно открыто с 10 мин до начала до конца пары;
 * оставляем ≥ 8 мин до конца, чтобы сценарий успел. null — нет такой.
 */
export function currentSlot(now = new Date()) {
  const { weekday, minutes, date } = almatyNow(now);
  if (weekday > 5) return null;
  for (let i = 0; i < SLOTS.length; i++) {
    const start = FIRST_MIN + i * STEP_MIN;
    if (minutes >= start - 10 && minutes <= start + SLOT_MIN - 8)
      return { slot: i, day: weekday, date };
  }
  return null;
}

const addDays = (date: string, n: number) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** История посещаемости seed: дни 1…N до дня сида (Пн–Сб, третий — absent). */
const ATTENDANCE_HISTORY_DAYS = 7;

/**
 * Время для page.clock журнала преподавателя: будний день в 12:00 по Алматы
 * (пара slot 0 уже прошла, у её группы — чистый журнал). Пн–Пт — сам день
 * сида: отметок за него нет. Сб/Вс — пятница раньше истории посещаемости
 * (иначе журнал открыл бы прошедший день с отметками seed, где третий
 * студент «отсутствовал» и балл ему не поставить). Дата не позже сегодня —
 * база не даёт отмечать будущие пары (validate_attendance_date), день
 * недели совпадает с парой seed (уроки Пн–Сб).
 */
export function journalWeekday(seededAt = new Date()): Date {
  const { date, weekday } = almatyNow(seededAt);
  const day =
    weekday <= 4
      ? date
      : addDays(date, -(weekday - 4) - ATTENDANCE_HISTORY_DAYS);
  return new Date(`${day}T12:00:00+05:00`);
}

/** Маленький корректный PDF (одна пустая страница). */
export function tinyPdf(text = "BLK E2E"): Buffer {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R >>",
  ];
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`;
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets)
    pdf += `${String(off).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

async function must<R extends { data: unknown; error: unknown }>(
  what: string,
  q: PromiseLike<R>,
): Promise<R["data"]> {
  const { data, error } = await q;
  const e = error as { message: string; code?: string } | null;
  if (e) throw new Error(`${what}: ${e.code ?? ""} ${e.message}`);
  return data;
}

/** Данные учреждения E2E — в порядке зависимостей (дочерние — первыми). */
const RESET_TABLES = [
  "attendance",
  "attendance_sessions",
  "test_results",
  "test_attempts",
  "test_question_keys",
  "test_questions",
  "tests",
  "submissions",
  "materials",
  "assignments",
  "module_videos",
  "modules",
  "grades",
  "lessons",
  "curriculum",
  "teacher_subjects",
];

async function resetData(db: SupabaseClient, uids: string[]) {
  // Файлы материалов прошлых прогонов (модули в E2E): папка учреждения и преподавателя
  const folder = `${INST}/${E2E.teacher}`;
  const { data: files } = await db.storage.from("materials").list(folder);
  const materialPaths = (files ?? []).map((f) => `${folder}/${f.name}`);
  if (materialPaths.length)
    await db.storage.from("materials").remove(materialPaths);
  // Файлы сдач прошлых прогонов
  for (const a of Object.values(E2E.assignments)) {
    const { data: dirs } = await db.storage.from("submissions").list(a);
    for (const d of dirs ?? []) {
      const { data: files } = await db.storage
        .from("submissions")
        .list(`${a}/${d.name}`);
      const paths = (files ?? []).map((f) => `${a}/${d.name}/${f.name}`);
      if (paths.length) await db.storage.from("submissions").remove(paths);
    }
  }
  for (const table of RESET_TABLES)
    await must(
      `очистка ${table}`,
      db.from(table).delete().eq("institution_id", INST),
    );
  // Дисциплины, созданные импортом учебного плана прошлых прогонов
  await must(
    "очистка subjects",
    db
      .from("subjects")
      .delete()
      .eq("institution_id", INST)
      .not("id", "in", `(${Object.values(E2E.subjects).join(",")})`),
  );
  if (uids.length)
    await must(
      "очистка inbox",
      db.from("inbox").delete().in("profile_id", uids),
    );
}

async function ensureUser(
  db: SupabaseClient,
  email: string,
  password: string,
): Promise<string> {
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (!error && data.user) return data.user.id;
  const profile = await must(
    `профиль ${email}`,
    db.from("profiles").select("id").eq("email", email).maybeSingle(),
  );
  if (!profile?.id) throw new Error(`аккаунт ${email}: ${error?.message}`);
  await db.auth.admin.updateUserById(profile.id as string, { password });
  return profile.id as string;
}

/**
 * TOTP админа: фактор есть и секрет сохранён — оставить; иначе удалить
 * старые факторы и подключить новый (enroll → challenge → verify), как в
 * приложении-аутентификаторе.
 */
async function ensureTotp(
  admin: SupabaseClient,
  url: string,
  publishableKey: string,
  uid: string,
  email: string,
  password: string,
  prev: E2EAccounts | null,
): Promise<{ secret: string; step: number }> {
  const { data: listed } = await admin.auth.admin.mfa.listFactors({
    userId: uid,
  });
  const factors = listed?.factors ?? [];
  const verified = factors.find(
    (f) => f.factor_type === "totp" && f.status === "verified",
  );
  if (verified && prev?.totpSecret)
    return { secret: prev.totpSecret, step: prev.lastTotpStep };
  for (const f of factors)
    await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: uid });

  const user = createClient(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  await must(
    "вход админа для 2FA",
    user.auth.signInWithPassword({
      email,
      password,
      options: { captchaToken: TURNSTILE_DUMMY_TOKEN },
    }),
  );
  const enrolled = await must(
    "2FA enroll",
    user.auth.mfa.enroll({ factorType: "totp", friendlyName: "E2E" }),
  );
  if (!enrolled) throw new Error("2FA enroll: пустой ответ");
  const secret = enrolled.totp.secret;
  const challenge = await must(
    "2FA challenge",
    user.auth.mfa.challenge({ factorId: enrolled.id }),
  );
  await must(
    "2FA verify",
    user.auth.mfa.verify({
      factorId: enrolled.id,
      challengeId: challenge!.id,
      code: totp(secret),
    }),
  );
  await user.auth.signOut();
  return { secret, step: totpStep() };
}

export async function seedE2E(log: (s: string) => void = console.log) {
  const target = e2eTarget();
  await assertLooksLikeStaging(target);
  const db = createClient(target.supabaseUrl, target.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const prev = readAccounts();
  const password =
    prev?.target === target.supabaseUrl && prev.password
      ? prev.password
      : `E2e-${randomBytes(12).toString("base64url")}`;
  const now = new Date();
  const nowIso = now.toISOString();
  const slot = currentSlot(now);
  const { date: today } = almatyNow(now);

  log("E2E: справочники");
  await must(
    "institutions",
    db.from("institutions").upsert(
      {
        id: INST,
        name: "E2E (staging)",
        city: "Алматы",
        contact: E2E_EMAIL.admin,
        status: "active",
      },
      { onConflict: "id" },
    ),
  );
  await must(
    "institution_settings",
    db.from("institution_settings").upsert(
      {
        institution_id: INST,
        name: "Колледж E2E",
        short_name: "E2E",
        bell: {
          first_start: "06:00",
          duration: SLOT_MIN,
          break: STEP_MIN - SLOT_MIN,
          long_break: 0,
          long_break_after: 0,
          count: SLOTS.length,
        },
        slots: SLOTS,
      },
      { onConflict: "institution_id" },
    ),
  );

  const uidsBefore = prev?.uids ? Object.values(prev.uids) : [];
  await resetData(db, uidsBefore);

  const up = (
    table: string,
    rows: object[],
    onConflict = "institution_id,id",
  ) => must(table, db.from(table).upsert(rows, { onConflict }));
  await up("subjects", [
    {
      institution_id: INST,
      id: E2E.subjects.algo,
      name: "Алгоритмы",
      credits: 5,
    },
    {
      institution_id: INST,
      id: E2E.subjects.db,
      name: "Базы данных",
      credits: 4,
    },
  ]);
  await up("rooms", [
    {
      institution_id: INST,
      id: E2E.room,
      name: "Аудитория 101",
      capacity: 30,
      building: "Главный корпус",
      type: "lecture",
    },
  ]);
  // Кафедра — до преподавателя (teachers.department ссылается на название)
  await up(
    "departments",
    [{ institution_id: INST, name: "Информационные технологии" }],
    "institution_id,name",
  );
  await up("teachers", [
    {
      institution_id: INST,
      id: E2E.teacher,
      full_name: E2E.names.teacher,
      email: E2E_EMAIL.teacher,
      department: "Информационные технологии",
      position: "Преподаватель",
      status: "active",
      archived_at: null,
    },
  ]);
  // Специальность группы — по названию: перенос программ (миграция
  // 20261107120200_group_specialty) мог уже создать её без кода
  const specialty = (await must(
    "специальность",
    db
      .from("specialties")
      .select("id")
      .eq("institution_id", INST)
      .eq("level", "bachelor")
      .ilike("name", E2E.specialtyName)
      .maybeSingle(),
  )) as { id: string } | null;
  const specialtyId = specialty?.id ?? E2E.specialty;
  await up("specialties", [
    {
      institution_id: INST,
      id: specialtyId,
      code: "6B06102",
      name: E2E.specialtyName,
      level: "bachelor",
      duration_months: 48,
    },
  ]);
  await up("groups", [
    {
      institution_id: INST,
      id: E2E.group,
      course: 1,
      specialty_id: specialtyId,
      curator_id: E2E.teacher,
      headman_id: null,
    },
  ]);
  const student = (id: string, full_name: string, email: string) => ({
    institution_id: INST,
    id,
    full_name,
    email,
    group_id: E2E.group,
    status: "active",
    archived_at: null,
  });
  await up("students", [
    student(E2E.students.me, E2E.names.me, E2E_EMAIL.student),
    student(E2E.students.second, E2E.names.second, `e2e.s2@${"example.com"}`),
    student(E2E.students.third, E2E.names.third, `e2e.s3@${"example.com"}`),
  ]);

  log("E2E: расписание");
  const lessons: Record<string, unknown>[] = [];
  // Базы данных — каждый учебный день в 06:00 (прошедшая пара для журнала)
  for (let day = 0; day <= 5; day++)
    lessons.push({
      institution_id: INST,
      id: `e2e01e55-0000-4000-8000-0000000001${String(day).padStart(2, "0")}`,
      day,
      slot: 0,
      group_id: E2E.group,
      subject_id: E2E.subjects.db,
      teacher_id: E2E.teacher,
      room_id: E2E.room,
      type: "lecture",
    });
  // Алгоритмы — пара «сейчас» (QR), иначе — понедельник, 2-я пара
  const qr = slot && slot.slot > 0 ? slot : null;
  lessons.push({
    institution_id: INST,
    id: E2E.qrLesson,
    day: qr ? qr.day : 0,
    slot: qr ? qr.slot : 1,
    group_id: E2E.group,
    subject_id: E2E.subjects.algo,
    teacher_id: E2E.teacher,
    room_id: E2E.room,
    type: "practice",
  });
  await must("lessons", db.from("lessons").insert(lessons));
  await must(
    "teacher_subjects",
    db.from("teacher_subjects").insert(
      Object.values(E2E.subjects).map((subject_id) => ({
        institution_id: INST,
        teacher_id: E2E.teacher,
        subject_id,
      })),
    ),
  );
  await must(
    "curriculum",
    db.from("curriculum").insert(
      Object.values(E2E.subjects).map((subject_id, i) => ({
        institution_id: INST,
        id: `e2e0c000-0000-4000-8000-00000000000${i + 1}`,
        group_id: E2E.group,
        subject_id,
        teacher_id: E2E.teacher,
        semester: 1,
        credits: 5,
        hours: 150,
      })),
    ),
  );

  log("E2E: аккаунты");
  const uids = {} as Record<E2ERole, string>;
  for (const role of ["teacher", "student", "admin"] as E2ERole[])
    uids[role] = await ensureUser(db, E2E_EMAIL[role], password);
  // Роли, учреждение и привязка — явно (link_person мог не сработать, если
  // аккаунт старше записей); 2FA обязательна админу
  await must(
    "профиль админа",
    db
      .from("profiles")
      .update({
        role: "admin",
        full_name: E2E.names.admin,
        institution_id: INST,
        must_change_password: false,
      })
      .eq("id", uids.admin),
  );
  for (const role of ["teacher", "student"] as const)
    await must(
      `профиль ${role}`,
      db
        .from("profiles")
        .update({ role, institution_id: INST, must_change_password: false })
        .eq("id", uids[role]),
    );
  await must(
    "привязка преподавателя",
    db
      .from("teachers")
      .update({ profile_id: uids.teacher })
      .eq("institution_id", INST)
      .eq("id", E2E.teacher),
  );
  await must(
    "привязка студента",
    db
      .from("students")
      .update({ profile_id: uids.student })
      .eq("institution_id", INST)
      .eq("id", E2E.students.me),
  );
  // Чистый профиль студента: без отметки «оценки просмотрены» и т.п.
  await must(
    "настройки студента",
    db.from("profiles").update({ settings: {} }).eq("id", uids.student),
  );
  // Соглашение принято (текущая версия): иначе после миграции
  // 20261119120000_terms_acceptance каждый сценарий упирался бы в экран
  // соглашения. До миграции колонок нет — ошибку пропускаем
  {
    const { error } = await db
      .from("profiles")
      .update({
        terms_version: TERMS_VERSION,
        terms_accepted_at: new Date().toISOString(),
      })
      .in("id", Object.values(uids));
    if (
      error &&
      !/terms_|PGRST204|42703/.test(`${error.code} ${error.message}`)
    )
      throw new Error(`соглашение: ${error.message}`);
  }
  // Язык — по умолчанию: сценарий мог оставить другой (kk, en). Без куки вход
  // взял бы его из профиля, и следующие сценарии открылись бы не на русском
  await db
    .from("profiles")
    .update({ locale: "ru" })
    .in("id", Object.values(uids));
  for (const id of Object.values(uids))
    await db.auth.admin.updateUserById(id, { user_metadata: { locale: "ru" } });
  // Inbox мог наполниться триггерами при привязке
  await must(
    "очистка inbox",
    db.from("inbox").delete().in("profile_id", Object.values(uids)),
  );

  log("E2E: оценки, задания, тест");
  const attendance: Record<string, unknown>[] = [];
  for (let back = ATTENDANCE_HISTORY_DAYS; back >= 1; back--) {
    const date = addDays(today, -back);
    const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
    if (weekday > 5) continue;
    for (const [sid, score] of [
      [E2E.students.me, 90],
      [E2E.students.second, 70],
      [E2E.students.third, null],
    ] as const)
      attendance.push({
        institution_id: INST,
        lesson_id: `e2e01e55-0000-4000-8000-0000000001${String(weekday).padStart(2, "0")}`,
        date,
        student_id: sid,
        status: score === null ? "absent" : "present",
        method: "manual",
        score,
        marked_at: `${date}T02:00:00Z`,
      });
  }
  if (attendance.length)
    await must("attendance", db.from("attendance").insert(attendance));
  // Ведомость — в текущем семестре (кабинеты показывают его); учебный год
  // ставит триггер grades_term из настроек учреждения
  const term = activeTerm(now);
  await must(
    "grades",
    db.from("grades").insert([
      {
        institution_id: INST,
        student_id: E2E.students.me,
        subject_id: E2E.subjects.db,
        semester: term.semester,
        rk1: 88,
      },
      {
        institution_id: INST,
        student_id: E2E.students.second,
        subject_id: E2E.subjects.db,
        semester: term.semester,
        rk1: 64,
      },
    ]),
  );
  const days = (n: number) =>
    new Date(now.getTime() + n * 86_400_000).toISOString();
  await must(
    "assignments",
    db.from("assignments").insert([
      {
        institution_id: INST,
        id: E2E.assignments.lab,
        subject_id: E2E.subjects.algo,
        group_id: E2E.group,
        teacher_id: E2E.teacher,
        title: E2E.labTitle,
        description: "Реализуйте сортировку слиянием и пришлите отчёт в PDF.",
        deadline: days(3),
        created_at: days(-2),
        max_score: 100,
      },
      {
        institution_id: INST,
        id: E2E.assignments.essay,
        subject_id: E2E.subjects.algo,
        group_id: E2E.group,
        teacher_id: E2E.teacher,
        title: E2E.essayTitle,
        description: "Эссе на 2 страницы.",
        deadline: days(5),
        created_at: days(-3),
        max_score: 100,
      },
    ]),
  );
  const essayPath = `${E2E.assignments.essay}/${E2E.students.second}/${E2E.submission}.pdf`;
  await must(
    "файл сдачи",
    db.storage.from("submissions").upload(essayPath, tinyPdf("Essay"), {
      contentType: "application/pdf",
      upsert: true,
    }),
  );
  await must(
    "submissions",
    db.from("submissions").insert({
      institution_id: INST,
      id: E2E.submission,
      assignment_id: E2E.assignments.essay,
      student_id: E2E.students.second,
      file_name: "эссе.pdf",
      storage_path: essayPath,
      size_bytes: tinyPdf("Essay").length,
      status: "submitted",
      submitted_at: days(-1),
    }),
  );
  await must(
    "tests",
    db.from("tests").insert({
      institution_id: INST,
      id: E2E.test,
      title: E2E.testTitle,
      subject_id: E2E.subjects.algo,
      group_id: E2E.group,
      teacher_id: E2E.teacher,
      time_limit_min: 20,
      status: "active",
      created_at: new Date(now.getTime() - 3_600_000).toISOString(),
      started_at: new Date(now.getTime() - 1_800_000).toISOString(),
    }),
  );
  const questions = [
    [
      "Сложность сортировки слиянием?",
      ["O(n log n)", "O(n²)", "O(1)", "O(log n)"],
      0,
    ],
    [
      "Какая структура работает по принципу LIFO?",
      ["Очередь", "Стек", "Дерево", "Граф"],
      1,
    ],
    [
      "Что вернёт бинарный поиск в пустом массиве?",
      [
        "Первый элемент",
        "Последний элемент",
        "«Не найдено»",
        "Ошибку компиляции",
      ],
      2,
    ],
  ] as const;
  await must(
    "test_questions",
    db.from("test_questions").insert(
      questions.map(([text, options], i) => ({
        institution_id: INST,
        id: `e2e09000-0000-4000-8000-00000000000${i + 1}`,
        test_id: E2E.test,
        position: i,
        text,
        options,
      })),
    ),
  );
  await must(
    "test_question_keys",
    db.from("test_question_keys").insert(
      questions.map(([, , correct], i) => ({
        institution_id: INST,
        question_id: `e2e09000-0000-4000-8000-00000000000${i + 1}`,
        correct_options: [correct],
      })),
    ),
  );
  log("E2E: экзамены");
  const exams = await seedExams(db, {
    inst: INST,
    group: E2E.group,
    teacher: E2E.teacher,
    algo: E2E.subjects.algo,
    user: (email) => ensureUser(db, email, password),
    termsVersion: TERMS_VERSION,
  });
  if (!exams) log("E2E: таблицы exams нет — миграция 20261128120000 не применена, сценарии экзаменов пропускаются");
  const examBank = exams && (await seedExamBanks(db, INST));
  if (exams && !examBank)
    log("E2E: таблицы exam_banks нет — миграция 20261130120000 не применена, сценарии банка пропускаются");
  // Inbox студента — после всех триггеров (новое задание, тест)
  await must(
    "очистка inbox",
    db.from("inbox").delete().in("profile_id", Object.values(uids)),
  );

  log("E2E: 2FA админа");
  const mfa = await ensureTotp(
    db,
    target.supabaseUrl,
    target.publishableKey,
    uids.admin,
    E2E_EMAIL.admin,
    password,
    prev?.target === target.supabaseUrl ? prev : null,
  );

  const accounts: E2EAccounts = {
    target: target.supabaseUrl,
    password,
    totpSecret: mfa.secret,
    lastTotpStep: mfa.step,
    uids,
    qrLesson: qr ? { id: E2E.qrLesson, slot: qr.slot, date: qr.date } : null,
    seededAt: nowIso,
    exams,
    examBank,
  };
  writeAccounts(accounts);
  log(
    `E2E: готово${qr ? `, пара для QR — ${SLOTS[qr.slot].start}` : ", пары для QR сейчас нет (QR-сценарий будет пропущен)"}`,
  );
  return accounts;
}

if (require.main === module)
  seedE2E().catch((e) => {
    console.error(`Ошибка: ${(e as Error).message}`);
    process.exit(1);
  });
