/**
 * Безопасность маршрутов /api/*: для каждого — без сессии 401, роль без прав
 * 403, Origin чужого сайта 403, сессия без 2FA 401, чужие id в теле — отказ
 * или пусто; при отказе секретный ключ и Gemini не используются.
 * Supabase, Next и Gemini подменены (scripts/support/route-harness.ts).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, it } from "node:test";
import * as h from "./support/route-harness";

type Handler = (r: Request) => Promise<Response>;
type Session = h.Session;

const INST = "11111111-1111-4111-8111-111111111111";
const OTHER_INST = "22222222-2222-4222-8222-222222222222";
const ADMIN: Session = {
  uid: "u-admin",
  role: "admin",
  institutionId: INST,
  email: "admin@blk.edu",
};
const TEACHER: Session = {
  uid: "u-teacher",
  role: "teacher",
  institutionId: INST,
  email: "t@blk.edu",
};
const STUDENT: Session = {
  uid: "u-student",
  role: "student",
  institutionId: INST,
  email: "s@blk.edu",
};
const DEV: Session = {
  uid: "u-dev",
  role: "developer",
  institutionId: null,
  email: "dev@blk.edu",
};
/** Аккаунт с обязательной 2FA, вход только по паролю: база отвечает PT401 */
const pending = (s: Session): Session => ({
  ...s,
  aal: "aal1",
  mfaPending: true,
});

const importRow = (values: Record<string, string>) => ({ row: 2, values });

/** Справка: данные для предпросмотра (как previewFields) и черновик шаблона */
const PREVIEW_FIELDS = {
  full_name: "Мансур Бақытжан Ерланович",
  course: 2,
  group: "ИС 2-23",
  specialty: "06130100 Программное обеспечение",
  study_form: "full_time",
  funding: "grant",
  academic_year: 2026,
  institution: "Колледж",
  number: "2026/000000",
  date: "30.10.2026",
};
const PREVIEW_TEMPLATE = {
  body: "Справка выдана {ФИО}, {курс} курс.",
  signerName: "Иванов И. И.",
  signerPosition: "Директор",
  stampPath: `${INST}/stamp.png`,
  signaturePath: null,
};

/**
 * Каждый маршрут: кто может, кто нет и тело допустимого запроса.
 * denied: null — роль не важна (любой вошедший, или вход без сессии).
 */
type RouteCase = {
  path: string;
  method: "GET" | "POST";
  allowed: Session | null;
  denied: Session | null;
  body?: unknown;
  /** Без сессии — 401 (у входа сессии нет по смыслу) */
  needsSession?: boolean;
};
const ROUTES: RouteCase[] = [
  {
    path: "admin/import",
    method: "POST",
    allowed: ADMIN,
    denied: TEACHER,
    needsSession: true,
    body: {
      kind: "teachers",
      rows: [
        importRow({
          ФИО: "Тест Т. Т.",
          Email: "t2@blk.edu",
          Кафедра: "Математика",
          Должность: "Преподаватель",
        }),
      ],
    },
  },
  {
    path: "admin/import-groups",
    method: "POST",
    allowed: ADMIN,
    denied: STUDENT,
    needsSession: true,
    body: { rows: [importRow({ Группа: "SEC-1", Курс: "1" })] },
  },
  {
    path: "admin/invite",
    method: "POST",
    allowed: ADMIN,
    denied: TEACHER,
    needsSession: true,
    body: { kind: "students", ids: ["ST-1"] },
  },
  {
    path: "ai/blink",
    method: "POST",
    allowed: STUDENT,
    denied: ADMIN,
    needsSession: true,
    body: { question: "что такое граф", subjects: [] },
  },
  {
    path: "ai/generate-test",
    method: "GET",
    allowed: TEACHER,
    denied: STUDENT,
    needsSession: true,
  },
  {
    path: "ai/generate-test",
    method: "POST",
    allowed: TEACHER,
    denied: STUDENT,
    needsSession: true,
    body: {
      mode: "generate",
      groupId: "G",
      subjectId: "S",
      subject: "Физика",
      sourceText: "x".repeat(400),
      count: 5,
      difficulty: "medium",
      language: "ru",
      type: "single",
    },
  },
  {
    path: "auth/login",
    method: "POST",
    allowed: null,
    denied: null,
    body: { email: "s@blk.edu", password: "wrong-password" },
  },
  {
    path: "auth/password",
    method: "POST",
    allowed: STUDENT,
    denied: null,
    needsSession: true,
    body: { currentPassword: "old-password-1", password: "new-password-1" },
  },
  {
    path: "dev/gemini-ping",
    method: "POST",
    allowed: DEV,
    denied: ADMIN,
    needsSession: true,
  },
  {
    path: "dev/health",
    method: "GET",
    allowed: DEV,
    denied: ADMIN,
    needsSession: true,
  },
  {
    path: "dev/institutions/admin",
    method: "POST",
    allowed: DEV,
    denied: ADMIN,
    needsSession: true,
    body: {
      institutionId: OTHER_INST,
      email: "new.admin@blk.edu",
      fullName: "Новый Админ",
    },
  },
  {
    path: "dev/mfa-reset",
    method: "POST",
    allowed: DEV,
    denied: ADMIN,
    needsSession: true,
    body: { email: "admin@blk.edu" },
  },
  {
    path: "push/dispatch",
    method: "POST",
    allowed: STUDENT,
    denied: DEV,
    needsSession: true,
  },
  {
    path: "admin/certificates/preview",
    method: "POST",
    allowed: ADMIN,
    denied: STUDENT,
    needsSession: true,
    body: { template: PREVIEW_TEMPLATE, fields: PREVIEW_FIELDS },
  },
  {
    path: "certificates",
    method: "POST",
    allowed: STUDENT,
    denied: TEACHER,
    needsSession: true,
    // Попытка подставить чужого студента, номер и хэш — сервер их не берёт
    body: { student_id: "ST-OTHER", number: "2000/000001", pdf_sha256: "0" },
  },
  {
    path: "payments",
    method: "POST",
    allowed: STUDENT,
    denied: TEACHER,
    needsSession: true,
    // Чужая папка и чужой студент в теле — сервер берёт учреждение, uid и код из сессии
    body: {
      planId: "44444444-4444-4444-8444-444444444444",
      amount: 150000,
      paidOn: "2026-10-01",
      path: `${OTHER_INST}/u-other/55555555-5555-4555-8555-555555555555.pdf`,
      fileName: "чек.pdf",
      student_id: "ST-OTHER",
    },
  },
  // Публичная проверка справки: без сессии, но не с чужого сайта
  { path: "verify", method: "GET", allowed: null, denied: null },
  { path: "cron/daily-report", method: "GET", allowed: null, denied: null },
  {
    path: "admin/payments/plans",
    method: "GET",
    allowed: ADMIN,
    denied: TEACHER,
    needsSession: true,
  },
  {
    path: "admin/certificates",
    method: "GET",
    allowed: ADMIN,
    denied: TEACHER,
    needsSession: true,
  },
  {
    path: "admin/payments/receipts",
    method: "GET",
    allowed: ADMIN,
    denied: STUDENT,
    needsSession: true,
  },
  {
    path: "ai/exam-bank",
    method: "GET",
    allowed: TEACHER,
    denied: STUDENT,
    needsSession: true,
  },
  {
    path: "ai/exam-bank",
    method: "POST",
    allowed: TEACHER,
    denied: STUDENT,
    needsSession: true,
    body: {
      examId: "33333333-3333-4333-8333-333333333333",
      mode: "answers",
      jobStart: true,
      jobSize: 1,
      questions: [{ text: "2 + 2?", options: ["3", "4"] }],
    },
  },
];

const route = (path: string, method = "POST") =>
  ROUTES.find((r) => r.path === path && r.method === method)!;

const handler = (path: string, method: string) =>
  (h.route(path) as Record<string, Handler>)[method];

async function call(
  rc: RouteCase,
  session: Session | null,
  opts: Parameters<typeof h.request>[2] = {},
) {
  h.setSession(session);
  return h.respond(
    await handler(
      rc.path,
      rc.method,
    )(h.request(rc.method, `/api/${rc.path}`, { body: rc.body, ...opts })),
  );
}

/** Секретным ключом в базу не ходили и Gemini не звали. */
function untouched() {
  assert.deepEqual(
    h.adminCalls().map((c) => c.name),
    [],
    "секретный ключ использован",
  );
  assert.equal(h.geminiCalls().length, 0, "Gemini вызван");
}

beforeEach(() => h.reset());

/** Ключ сайта Turnstile на время теста (turnstileSiteKey() читает env при вызове). */
async function withSiteKey<T>(key: string | undefined, fn: () => Promise<T>) {
  const prev = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (key === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = key;
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = prev;
  }
}

describe("каждый маршрут /api/* — в матрице", () => {
  it("список ROUTES совпадает с app/api/**/route.ts", () => {
    const root = join(__dirname, "..", "app", "api");
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (name === "route.ts")
          found.push(relative(root, dir).replace(/\\/g, "/"));
      }
    };
    walk(root);
    assert.deepEqual(
      [...new Set(ROUTES.map((r) => r.path))].sort(),
      found.sort(),
    );
  });
});

for (const rc of ROUTES) {
  describe(`${rc.method} /api/${rc.path}`, () => {
    if (rc.needsSession)
      it("без сессии — 401", async () => {
        const r = await call(rc, null);
        assert.equal(r.status, 401, JSON.stringify(r.json));
        untouched();
      });
    if (rc.denied)
      it(`роль ${rc.denied.role} — 403`, async () => {
        const r = await call(rc, rc.denied);
        assert.equal(r.status, 403, JSON.stringify(r.json));
        untouched();
      });
    it("Origin чужого сайта — 403", async () => {
      const r = await call(rc, rc.allowed, { origin: "https://evil.example" });
      assert.equal(r.status, 403, JSON.stringify(r.json));
      untouched();
    });
    it("Origin: null (sandbox-iframe, file://) — 403, не 500", async () => {
      const r = await call(rc, rc.allowed, { origin: "null" });
      assert.equal(r.status, 403, JSON.stringify(r.json));
      untouched();
    });
    if (rc.allowed && rc.allowed.role !== "developer")
      it("сессия без 2FA (aal1, база — PT401) — 401", async () => {
        const r = await call(rc, pending(rc.allowed!));
        assert.equal(r.status, 401, JSON.stringify(r.json));
        untouched();
      });
    if (rc.allowed?.role === "developer")
      it("разработчик без 2FA (aal1) — 401", async () => {
        const r = await call(rc, { ...DEV, aal: "aal1" });
        assert.equal(r.status, 401, JSON.stringify(r.json));
        untouched();
      });
  });
}

describe("чужие id в теле запроса", () => {
  it("invite: записи другого учреждения не находятся — письма нет", async () => {
    h.table("students", [
      {
        id: "ST-1",
        institution_id: OTHER_INST,
        full_name: "Чужой",
        email: "x@other.kz",
        profile_id: null,
      },
    ]);
    const r = await call(ROUTES[2], ADMIN);
    assert.equal(r.status, 200);
    assert.deepEqual(
      (r.json.results as { status: string }[]).map((x) => x.status),
      ["error"],
    );
    assert.equal(
      h.calls.filter((c) => c.name === "admin.inviteUserByEmail").length,
      0,
    );
    const lookup = h.calls.find(
      (c) => c.client === "admin" && c.name === "students",
    )!;
    assert.deepEqual(
      lookup.filters!.find((f) => f[1] === "institution_id"),
      ["eq", "institution_id", INST],
    );
  });

  it("import: учреждение из тела игнорируется — запись под сессией, журнал своего учреждения", async () => {
    // Кафедра строки — из справочника учреждения (под сессией админа)
    h.table("departments", [{ name: "Математика" }]);
    const r = await call(ROUTES[0], ADMIN, {
      body: {
        ...(ROUTES[0].body as object),
        institution_id: OTHER_INST,
        institutionId: OTHER_INST,
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const insert = h.calls.find((c) => c.name === "teachers.insert")!;
    assert.equal(
      insert.client,
      "session",
      "строки пишутся под сессией админа (RLS)",
    );
    assert.ok(!JSON.stringify(insert.payload).includes(OTHER_INST));
    const audit = h.calls.find((c) => c.name === "audit_log.insert")!;
    assert.equal(
      (audit.payload as { institution_id: string }).institution_id,
      INST,
    );
  });

  it("import студентов: группа другого учреждения не видна — строка пропущена", async () => {
    h.table("groups", []);
    h.rpc("import_students", (args) => ({
      data: {
        added: (args.p_students as { row: number }[]).map((s) => s.row),
        failed: [],
        groups: [],
      },
      error: null,
    }));
    const r = await call(ROUTES[0], ADMIN, {
      body: {
        kind: "students",
        groups: { create: false },
        rows: [
          importRow({
            ФИО: "Чужой Ч. Ч.",
            Email: "c@blk.edu",
            Группа: "CS-2401",
          }),
        ],
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json.added as unknown[]).length, 0);
    assert.equal((r.json.skipped as unknown[]).length, 1);
    const rpc = h.calls.find((c) => c.name === "import_students");
    assert.deepEqual(
      rpc ? (rpc.args as { p_students: unknown[] }).p_students : [],
      [],
    );
  });

  it("import-groups: куратор другого учреждения не найден — группы не создаются", async () => {
    h.table("teachers", []);
    const r = await call(ROUTES[1], ADMIN, {
      body: {
        rows: [importRow({ Группа: "SEC-1", Курс: "1", Куратор: "T-001" })],
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal((r.json.added as unknown[]).length, 0);
    assert.equal(h.calls.filter((c) => c.name === "import_groups").length, 0);
  });

  it("exam-bank: не редактор экзамена — 403, лимит и Gemini не тронуты", async () => {
    h.rpc("exam_bank_editor", () => ({ data: false, error: null }));
    const r = await call(route("ai/exam-bank"), TEACHER);
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "forbidden");
    const check = h.calls.find((c) => c.name === "exam_bank_editor")!;
    assert.equal(check.client, "session");
    assert.equal(h.calls.some((c) => c.name === "take_ai_quota"), false);
    untouched();
  });

  it("exam-bank: больше 20 вопросов в пачке — 400 без лимита", async () => {
    h.rpc("exam_bank_editor", () => ({ data: true, error: null }));
    const body = route("ai/exam-bank").body as { questions: unknown[] };
    const r = await call(route("ai/exam-bank"), TEACHER, {
      body: { ...body, questions: Array.from({ length: 21 }, () => body.questions[0]) },
    });
    assert.equal(r.status, 400);
    assert.equal(h.calls.some((c) => c.name === "take_ai_quota"), false);
    untouched();
  });

  it("generate-test: чужая группа × дисциплина — 403, Gemini не вызван", async () => {
    const r = await call(ROUTES[5], TEACHER, {
      body: {
        ...(ROUTES[5].body as object),
        groupId: "CS-2401",
        subjectId: "algo",
      },
    });
    assert.equal(r.status, 403);
    assert.equal(r.json.code, "forbidden");
    const check = h.calls.find((c) => c.name === "teaches_subject")!;
    assert.equal(
      check.client,
      "session",
      "права проверяет база под сессией преподавателя",
    );
    assert.deepEqual(check.args, {
      p_group_id: "CS-2401",
      p_subject_id: "algo",
    });
    assert.equal(h.geminiCalls().length, 0);
  });

  it("password: userId в теле игнорируется — снимается флаг только своего профиля", async () => {
    h.onSignIn((email, password) =>
      email === STUDENT.email && password === "old-password-1"
        ? {
            data: { session: { access_token: "a" }, user: { id: STUDENT.uid } },
            error: null,
          }
        : {
            data: { session: null },
            error: { code: "invalid_credentials", status: 400 },
          },
    );
    const r = await call(ROUTES[7], STUDENT, {
      body: {
        currentPassword: "old-password-1",
        password: "new-password-1",
        userId: ADMIN.uid,
        id: ADMIN.uid,
      },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const flag = h.calls.find((c) => c.name === "profiles.update")!;
    assert.equal(flag.client, "admin");
    assert.deepEqual(flag.payload, { must_change_password: false });
    assert.deepEqual(
      flag.filters!.find((f) => f[1] === "id"),
      ["eq", "id", STUDENT.uid],
    );
  });

  it("password: неверный текущий пароль — пароль не меняется, флаг не снимается", async () => {
    const r = await call(ROUTES[7], STUDENT);
    assert.equal(r.status, 400);
    assert.equal(h.calls.filter((c) => c.name === "updateUser").length, 0);
    assert.equal(h.adminCalls().length, 0);
  });

  it("password: проверка текущего — с captchaToken; CAPTCHA не пройдена — пароль не меняется", async () => {
    h.onSignIn(() => ({
      data: { session: null },
      error: { code: "captcha_failed", status: 400, message: "captcha" },
    }));
    const r = await withSiteKey("1x00000000000000000000BB", () =>
      call(ROUTES[7], STUDENT, {
        body: {
          currentPassword: "old-password-1",
          password: "new-password-1",
          captchaToken: "XXXX.DUMMY.TOKEN.XXXX",
        },
      }),
    );
    assert.equal(r.status, 400);
    assert.match(String(r.json.error), /проверку безопасности/);
    const probe = h.calls.find((c) => c.name === "signInWithPassword")!;
    assert.equal(
      (probe.args as { captchaToken?: string }).captchaToken,
      "XXXX.DUMMY.TOKEN.XXXX",
    );
    assert.equal(h.calls.filter((c) => c.name === "updateUser").length, 0);
    assert.equal(h.adminCalls().length, 0);
  });

  it("password: слабый пароль (< 8, равен email) — отказ до проверки текущего", async () => {
    for (const password of ["short1", STUDENT.email!, "s"]) {
      h.reset();
      const r = await call(ROUTES[7], STUDENT, {
        body: { currentPassword: "old-password-1", password },
      });
      assert.equal(r.status, 400, password);
      assert.equal(
        h.calls.filter((c) => c.name === "signInWithPassword").length,
        0,
      );
    }
  });

  it("dev/institutions/admin: несуществующее учреждение — 404, аккаунт не создаётся", async () => {
    h.table("institutions", [{ id: INST }]);
    const r = await call(ROUTES[10], DEV);
    assert.equal(r.status, 404);
    assert.equal(
      h.calls.filter((c) => c.name === "admin.createUser").length,
      0,
    );
  });

  it("dev/institutions/admin: не uuid — 400 до секретного ключа", async () => {
    const r = await call(ROUTES[10], DEV, {
      body: { institutionId: "1 or 1=1", email: "a@b.kz" },
    });
    assert.equal(r.status, 400);
    assert.equal(h.adminCalls().length, 0);
  });

  it("dev/mfa-reset: 2FA разработчика не сбрасывается", async () => {
    h.table("profiles", [
      { id: "u-dev2", role: "developer", email: "dev2@blk.edu" },
    ]);
    // requireDeveloper читает is_developer через RPC, профиль — admin-клиент
    const r = await call(ROUTES[11], DEV, { body: { email: "dev2@blk.edu" } });
    assert.equal(r.status, 403);
    assert.equal(
      h.calls.filter((c) => c.name.startsWith("admin.mfa")).length,
      0,
    );
  });

  it("dev/health: значения переменных окружения не отдаются", async () => {
    const r = await call(ROUTES[9], DEV);
    assert.equal(r.status, 200);
    const text = JSON.stringify(r.json);
    for (const secret of [
      h.SECRET_KEY,
      h.GEMINI_KEY,
      h.PUSH_SECRET,
      h.PUBLISHABLE_KEY,
    ])
      assert.ok(!text.includes(secret), "в ответе значение секрета");
    const env = r.json.env as {
      key: string;
      set: unknown;
      required: unknown;
    }[];
    assert.ok(
      env.length > 0 &&
        env.every(
          (v) => typeof v.set === "boolean" && typeof v.required === "boolean",
        ),
    );
    assert.deepEqual(Object.keys(env[0]).sort(), ["key", "required", "set"]);
  });
});

describe("вход: ответ не раскрывает email, лимит попыток", () => {
  const login = ROUTES[6];

  it("нет такого email и неверный пароль — одинаковый ответ", async () => {
    h.onSignIn(() => ({
      data: { session: null, user: null },
      error: {
        code: "invalid_credentials",
        status: 400,
        message: "Invalid login credentials",
      },
    }));
    const a = await call(login, null, {
      body: { email: "nobody@blk.edu", password: "x-password" },
    });
    const b = await call(login, null, {
      body: { email: "s@blk.edu", password: "x-password" },
    });
    assert.equal(a.status, 400);
    assert.deepEqual([a.status, a.json], [b.status, b.json]);
  });

  it("лимит исчерпан — 429 с Retry-After, пароль в Auth не проверяется", async () => {
    h.rpc("login_throttle_check", () => ({ data: 840, error: null }));
    const r = await call(login, null);
    assert.equal(r.status, 429);
    assert.equal(r.headers.get("retry-after"), "840");
    assert.equal(
      h.calls.filter((c) => c.name === "signInWithPassword").length,
      0,
    );
  });

  it("неудача записывается; в базу — только HMAC, без email и IP", async () => {
    await call(login, null, {
      body: { email: "s@blk.edu", password: "wrong-password" },
      headers: { "x-forwarded-for": "203.0.113.7" },
    });
    const record = h.calls.find((c) => c.name === "login_throttle_record")!;
    const args = record.args as Record<string, unknown>;
    assert.equal(args.p_success, false);
    for (const key of ["p_ip", "p_pair"])
      assert.match(String(args[key]), /^[0-9a-f]{64}$/);
    const all = JSON.stringify(h.calls.filter((c) => c.kind === "rpc"));
    assert.ok(!all.includes("s@blk.edu") && !all.includes("203.0.113.7"));
  });

  it("captchaToken уходит в signInWithPassword; без него — вход как раньше", async () => {
    await call(login, null, {
      body: {
        email: "s@blk.edu",
        password: "wrong-password",
        captchaToken: "XXXX.DUMMY.TOKEN.XXXX",
      },
    });
    const withToken = h.calls.find((c) => c.name === "signInWithPassword")!;
    assert.equal(
      (withToken.args as { captchaToken?: string }).captchaToken,
      "XXXX.DUMMY.TOKEN.XXXX",
    );
    h.reset();
    await call(login, null, {
      body: { email: "s@blk.edu", password: "wrong-password", captchaToken: 1 },
    });
    const without = h.calls.find((c) => c.name === "signInWithPassword")!;
    assert.equal(
      (without.args as { captchaToken?: string }).captchaToken,
      undefined,
    );
  });

  const captchaRejected = () =>
    h.onSignIn(() => ({
      data: { session: null, user: null },
      error: {
        code: "captcha_failed",
        status: 400,
        message:
          "captcha protection: request disallowed (timeout-or-duplicate)",
      },
    }));

  it("CAPTCHA не пройдена — 400 captcha_failed, неудачей входа не считается", async () => {
    captchaRejected();
    const r = await withSiteKey("1x00000000000000000000BB", () =>
      call(login, null, {
        body: { email: "s@blk.edu", password: "x-password", captchaToken: "t" },
      }),
    );
    assert.equal(r.status, 400);
    assert.equal(r.json.code, "captcha_failed");
    assert.equal(
      h.calls.filter((c) => c.name === "login_throttle_record").length,
      0,
    );
  });

  it("Supabase требует CAPTCHA, а ключа сайта нет — 503 «не настроена», в логе — что чинить", async () => {
    captchaRejected();
    const r = await withSiteKey(undefined, () =>
      call(login, null, {
        body: { email: "s@blk.edu", password: "x-password" },
      }),
    );
    assert.equal(r.status, 503);
    assert.equal(r.json.code, "unavailable");
    assert.match(String(r.json.error), /не настроена проверка безопасности/);
    assert.equal(
      h.calls.filter((c) => c.name === "login_throttle_record").length,
      0,
      "ошибка настройки — не неудача входа",
    );
    const text = h.logs.join("\n");
    assert.match(text, /NEXT_PUBLIC_TURNSTILE_SITE_KEY не задан/);
    assert.ok(!text.includes("s@blk.edu") && !text.includes("x-password"));
  });

  it("в логах нет пароля и email", async () => {
    h.onSignIn(() => ({
      data: { session: null },
      error: { code: "unexpected", status: 503 },
    }));
    await call(login, null, {
      body: { email: "secret.person@blk.edu", password: "Pa$$w0rd-secret" },
    });
    const text = h.logs.join("\n");
    assert.ok(
      !text.includes("Pa$$w0rd-secret") &&
        !text.includes("secret.person@blk.edu"),
      text,
    );
  });
});

describe("справки: предпросмотр шаблона", () => {
  const preview = () => route("admin/certificates/preview");

  it("админ получает PDF-образец; секретный ключ не нужен, печать — из своей папки", async () => {
    const r = await call(preview(), ADMIN);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.headers.get("content-type"), "application/pdf");
    untouched();
    assert.ok(
      h.calls.some(
        (c) =>
          c.client === "session" &&
          c.name === "certificate-assets.download" &&
          c.args === `${INST}/stamp.png`,
      ),
    );
  });

  it("печать из папки другого учреждения — 403, Storage не читается", async () => {
    const r = await call(preview(), ADMIN, {
      body: {
        template: { ...PREVIEW_TEMPLATE, stampPath: `${OTHER_INST}/stamp.png` },
        fields: PREVIEW_FIELDS,
      },
    });
    assert.equal(r.status, 403, JSON.stringify(r.json));
    assert.ok(!h.calls.some((c) => c.kind === "storage"));
    untouched();
  });

  it("неизвестное поле в шаблоне ({ИИН}) — 400", async () => {
    const r = await call(preview(), ADMIN, {
      body: {
        template: { ...PREVIEW_TEMPLATE, body: "ИИН {ИИН}" },
        fields: PREVIEW_FIELDS,
      },
    });
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.ok(String(r.json.error).includes("неизвестные поля: {ИИН}"));
  });
});

describe("справки: выдача студенту", () => {
  const issue = () => route("certificates");
  const CERT_ID = "33333333-3333-4333-8333-333333333333";
  const issuedRow = {
    id: CERT_ID,
    institution_id: INST,
    number: "2026/000007",
    code: "7K3QXW9M2PZR4TB8HC6D",
    issued_at: "2026-10-30T09:00:00Z",
    status: "valid",
    student_id: "ST-1",
    student_name: "Мансур Бақытжан Ерланович",
    group_id: "ИС 2-23",
    fields: { ...PREVIEW_FIELDS, number: "2026/000007" },
    template: "Справка выдана {ФИО}.",
    signer_name: "Иванов И. И.",
    signer_position: "Директор",
    stamp_path: null,
    signature_path: null,
    storage_path: null,
    revoked_at: null,
    revoke_reason: null,
  };
  const asStudent = () =>
    h.rpc("current_student_id", (_a, client) => ({
      data: client === "session" ? "ST-1" : null,
      error: null,
    }));

  it("вставка — под сессией и только со своим student_id; PDF, путь и sha256 — секретным ключом", async () => {
    asStudent();
    const payloads: unknown[] = [];
    h.onInsert("certificates", (payload) => {
      payloads.push(payload);
      return { data: issuedRow, error: null };
    });
    const r = await call(issue(), STUDENT);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(payloads, [{ student_id: "ST-1" }]);
    const insert = h.calls.find((c) => c.name === "certificates.insert")!;
    assert.equal(insert.client, "session");
    const path = `${INST}/${CERT_ID}.pdf`;
    const upload = h.calls.find((c) => c.name === "certificates.upload")!;
    assert.equal(upload.client, "admin");
    assert.equal(upload.args, path);
    const update = h.calls.find((c) => c.name === "certificates.update")!;
    assert.equal(update.client, "admin");
    const { storage_path, pdf_sha256, size_bytes } = update.payload as Record<
      string,
      unknown
    >;
    assert.equal(storage_path, path);
    assert.match(String(pdf_sha256), /^[0-9a-f]{64}$/);
    assert.ok(Number(size_bytes) > 1000);
    assert.equal(
      (r.json.certificate as { number: string }).number,
      "2026/000007",
    );
    assert.ok(
      !JSON.stringify(r.json).includes(issuedRow.code),
      "код проверки в ответе",
    );
  });

  it("база отказала (лимит 10 в день / не настроены) — 409 с её текстом, секретный ключ не используется", async () => {
    asStudent();
    for (const message of [
      "Не больше 10 справок в день — попробуйте завтра",
      "Справки пока не настроены учебной частью",
    ]) {
      h.calls.length = 0;
      h.onInsert("certificates", () => ({
        data: null,
        error: { code: "P0001", message },
      }));
      const r = await call(issue(), STUDENT);
      assert.equal(r.status, 409, JSON.stringify(r.json));
      assert.equal(r.json.error, message);
      untouched();
    }
  });

  it("кабинет не привязан — 403 до вставки", async () => {
    const r = await call(issue(), STUDENT);
    assert.equal(r.status, 403, JSON.stringify(r.json));
    assert.ok(!h.calls.some((c) => c.name === "certificates.insert"));
    untouched();
  });
});

describe("списки админа: страницы на сервере", () => {
  const get = async (path: string, query = "", session: Session = ADMIN) => {
    h.setSession(session);
    return h.respond(
      await handler(path, "GET")(h.request("GET", `/api/${path}${query}`)),
    );
  };
  type Listed = {
    rows: { student: { id: string } }[];
    total: number;
    page: number;
    pageSize: number;
  };
  const PLANS = "admin/payments/plans";
  const planRows = Array.from({ length: 1523 }, (_, i) => ({
    student_id: `ST-${i}`,
    student_name: "Студент",
    group_id: "CS-1",
    funding: "paid",
    plan_id: null,
  }));

  it("планы: страница не больше pageSize, count — всего строк", async () => {
    h.rpc("tuition_plan_rows", () => ({ data: planRows, error: null }));
    const r = await get(PLANS, "?year=2026");
    const body = r.json as unknown as Listed;
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(body.rows.length, 50);
    assert.equal(body.total, 1523);
    assert.equal(body.pageSize, 50);
  });

  it("планы: 1500+ строк — страницы доходят до конца", async () => {
    h.rpc("tuition_plan_rows", () => ({ data: planRows, error: null }));
    const seen = new Set<string>();
    for (let page = 1; page <= 8; page++) {
      const r = await get(PLANS, `?year=2026&page=${page}&pageSize=200`);
      const body = r.json as unknown as Listed;
      assert.ok(body.rows.length <= 200);
      for (const row of body.rows) seen.add(row.student.id);
    }
    assert.equal(seen.size, 1523);
  });

  it("планы: страница за концом — последняя непустая", async () => {
    h.rpc("tuition_plan_rows", () => ({ data: planRows, error: null }));
    const r = await get(PLANS, "?year=2026&page=99");
    const body = r.json as unknown as Listed;
    assert.deepEqual([body.page, body.rows.length], [31, 23]);
  });

  it("планы: фильтры — в базе, порядок однозначный, под сессией админа", async () => {
    h.rpc("tuition_plan_rows", () => ({ data: planRows, error: null }));
    await get(PLANS, "?year=2026&q=Иван&group=CS-1&show=debt");
    const call = h.calls.find((c) => c.name === "tuition_plan_rows")!;
    assert.equal(call.client, "session");
    assert.deepEqual(call.args, {
      p_year: 2026,
      p_query: "Иван",
      p_group: "CS-1",
      p_show: "debt",
    });
    assert.deepEqual(
      call.filters!.filter(([f]) => f === "order").map(([, c]) => c),
      ["group_id", "student_name", "student_id"],
    );
    untouched();
  });

  for (const path of [PLANS, "admin/payments/receipts", "admin/certificates"])
    for (const query of [
      "?year=2026&pageSize=201",
      "?year=2026&page=0",
      "?year=2026&page=abc",
      "?year=2026&pageSize=-1",
    ])
      it(`${path}${query} — 400, в базу не ходим`, async () => {
        const r = await get(path, query);
        assert.equal(r.status, 400, JSON.stringify(r.json));
        assert.ok(
          !h.calls.some(
            (c) =>
              c.kind === "rpc" || (c.kind === "from" && c.name !== "profiles"),
          ),
        );
      });

  it("планы: неверный год и показ — 400", async () => {
    assert.equal((await get(PLANS)).status, 400);
    assert.equal((await get(PLANS, "?year=2026&show=evil")).status, 400);
  });

  it("планы: миграция не применена — понятный текст, не 500", async () => {
    h.rpc("tuition_plan_rows", () => ({
      data: null,
      error: { code: "PGRST202", message: "not found" },
    }));
    const r = await get(PLANS, "?year=2026");
    assert.equal(r.status, 503);
    assert.match(String(r.json.error), /обновления базы данных/);
  });

  it("чеки: только на проверке, старые сверху; поиск и группа — в запросе", async () => {
    h.table(
      "payments",
      Array.from({ length: 1200 }, (_, i) => ({
        id: `p-${i}`,
        status: i % 2 ? "pending" : "confirmed",
        plan_id: "plan-1",
        amount: 100,
        confirmed_amount: null,
        students: { full_name: "Студент", group_id: "CS-1" },
      })),
    );
    const r = await get(
      "admin/payments/receipts",
      '?q=a"b&group=CS-1&pageSize=200',
    );
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const filters = h.calls.find((c) => c.name === "payments")!.filters!;
    assert.deepEqual(
      filters.find(([f]) => f === "eq"),
      ["eq", "status", "pending"],
    );
    assert.ok(
      filters.some(([f, c]) => f === "eq" && c === "students.group_id"),
    );
    assert.deepEqual(
      filters.find(([f]) => f === "or"),
      ["or", "students", 'full_name.ilike."*a\\"b*",id.ilike."*a\\"b*"'],
    );
  });

  it("чеки: count и размер страницы по pending", async () => {
    h.table(
      "payments",
      Array.from({ length: 1500 }, (_, i) => ({
        id: `p-${i}`,
        status: "pending",
        plan_id: "plan-1",
        amount: 100,
        confirmed_amount: null,
        students: { full_name: `Студент ${i}`, group_id: "CS-1" },
      })),
    );
    const r = await get("admin/payments/receipts", "?page=8&pageSize=200");
    const body = r.json as unknown as Listed;
    assert.deepEqual([body.total, body.rows.length], [1500, 100]);
  });

  it("справки: фильтры в запросе, чужой статус — 400", async () => {
    h.table(
      "certificates",
      Array.from({ length: 1100 }, (_, i) => ({
        id: `c-${i}`,
        status: "valid",
        group_id: "CS-1",
      })),
    );
    const r = await get(
      "admin/certificates",
      "?status=valid&year=2026&group=CS-1&q=7",
    );
    const body = r.json as unknown as Listed;
    assert.deepEqual([r.status, body.total, body.rows.length], [200, 1100, 50]);
    const filters = h.calls.find((c) => c.name === "certificates")!.filters!;
    assert.ok(filters.some(([f, c]) => f === "gte" && c === "issued_at"));
    assert.ok(filters.some(([f, c]) => f === "lt" && c === "issued_at"));
    assert.ok(filters.some(([f]) => f === "or"));
    assert.equal((await get("admin/certificates", "?status=evil")).status, 400);
  });
});

describe("оплата: чек студента (POST /api/payments)", () => {
  const PLAN = "44444444-4444-4444-8444-444444444444";
  const FILE = "55555555-5555-4555-8555-555555555555";
  const own = (ext = "pdf") => `${INST}/${STUDENT.uid}/${FILE}.${ext}`;
  const PDF = new TextEncoder().encode("%PDF-1.7\n%чек\n");
  const submit = (path: string) =>
    call(route("payments"), STUDENT, {
      body: {
        planId: PLAN,
        amount: 150000,
        paidOn: "2026-10-01",
        path,
        fileName: "чек.pdf",
      },
    });
  const asStudent = () =>
    h.rpc("current_student_id", (_a, client) => ({
      data: client === "session" ? "ST-1" : null,
      error: null,
    }));

  it("файл из чужой папки — 403 до скачивания и вставки", async () => {
    asStudent();
    const r = await call(route("payments"), STUDENT);
    assert.equal(r.status, 403, JSON.stringify(r.json));
    untouched();
  });

  it("тип — по содержимому: HTML с расширением .pdf — 400, файл удаляется, строки нет", async () => {
    asStudent();
    h.storageFile(
      "payment-receipts",
      own(),
      new TextEncoder().encode("<html><script>alert(1)</script>"),
    );
    const r = await submit(own());
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.match(String(r.json.error), /PDF, JPEG или PNG/);
    assert.ok(
      !h.storageFiles().includes(`payment-receipts/${own()}`),
      "файл не удалён",
    );
    assert.ok(!h.calls.some((c) => c.name === "payments.insert"));
  });

  it("PNG под расширением .pdf — 400 (расширение пути — по настоящему типу)", async () => {
    asStudent();
    h.storageFile(
      "payment-receipts",
      own(),
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]),
    );
    const r = await submit(own());
    assert.equal(r.status, 400, JSON.stringify(r.json));
  });

  it("больше 5 МБ — 400, файл удаляется", async () => {
    asStudent();
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(PDF);
    h.storageFile("payment-receipts", own(), big);
    const r = await submit(own());
    assert.equal(r.status, 400, JSON.stringify(r.json));
    assert.match(String(r.json.error), /5 МБ/);
    assert.ok(!h.storageFiles().includes(`payment-receipts/${own()}`));
  });

  it("верный PDF: вставка секретным ключом, студент и учреждение — из сессии, тип и размер — по файлу", async () => {
    asStudent();
    h.storageFile("payment-receipts", own(), PDF);
    const payloads: unknown[] = [];
    h.onInsert("payments", (payload) => {
      payloads.push(payload);
      return { data: { id: "p-1", status: "pending" }, error: null };
    });
    const r = await submit(own());
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const insert = h.calls.find((c) => c.name === "payments.insert")!;
    assert.equal(insert.client, "admin");
    assert.deepEqual(payloads, [
      {
        institution_id: INST,
        student_id: "ST-1",
        plan_id: PLAN,
        amount: 150000,
        paid_on: "2026-10-01",
        storage_path: own(),
        file_name: "чек.pdf",
        size_bytes: PDF.length,
        mime_type: "application/pdf",
        submitted_by: STUDENT.uid,
      },
    ]);
  });

  it("база отказала (лимит) — 409 с её текстом, файл удаляется", async () => {
    asStudent();
    h.storageFile("payment-receipts", own(), PDF);
    const message =
      "Не больше 5 чеков на проверке — дождитесь решения учебной части";
    h.onInsert("payments", () => ({
      data: null,
      error: { code: "P0001", message },
    }));
    const r = await submit(own());
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.equal(r.json.error, message);
    assert.ok(!h.storageFiles().includes(`payment-receipts/${own()}`));
  });

  it("дата в будущем — 400 до обращения к файлу", async () => {
    asStudent();
    const r = await call(route("payments"), STUDENT, {
      body: {
        planId: PLAN,
        amount: 150000,
        paidOn: "2999-01-01",
        path: own(),
        fileName: "чек.pdf",
      },
    });
    assert.equal(r.status, 400, JSON.stringify(r.json));
    untouched();
  });

  it("кабинет не привязан — 403 до скачивания", async () => {
    h.storageFile("payment-receipts", own(), PDF);
    const r = await submit(own());
    assert.equal(r.status, 403, JSON.stringify(r.json));
    untouched();
  });
});

describe("справки: проверка подлинности (GET /api/verify, /verify/<код>)", () => {
  const CODE = "7K3QXW9M2PZR4TB8HC6D";
  const verify = async (code: string, ip = "203.0.113.7") => {
    const { GET } = h.route<{ GET: Handler }>("verify");
    return h.respond(
      await GET(
        h.request("GET", `/api/verify?code=${encodeURIComponent(code)}`, {
          headers: { "x-forwarded-for": ip },
        }),
      ),
    );
  };

  it("найдена: только учреждение, номер, дата, ФИО с маской, статус — даже если база отдаст больше", async () => {
    h.rpc("verify_certificate", () => ({
      data: {
        status: "valid",
        institution: "Колледж",
        number: "2026/000007",
        issued_at: "2026-10-30",
        name: "Бақытжан М. Е.",
        student_id: "ST-1",
        full_name: "Мансур Бақытжан Ерланович",
      },
      error: null,
    }));
    const r = await verify(CODE.toLowerCase().replace(/(.{4})/g, "$1-"));
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, {
      status: "valid",
      institution: "Колледж",
      number: "2026/000007",
      issuedAt: "2026-10-30",
      name: "Бақытжан М. Е.",
    });
    const call = h.calls.find((c) => c.name === "verify_certificate")!;
    assert.equal(call.client, "admin");
    const args = call.args as { p_code: string; p_key: string };
    assert.equal(args.p_code, CODE);
    // Ключ лимита — HMAC, сырого IP в базе нет
    assert.match(args.p_key, /^[0-9a-f]{64}$/);
    assert.ok(!args.p_key.includes("203.0.113.7"));
  });

  it("аннулирована — статус revoked", async () => {
    h.rpc("verify_certificate", () => ({
      data: {
        status: "revoked",
        institution: "Колледж",
        number: "2026/000007",
        issued_at: "2026-10-30",
        name: "Бақытжан М. Е.",
      },
      error: null,
    }));
    const r = await verify(CODE);
    assert.equal(r.status, 200);
    assert.equal(r.json.status, "revoked");
  });

  it("неизвестный код — 404 «Справка не найдена»; не код вовсе — без запроса к базе", async () => {
    h.rpc("verify_certificate", () => ({
      data: { status: "not_found" },
      error: null,
    }));
    const r = await verify(CODE);
    assert.equal(r.status, 404);
    assert.equal(r.json.error, "Справка не найдена");
    h.calls.length = 0;
    const junk = await verify("../../etc/passwd' or 1=1");
    assert.equal(junk.status, 404);
    assert.equal(h.calls.length, 0);
  });

  it("лимит частоты — 429 с Retry-After, без данных справки", async () => {
    h.rpc("verify_certificate", () => ({
      data: { status: "rate_limited", wait: 42 },
      error: null,
    }));
    const r = await verify(CODE);
    assert.equal(r.status, 429);
    assert.equal(r.headers.get("retry-after"), "42");
    assert.equal(r.json.number, undefined);
  });

  it("страница /verify/<код> — та же проверка (verifyCertificate) и noindex", () => {
    const page = readFileSync(
      join(__dirname, "..", "app", "verify", "[code]", "page.tsx"),
      "utf8",
    );
    assert.ok(page.includes("verifyCertificate(code, clientIp("));
    const meta = readFileSync(
      join(__dirname, "..", "app", "verify", "metadata.ts"),
      "utf8",
    );
    assert.ok(meta.includes("robots: { index: false, follow: false }"));
  });
});

describe("push/dispatch: секрет", () => {
  it("GET без Bearer и с неверным — 401; с верным — проходит проверку", async () => {
    const get = handler("push/dispatch", "GET");
    const send = async (auth?: string) =>
      h.respond(
        await get(
          h.request("GET", "/api/push/dispatch", {
            headers: auth ? { authorization: auth } : {},
          }),
        ),
      );
    assert.equal((await send()).status, 401);
    assert.equal((await send("Bearer wrong-secret-wrong-secret")).status, 401);
    assert.equal((await send(`Bearer ${h.PUSH_SECRET}x`)).status, 401);
    // VAPID не задан — 503 «не настроен»: значит, доступ прошёл
    assert.equal((await send(`Bearer ${h.PUSH_SECRET}`)).status, 503);
  });

  it("POST с верным x-push-secret — без сессии и с чужого Origin (pg_net)", async () => {
    const r = await call(ROUTES[12], null, {
      origin: null,
      headers: { "x-push-secret": h.PUSH_SECRET },
    });
    assert.equal(r.status, 503);
  });
});

describe("cron/daily-report: CRON_SECRET («Telegram-дежурный»)", () => {
  const get = handler("cron/daily-report", "GET");
  const send = async (auth?: string, query = "") =>
    h.respond(
      await get(
        h.request("GET", `/api/cron/daily-report${query}`, {
          headers: auth ? { authorization: auth } : {},
        }),
      ),
    );

  it("без Bearer и с неверным — 401, базу не трогает", async () => {
    assert.equal((await send()).status, 401);
    assert.equal((await send("Bearer wrong-secret-wrong-secret")).status, 401);
    assert.equal((await send(`Bearer ${h.PUSH_SECRET}x`)).status, 401);
    assert.equal(h.adminCalls().length, 0);
  });

  it("верный, но бот не настроен — 503 без отправки", async () => {
    assert.equal((await send(`Bearer ${h.PUSH_SECRET}`)).status, 503);
    assert.equal(h.fetches.filter((f) => f.url.includes("telegram")).length, 0);
  });

  it("?dry=1 — тексты сводки в ответе, в Telegram ничего", async () => {
    const zero = { groups: 0 };
    h.rpc("telegram_platform_stats", () => ({ data: { institutions: [], server_errors: [] }, error: null }));
    h.rpc("telegram_pilot_stats", () => ({ data: zero, error: null }));
    h.rpc("telegram_login_progress", () => ({ data: [], error: null }));
    const r = await send(`Bearer ${h.PUSH_SECRET}`, "?dry=1&weekly=1");
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const { messages } = r.json as { messages: string[] };
    assert.equal(messages.length, 2);
    assert.match(messages[0], /Утренняя сводка/);
    assert.match(messages[1], /Неделя/);
    assert.equal(h.fetches.filter((f) => f.url.includes("telegram")).length, 0);
  });
});
