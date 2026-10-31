/**
 * Безопасность без сети и браузера: редиректы, пароли, лимиты ИИ (маршрут
 * Blink с подменённой базой и Gemini), логи без личных данных, push на
 * экране блокировки, журнал входов, порядок теста, таймаут неактивности,
 * типы и размеры файлов, XSS в компонентах и печатном отчёте, голосовой
 * режим Blink выключен (микрофон не запрашивается), CSP и Turnstile без
 * ключа и с ключом, ссылки из писем (/auth/confirm).
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { beforeEach, describe, it, mock } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as h from "./support/route-harness";
import { deviceLabel } from "../lib/auth/device";
import { IDLE_LIMIT_MS, idleState } from "../lib/auth/idle";
import { MAX_PASSWORD, passwordError } from "../lib/auth/password";
import { FILE_MAX_MB, FILE_TYPES, storageContentType } from "../lib/data/files";
import { NextRequest } from "next/server";
import {
  canRequestNewLink,
  EMAIL_LINK_TYPES,
  LINK_ERROR_TITLE,
  linkErrorText,
  linkFailure,
  type EmailLinkType,
} from "../lib/auth/email-link";
import { bodyCaptchaToken, isCaptchaFailure } from "../lib/auth/turnstile";
import { lockScreenText, pushUrl } from "../lib/push/shared";
import { contentSecurityPolicy } from "../lib/security/csp";
import { logError, redact } from "../lib/supabase/errors";
import { safeNext, sameOriginPath } from "../lib/supabase/home";
import { shuffled } from "../components/student/test-order";
import type { ActiveTest, Assignment } from "../components/student/data";
import type { InboxItem } from "../lib/data/types";

const root = join(__dirname, "..");

/** Исходники приложения (app, components, lib и service worker) с путями от корня. */
function appSources() {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(tsx?|mjs|js)$/.test(name)) files.push(p);
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(join(root, dir));
  files.push(join(root, "public/sw.js"));
  return files.map((file) => ({
    rel: relative(root, file).replace(/\\/g, "/"),
    text: readFileSync(file, "utf8"),
  }));
}

describe("safeNext: возврат после входа только на свой сайт", () => {
  const rejected = [
    "/%09/evil.com",
    "/%0a/evil.com",
    "/%0d//evil.com",
    "/%5cevil.com",
    "/%2f/evil.com",
    "/\\evil.com",
    "/\t/evil.com",
    "//evil.com",
    "///evil.com",
    "https://evil.com",
    "http:/evil.com",
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "evil.com",
    "",
    null,
    undefined,
    "/login",
    "/login?next=/dev",
    "/LOGIN",
  ];
  for (const next of rejected)
    it(`${JSON.stringify(next)} — null`, () =>
      assert.equal(safeNext(next), null));

  for (const next of [
    "/m/attend?t=abc",
    "/student",
    "/dev",
    "/teacher#gradebook",
    "/groups?q=%D0%98%D0%A1%202-23",
  ])
    it(`${next} — разрешён`, () => assert.equal(safeNext(next), next));

  it("sameOriginPath пропускает /login (для страницы техработ), safeNext — нет", () => {
    assert.equal(sameOriginPath("/login"), "/login");
    assert.equal(safeNext("/login"), null);
  });
});

describe("правила пароля (passwordError)", () => {
  it("короче 8 символов — отказ", () => {
    for (const p of ["", "1", "1234567", "Ab1!xyz"])
      assert.ok(passwordError(p), p);
  });
  it("равен email или его части до @ (без учёта регистра и пробелов) — отказ", () => {
    assert.ok(passwordError("ivan.petrov@blk.edu", "ivan.petrov@blk.edu"));
    assert.ok(passwordError("IVAN.PETROV@BLK.EDU", "ivan.petrov@blk.edu"));
    assert.ok(passwordError("ivan.petrov", "Ivan.Petrov@blk.edu"));
    assert.ok(passwordError(" ivan.petrov ", "ivan.petrov@blk.edu"));
  });
  it("длиннее 72 байт (bcrypt) — отказ, кириллица считается байтами", () => {
    assert.ok(passwordError("a".repeat(MAX_PASSWORD + 1)));
    assert.ok(passwordError("ж".repeat(37)));
    assert.equal(passwordError("ж".repeat(36)), null);
  });
  it("8+ символов, не email — подходит", () => {
    assert.equal(passwordError("12345678"), null);
    assert.equal(passwordError("correct horse", "ivan.petrov@blk.edu"), null);
  });
});

describe("лимиты ИИ: отказ без вызова Gemini (маршрут Blink, база и Gemini — подмена)", () => {
  const STUDENT: h.Session = {
    uid: "u-st",
    role: "student",
    institutionId: "inst-1",
  };
  const TEACHER: h.Session = {
    uid: "u-te",
    role: "teacher",
    institutionId: "inst-1",
  };
  const blink = () => h.route("ai/blink").POST;
  const ask = async () =>
    h.respond(
      await blink()(
        h.request("POST", "/api/ai/blink", {
          body: { question: "что такое граф", subjects: ["Алгоритмы"] },
        }),
      ),
    );
  /** take_ai_quota как в базе: perHour / perDay, все вызовы — за последний час */
  const quota = (perHour: number, perDay: number, earlierToday = 0) => {
    let hour = 0;
    let day = earlierToday;
    h.rpc("take_ai_quota", () => {
      if (hour >= perHour)
        return {
          data: { ok: false, reason: "hour", retry_after: 1200 },
          error: null,
        };
      if (day >= perDay)
        return {
          data: { ok: false, reason: "day", retry_after: 7200 },
          error: null,
        };
      hour++;
      day++;
      return { data: { ok: true }, error: null };
    });
  };

  beforeEach(() => h.reset());

  it("студент: 30 вопросов за час — к Gemini, 31-й — 429 «limit» без вызова", async () => {
    h.setSession(STUDENT);
    quota(30, 100);
    for (let i = 0; i < 30; i++)
      assert.notEqual((await ask()).status, 429, `вопрос ${i + 1}`);
    const asked = h.geminiCalls().length;
    assert.ok(asked >= 30, `к Gemini ушло ${asked}`);
    const r = await ask();
    assert.equal(r.status, 429);
    assert.equal(r.json.code, "limit");
    assert.match(
      String(r.json.error),
      /^Лимит сообщений исчерпан\. Попробуй позже\. Снова можно через \d+ мин\.$/,
    );
    assert.equal(h.geminiCalls().length, asked, "31-й вопрос дошёл до Gemini");
  });

  it("студент: 101-й вопрос за сутки — 429 «limit» без вызова", async () => {
    h.setSession(STUDENT);
    quota(30, 100, 99);
    assert.notEqual((await ask()).status, 429, "100-й вопрос");
    const asked = h.geminiCalls().length;
    const r = await ask();
    assert.equal(r.status, 429);
    assert.match(
      String(r.json.error),
      /^Лимит сообщений исчерпан\. Попробуй позже\. Снова можно через \d+ ч\.$/,
    );
    assert.equal(h.geminiCalls().length, asked);
  });

  it("преподаватель: 61-й за час — отказ", async () => {
    h.setSession(TEACHER);
    quota(60, 200);
    for (let i = 0; i < 60; i++) await ask();
    const asked = h.geminiCalls().length;
    assert.equal((await ask()).status, 429);
    assert.equal(h.geminiCalls().length, asked);
  });

  it("чаще раза в 3 с — 429 «cooldown»; сбой проверки лимита — 503 без Gemini", async () => {
    h.setSession(STUDENT);
    h.rpc("take_ai_quota", () => ({
      data: { ok: false, reason: "cooldown", retry_after: 2 },
      error: null,
    }));
    let r = await ask();
    assert.deepEqual([r.status, r.json.code], [429, "cooldown"]);
    h.rpc("take_ai_quota", () => ({
      data: null,
      error: { code: "57014", message: "timeout" },
    }));
    r = await ask();
    assert.equal(r.status, 503);
    assert.equal(h.geminiCalls().length, 0);
  });

  it("у студента идёт тест — 403 «test_in_progress», лимит не тратится, Gemini не зовётся", async () => {
    h.setSession(STUDENT);
    h.table("tests", [{ id: "t1", status: "active" }]);
    h.rpc("test_attempt", () => ({
      data: { remaining_sec: 300 },
      error: null,
    }));
    const r = await ask();
    assert.deepEqual([r.status, r.json.code], [403, "test_in_progress"]);
    assert.equal(h.calls.filter((c) => c.name === "take_ai_quota").length, 0);
    assert.equal(h.geminiCalls().length, 0);
  });

  it("в Gemini — вопрос и названия дисциплин, без id пользователя и учреждения", async () => {
    h.setSession({ ...STUDENT, email: "student.private@blk.edu" });
    await ask();
    const body = h.geminiCalls()[0]?.body ?? "";
    assert.match(body, /граф/);
    for (const leak of ["u-st", "inst-1", "student.private@blk.edu"])
      assert.ok(!body.includes(leak), leak);
    assert.ok(
      !h.geminiCalls()[0].url.includes(h.GEMINI_KEY),
      "ключ Gemini в URL",
    );
  });
});

describe("логи сервера без личных данных (redact / logError)", () => {
  const PII = {
    email: "ivan.petrov+test@blk.edu",
    iin: "990101300009",
    phone1: "+7 (701) 234-56-78",
    phone2: "87012345678",
    phone3: "+7 701 234 56 78",
  };

  it("redact маскирует email, ИИН, телефоны и значения Key (…)=(…)", () => {
    const text = redact(
      `user ${PII.email} ИИН ${PII.iin}, тел. ${PII.phone1} / ${PII.phone2} / ${PII.phone3}; ` +
        `duplicate key value violates unique constraint: Key (email)=(${PII.email}) already exists`,
    );
    for (const value of Object.values(PII))
      assert.ok(!text.includes(value), `${value} в «${text}»`);
    assert.match(text, /\[email\]/);
    assert.match(text, /\[iin\]/);
    assert.match(text, /\[phone\]/);
    assert.match(text, /Key \(email\)=\(…\)/);
  });

  it("redact обрезает до 500 символов", () => {
    assert.equal(redact("x".repeat(2000)).length, 500);
  });

  it("logError пишет только место, текст через redact, код и статус — не сам объект", () => {
    const printed: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void printed.push(args);
    try {
      const error = Object.assign(new Error(`insert failed for ${PII.email}`), {
        code: "23505",
        status: 409,
        details: `Key (iin)=(${PII.iin}) already exists`,
        hint: `call ${PII.phone1}`,
        row: { email: PII.email, iin: PII.iin, password: "Secret-123" },
      });
      logError("test", error);
    } finally {
      console.error = original;
    }
    const text = printed
      .map((a) =>
        a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "),
      )
      .join("\n");
    for (const value of [...Object.values(PII), "Secret-123"])
      assert.ok(!text.includes(value), `${value} в логе: ${text}`);
    assert.ok(
      !printed.flat().some((x) => x instanceof Error),
      "в лог попал объект ошибки",
    );
    assert.match(text, /\[test\]/);
    assert.match(text, /23505/);
  });
});

describe("push: куда ведёт клик (pushUrl)", () => {
  it("админу о чеках на проверке — «Оплата», остальное — кабинет с #n=", () => {
    assert.equal(
      pushUrl("admin", "Mozilla/5.0", "id-1", "payment_review"),
      "/payments",
    );
    assert.equal(
      pushUrl("student", "Mozilla/5.0 (iPhone)", "id-2", "payment"),
      "/m/student#n=id-2",
    );
    assert.match(
      pushUrl("admin", "Mozilla/5.0", "id-3", "support"),
      /#n=id-3$/,
    );
  });
});

describe("push на экране блокировки (lockScreenText)", () => {
  const item = (
    kind: string,
    title: string,
    body: string,
    hideContent = true,
  ) => ({
    kind,
    title,
    body,
    subject: "Философия",
    hideContent,
  });

  for (const [kind, title, body] of [
    ["grade", "Философия: РК1 — 87", "Итог: 91 (A-)"],
    ["lesson_score", "Балл за занятие: 9 из 10", "Философия, 14 октября"],
    [
      "submission_reviewed",
      "Работа проверена: 95 из 100",
      "Комментарий: отлично",
    ],
  ])
    it(`${kind}: без баллов и подробностей`, () => {
      const t = lockScreenText(item(kind, title, body));
      assert.equal(t.title, "Новая оценка по Философия");
      assert.equal(t.body, "");
      assert.ok(!/\d/.test(t.title + t.body), JSON.stringify(t));
    });

  it("работа на доработке — без комментария преподавателя", () => {
    const t = lockScreenText(
      item(
        "submission_reviewed",
        "Работа на доработке",
        "Комментарий: перепишите вывод",
      ),
    );
    assert.deepEqual(t, { title: "Работа на доработке: Философия", body: "" });
  });

  for (const [kind, title, body] of [
    [
      "payment",
      "Оплата подтверждена",
      "Чек на 150 000 ₸ от 01.10.2026 подтверждён.",
    ],
    ["payment", "Чек отклонён", "Чек на 150 000 ₸ отклонён: не видна сумма"],
    ["payment_due", "Скоро платёж", "Платёж 150 000 ₸ до 10.11.2026."],
    [
      "payment_review",
      "Чеки на проверке: 3",
      "Новый чек: Мансур Б. — 150 000 ₸",
    ],
  ])
    it(`${kind}: без суммы и причины`, () => {
      const t = lockScreenText(item(kind, title, body));
      assert.deepEqual(t, { title, body: "" });
    });

  it("без дисциплины — «Новая оценка»", () => {
    assert.deepEqual(
      lockScreenText({ ...item("grade", "РК1 — 87", "x"), subject: null }),
      {
        title: "Новая оценка",
        body: "",
      },
    );
  });

  it("настройка выключена — как в ленте; прочие типы не меняются", () => {
    assert.deepEqual(
      lockScreenText(item("grade", "РК1 — 87", "Итог: 91", false)),
      { title: "РК1 — 87", body: "Итог: 91" },
    );
    assert.deepEqual(
      lockScreenText(item("deadline", "Срок через 3 ч", "Лабораторная 2")),
      {
        title: "Срок через 3 ч",
        body: "Лабораторная 2",
      },
    );
  });
});

describe("журнал входов: устройство без версий (deviceLabel)", () => {
  const cases: [string | null, string][] = [
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36",
      "Chrome · Windows",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0",
      "Edge · Windows",
    ],
    [
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      "Safari · iPhone",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
      "Safari · iPad",
    ],
    [
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15",
      "Safari · macOS",
    ],
    [
      "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
      "Samsung Internet · Android",
    ],
    [
      "Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0",
      "Firefox · Linux",
    ],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 YaBrowser/25.8.0.0 Safari/537.36",
      "Яндекс Браузер · Windows",
    ],
    ["curl/8.5.0", "Неизвестное устройство"],
    ["", "Неизвестное устройство"],
    [null, "Неизвестное устройство"],
  ];
  for (const [ua, label] of cases)
    it(`${label}${ua ? ` ← ${ua.slice(0, 40)}…` : ""}`, () =>
      assert.equal(deviceLabel(ua), label));

  it("в подписи нет версий, IP и длинных строк", () => {
    for (const [ua] of cases) {
      const label = deviceLabel(ua);
      assert.ok(!/\d/.test(label), label);
      assert.ok(label.length <= 40, label);
    }
    assert.equal(
      deviceLabel("<script>alert(1)</script> 203.0.113.7"),
      "Неизвестное устройство",
    );
  });
});

describe("свой порядок теста (shuffled)", () => {
  const test: ActiveTest = {
    id: "t",
    title: "Тест",
    kind: "Обычный",
    subject: "Физика",
    teacher: "Бекова А. М.",
    minutes: 10,
    finished: false,
    questions: [
      { id: "q1", text: "1?", options: ["a", "b", "c", "d"] },
      { id: "q2", text: "2?", options: ["e", "f", "g"] },
      { id: "q3", text: "3?", options: ["h", "i"] },
    ],
  };
  const orderA = [
    { q: "q3", o: [1, 0] },
    { q: "q1", o: [2, 0, 3, 1] },
    { q: "q2", o: [0, 2, 1] },
  ];
  const orderB = [
    { q: "q2", o: [2, 1, 0] },
    { q: "q3", o: [0, 1] },
    { q: "q1", o: [3, 2, 1, 0] },
  ];

  it("показ — по порядку студента; ответы — в исходных индексах (туда и обратно)", () => {
    const s = shuffled(test, orderA)!;
    assert.deepEqual(
      s.test.questions.map((q) => q.id),
      ["q3", "q1", "q2"],
    );
    assert.deepEqual(s.test.questions[1].options, ["c", "a", "d", "b"]);
    for (const q of test.questions)
      for (let original = 0; original < q.options.length; original++) {
        const shown = s.toDisplay(q.id, original);
        assert.equal(s.toOriginal(q.id, shown), original);
        const displayed = s.test.questions.find((x) => x.id === q.id)!.options[
          shown
        ];
        assert.equal(displayed, q.options[original]);
      }
  });

  it("у одного студента — стабильно (тот же порядок → тот же показ), у разных — разный", () => {
    assert.deepEqual(
      shuffled(test, orderA)!.test,
      shuffled(test, structuredClone(orderA))!.test,
    );
    assert.notDeepEqual(
      shuffled(test, orderA)!.test,
      shuffled(test, orderB)!.test,
    );
  });

  it("порядок не подходит к тесту — исходный (null): чужой вопрос, повтор, не перестановка, другая длина", () => {
    for (const bad of [
      null,
      orderA.slice(0, 2),
      [...orderA.slice(0, 2), { q: "qX", o: [0, 1] }],
      [orderA[0], orderA[0], orderA[2]],
      [orderA[0], { q: "q1", o: [0, 0, 1, 2] }, orderA[2]],
      [orderA[0], { q: "q1", o: [0, 1, 2] }, orderA[2]],
    ])
      assert.equal(shuffled(test, bad), null, JSON.stringify(bad));
  });
});

describe("таймаут неактивности 30 мин (подмена часов)", () => {
  it("активно → за минуту предупреждение → выход; действие в другой вкладке продлевает", () => {
    mock.timers.enable({
      apis: ["Date"],
      now: Date.parse("2026-10-15T09:00:00+05:00"),
    });
    try {
      const start = Date.now();
      assert.equal(idleState(start, null, Date.now()).phase, "active");
      mock.timers.tick(28 * 60_000);
      assert.equal(idleState(start, null, Date.now()).phase, "active");
      mock.timers.tick(60_000 + 1);
      const warn = idleState(start, null, Date.now());
      assert.equal(warn.phase, "warn");
      assert.ok(warn.left > 0 && warn.left < 60_000);
      // В другой вкладке нажали клавишу — отметка в localStorage
      const otherTab = Date.now();
      assert.equal(idleState(start, otherTab, Date.now()).phase, "active");
      mock.timers.tick(61_000);
      assert.equal(idleState(start, null, Date.now()).phase, "expired");
      assert.equal(idleState(start, otherTab, Date.now()).phase, "active");
      mock.timers.tick(IDLE_LIMIT_MS);
      assert.equal(idleState(start, otherTab, Date.now()).phase, "expired");
    } finally {
      mock.timers.reset();
    }
  });

  it("ровно 30 мин — выход; IdleTimeout считает через idleState и стоит в админке и /dev", () => {
    assert.equal(idleState(0, null, IDLE_LIMIT_MS).phase, "expired");
    assert.equal(idleState(0, null, IDLE_LIMIT_MS - 1).phase, "warn");
    const component = readFileSync(
      join(root, "components/auth/idle-timeout.tsx"),
      "utf8",
    );
    assert.match(component, /idleState\(/);
    for (const layout of ["app/(dashboard)/layout.tsx", "app/dev/layout.tsx"])
      assert.match(
        readFileSync(join(root, layout), "utf8"),
        /<IdleTimeout\s*\/>/,
        layout,
      );
  });
});

describe("файлы: типы и размер — в браузере и в бакете одинаково", () => {
  const migration = readFileSync(
    join(root, "supabase/migrations/20261030120000_security_storage.sql"),
    "utf8",
  );
  /** allowed_mime_types и file_size_limit бакета из миграции */
  const bucket = (id: string) => {
    const block = migration
      .split(/;\s*\n/)
      .find((s) => new RegExp(`where id = '${id}'`).test(s))!;
    return {
      types: [...block.matchAll(/'([a-z0-9.+-]+\/[a-z0-9.+-]+)'/g)]
        .map((m) => m[1])
        .sort(),
    };
  };

  /** Предел бакета — из последней миграции, где он менялся (модули: 15 / 5 МБ) */
  const sizeLimit = (id: string) =>
    readdirSync(join(root, "supabase/migrations"))
      .sort()
      .flatMap((f) =>
        readFileSync(join(root, "supabase/migrations", f), "utf8")
          .split(";")
          .filter((s) => s.includes(`where id = '${id}'`))
          .flatMap((s) => {
            const m = /file_size_limit = (\d+)/.exec(s);
            return m ? [Number(m[1])] : [];
          }),
      )
      .pop();

  for (const kind of ["material", "submission"] as const) {
    const id = kind === "material" ? "materials" : "submissions";
    it(`${kind}: .html, .htm, .svg, .exe, .js, .bat, двойные расширения — не принимаются`, () => {
      for (const name of [
        "page.html",
        "page.HTM",
        "logo.svg",
        "setup.exe",
        "x.js",
        "run.bat",
        "doc.pdf.exe",
        "a.xhtml",
        "noext",
      ])
        assert.equal(storageContentType(kind, name), null, name);
      assert.ok(storageContentType(kind, "Отчёт.PDF"));
    });
    it(`${kind}: типы и лимит ${FILE_MAX_MB[kind]} МБ = бакет ${id}`, () => {
      const b = bucket(id);
      assert.deepEqual(
        [...new Set(Object.values(FILE_TYPES[kind]))].sort(),
        b.types,
      );
      assert.equal(sizeLimit(id), FILE_MAX_MB[kind] * 1024 * 1024);
      for (const t of b.types)
        assert.ok(!/html|svg|javascript|msdownload|octet-stream/.test(t), t);
    });
  }

  it("аватары и логотип — только JPEG/PNG/WebP до 1 МБ", () => {
    const block = migration
      .split(/;\s*\n/)
      .find((s) => /where id in \('avatars', 'branding'\)/.test(s))!;
    assert.match(block, /file_size_limit = 1048576/);
    assert.match(
      block,
      /allowed_mime_types = array\['image\/jpeg', 'image\/png', 'image\/webp'\]/,
    );
  });
});

describe("XSS: пользовательский текст — только текст", () => {
  const PAYLOADS = [
    `<script>alert("xss")</script>`,
    `<img src=x onerror=alert(1)>`,
    `javascript:alert(document.cookie)`,
    `"><svg onload=alert(1)>`,
  ];
  const payload = PAYLOADS.join(" ");

  const unescape = (v: string) =>
    v
      .replace(/&quot;/g, '"')
      .replace(/&#x27;|&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&amp;/g, "&");

  /** Превью видео модуля — единственная своя картинка: i.ytimg.com и id ролика. */
  const YOUTUBE_THUMB =
    /^<img src="https:\/\/i\.ytimg\.com\/vi\/[A-Za-z0-9_-]{11}\/hqdefault\.jpg"/;

  /**
   * Разметка безопасна: среди настоящих тегов нет script/iframe/object/embed
   * и <img> (компоненты их не рисуют, кроме превью YouTube), у тегов нет
   * обработчиков on*=, в href/src/action нет javascript:; полезная нагрузка
   * видна как текст.
   */
  function assertInert(html: string) {
    for (const tag of html.match(/<[a-zA-Z][^>]*>/g) ?? []) {
      const name = /^<([a-zA-Z0-9-]+)/.exec(tag)![1].toLowerCase();
      assert.ok(
        !["script", "iframe", "object", "embed", "img"].includes(name) ||
          YOUTUBE_THUMB.test(tag),
        `тег из данных: ${tag}`,
      );
      const bare = tag.replace(/"[^"]*"|'[^']*'/g, '""');
      assert.ok(!/\son[a-z]+\s*=/i.test(bare), `обработчик в ${tag}`);
      for (const m of tag.matchAll(
        /\s(href|src|action|formaction|xlink:href)="([^"]*)"/gi,
      ))
        assert.ok(
          !/^\s*javascript:/i.test(unescape(m[2])),
          `javascript: в ${tag}`,
        );
    }
    assert.match(html, /&lt;script&gt;/, "текст не экранирован");
  }

  it("проверка ловит опасную разметку (самопроверка)", () => {
    for (const bad of [
      `<p>&lt;script&gt;</p><script>alert(1)</script>`,
      `<p>&lt;script&gt;</p><img src="x" onerror="alert(1)">`,
      `<p>&lt;script&gt;</p><a href="javascript:alert(1)">x</a>`,
      `<p>&lt;script&gt;</p><a href=" JaVaScRiPt:alert(1)">x</a>`,
      `<p>&lt;script&gt;</p><svg onload="alert(1)"></svg>`,
      `<p><img src=x onerror=alert(1)></p>`,
    ])
      assert.throws(() => assertInert(bad), bad);
    assertInert(
      `<p title="&lt;img src=x onerror=alert(1)&gt;">&lt;script&gt; onerror=alert(1)</p>`,
    );
  });

  it("модуль и задание: название, описание, условие, ответ студента, комментарий (CourseModuleView)", async () => {
    const { CourseModuleView } =
      await import("../components/student/course-module");
    const a: Assignment = {
      id: "a1",
      moduleId: "m1",
      subjectId: "s1",
      subject: payload,
      title: payload,
      deadline: "20 октября",
      deadlineAt: "2026-10-20T18:00:00+05:00",
      status: "Оценено",
      description: payload,
      answer: payload,
      grade: 90,
      maxScore: 100,
      feedback: payload,
      returned: false,
      files: [{ id: "f1", name: payload, size: 100, storagePath: "a/b.pdf" }],
    };
    const { LocalDataProvider: DataProvider } =
      await import("../lib/data/local-provider");
    const html = renderToStaticMarkup(
      createElement(
        DataProvider,
        null,
        createElement(CourseModuleView, {
          item: {
            module: {
              id: "m1",
              teacherId: "T-1",
              group: "G-1",
              subjectId: "s1",
              title: payload,
              description: payload,
              checkpoint: null,
              position: 1,
              hidden: false,
              createdAt: "2026-10-01T09:00:00+05:00",
            },
            files: [
              { id: "f2", name: payload, size: 1, storagePath: "c/d.pdf" },
            ],
            videos: [
              {
                id: "v1",
                moduleId: "m1",
                teacherId: "T-1",
                title: payload,
                youtubeId: "dQw4w9WgXcQ",
                createdAt: "2026-10-01T09:00:00+05:00",
              },
            ],
            assignments: [a],
          },
          now: null,
          onSubmit: async () => true,
        }),
      ),
    );
    assertInert(html);
    assert.ok(
      (html.match(/&lt;script&gt;/g) ?? []).length >= 8,
      "не все поля отрендерены",
    );
  });

  it("уведомление с комментарием «на доработке» (InboxList)", async () => {
    const { InboxList } =
      await import("../components/notifications-center/inbox-list");
    const item = {
      id: "n1",
      kind: "submission_reviewed",
      title: `Работа на доработке: ${payload}`,
      body: `Комментарий: ${payload}`,
      target: "assignments",
      ref: {},
      key: null,
      notificationId: null,
      createdAt: "2026-10-15T09:00:00+05:00",
      readAt: null,
    } as InboxItem;
    const html = renderToStaticMarkup(
      createElement(InboxList, {
        items: [item],
        now: new Date("2026-10-15T10:00:00+05:00"),
        onOpen: () => {},
      }),
    );
    assertInert(html);
  });

  it("вопрос и варианты теста (TestingTab)", async () => {
    const { TestingTab } = await import("../components/student/testing-tab");
    const session = {
      test: {
        id: "t1",
        title: payload,
        subject: payload,
        teacher: "Бекова А. М.",
        minutes: 10,
        finished: false,
        questions: [{ id: "q1", text: payload, options: PAYLOADS }],
      },
      status: "running",
      answers: {},
      current: 0,
      remainingSec: 300,
      result: null,
      submitting: false,
      resuming: false,
      start: () => {},
      answer: () => {},
      goTo: () => {},
      finish: () => {},
    };
    // Вкладка читает снимок («Пройденные тесты») — нужен провайдер данных
    const { LocalDataProvider } = await import("../lib/data/local-provider");
    const html = renderToStaticMarkup(
      createElement(
        LocalDataProvider,
        null,
        createElement(TestingTab, { session } as never),
      ),
    );
    assertInert(html);
  });

  it("пройденные тесты: название и дисциплина — в списке и в фильтре (PassedTests)", async () => {
    const { PassedTests } = await import("../components/student/passed-tests");
    const test = {
      testId: "t1",
      title: payload,
      subjectId: "s1",
      subject: payload,
      teacher: payload,
      submittedAt: "2026-10-01T09:00:00+05:00",
      date: "1 окт.",
      score: 80,
      correct: 4,
      total: 5,
      timedOut: false,
      finished: false,
      kind: "РК1" as const,
    };
    const html = renderToStaticMarkup(
      createElement(PassedTests, {
        groups: [{ subjectId: "s1", subject: payload, tests: [test] }],
        filter: "",
        onFilter: () => {},
        onOpen: () => {},
        scrollOnMount: false,
      }),
    );
    assertInert(html);
    assert.ok(
      (html.match(/&lt;script&gt;/g) ?? []).length >= 3,
      "не все поля отрендерены",
    );
  });

  it("сданные тесты: список и разбор в вебе и мобилке (PassedTestReview, MyTestsScreen, TestReviewScreen)", async () => {
    const { createSeed } = await import("../lib/data/seed");
    const { createDataApi } = await import("../lib/data/api");
    const { DataSourceProvider } = await import("../lib/data/provider");
    const { localStatus } = await import("../lib/data/store");
    const { CURRENT_STUDENT_ID } = await import("../lib/data/session");
    const { studentTestResults } = await import("../components/student/data");
    const { PassedTestReview } =
      await import("../components/student/passed-tests");
    const { MyTestsScreen } =
      await import("../components/student-mobile/my-tests-screen");
    const { TestReviewScreen } =
      await import("../components/student-mobile/test-review-screen");

    // Снимок: завершённый тест студента со своим результатом, все тексты — из данных
    const base = createSeed();
    const student = base.students.find((x) => x.id === CURRENT_STUDENT_ID)!;
    const source = base.tests[0];
    const test = {
      ...source,
      id: "xss-test",
      title: payload,
      group: student.group,
      status: "Завершен" as const,
    };
    const db = {
      ...base,
      subjects: base.subjects.map((x) =>
        x.id === test.subjectId ? { ...x, name: payload } : x,
      ),
      teachers: base.teachers.map((x) =>
        x.id === test.teacherId ? { ...x, name: payload } : x,
      ),
      tests: [...base.tests, test],
      testQuestions: [
        ...base.testQuestions,
        {
          id: "xss-q",
          testId: test.id,
          position: 1,
          text: payload,
          options: PAYLOADS,
        },
      ],
      testResults: [
        ...base.testResults,
        {
          id: "xss-r",
          testId: test.id,
          studentId: student.id,
          answers: { "xss-q": [1] },
          correct: 0,
          total: 1,
          score: 0,
          timedOut: true,
          submittedAt: "2026-10-01T09:00:00+05:00",
        },
      ],
    };
    const store = {
      getSnapshot: () => db,
      getServerSnapshot: () => db,
      subscribe: () => () => {},
    };
    const wrap = (child: ReturnType<typeof createElement>) =>
      renderToStaticMarkup(
        createElement(
          DataSourceProvider,
          {
            create: () => ({
              store,
              status: localStatus,
              api: createDataApi(store as never),
            }),
          } as never,
          child as never,
        ),
      );
    const groups = studentTestResults(db, student.id);
    assert.ok(
      groups.some((g) => g.tests.some((t) => t.testId === test.id)),
      "тест не попал в список",
    );

    const web = wrap(
      createElement(PassedTestReview, {
        testId: test.id,
        groups,
        filter: "",
        onList: () => {},
      }),
    );
    const list = wrap(
      createElement(MyTestsScreen, {
        groups,
        filter: "",
        running: false,
        onFilter: () => {},
        onOpen: () => {},
      }),
    );
    const review = wrap(
      createElement(TestReviewScreen, {
        testId: test.id,
        filter: "",
        onList: () => {},
      }),
    );
    for (const html of [web, list, review]) assertInert(html);
    for (const [html, min] of [
      [web, 4],
      [list, 2],
      [review, 4],
    ] as const)
      assert.ok(
        (html.match(/&lt;script&gt;/g) ?? []).length >= min,
        "не все поля отрендерены",
      );
  });

  it("печатный отчёт (exportPdf): данные экранированы и в тексте, и в атрибутах", async () => {
    const { exportPdf } = await import("../components/teacher/report-export");
    let written = "";
    const iframe = {
      style: {} as Record<string, string>,
      contentDocument: {
        open() {},
        write: (s: string) => void (written += s),
        close() {},
        images: [],
      },
      contentWindow: { print() {}, focus() {}, onafterprint: null as unknown },
      remove() {},
      isConnected: true,
    };
    const g = globalThis as Record<string, unknown>;
    const saved = { document: g.document, setTimeout: g.setTimeout };
    g.document = { createElement: () => iframe, body: { appendChild() {} } };
    g.setTimeout = (() => 0) as unknown;
    try {
      exportPdf(
        {
          title: payload,
          meta: [payload],
          head: [payload, "Балл"],
          rows: [[payload, 90]],
          footer: [[payload, null]],
        } as never,
        `${payload}.pdf`,
        payload,
      );
    } finally {
      g.document = saved.document;
      g.setTimeout = saved.setTimeout;
    }
    const body = written.slice(written.indexOf("<body>"));
    assertInert(body);
    assert.ok(!/<title>[^<]*<script/i.test(written));
  });

  it("опасные API: innerHTML, eval, new Function, insertAdjacentHTML — нигде; dangerouslySetInnerHTML — только boot-скрипты", () => {
    const found: string[] = [];
    const dangerous: string[] = [];
    for (const { rel, text } of appSources()) {
      if (
        /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML|\beval\(|new Function\(/.test(
          text,
        )
      )
        found.push(rel);
      if (/dangerouslySetInnerHTML/.test(text)) dangerous.push(rel);
      if (
        /document\.write\(/.test(text) &&
        rel !== "components/teacher/report-export.ts"
      )
        found.push(`${rel}: document.write`);
    }
    assert.deepEqual(found, []);
    assert.deepEqual(dangerous.sort(), [
      "app/layout.tsx",
      // JSON-LD лендинга: статичный JSON из content.ts, «<» экранирован
      "components/landing/seo.tsx",
      "components/ui/mobile-intro.tsx",
    ]);
  });
});

describe("голосовой режим Blink выключен: микрофон не запрашивается", () => {
  it("на экране Blink (студент и преподаватель) нет кнопки микрофона и заглушки «Слушаю…»", async () => {
    const { BlinkScreen } = await import("../components/blink/blink-screen");
    const { LocalDataProvider } = await import("../lib/data/local-provider");
    for (const role of ["student", "teacher"] as const) {
      const html = renderToStaticMarkup(
        createElement(
          LocalDataProvider,
          null,
          createElement(BlinkScreen, {
            role,
            // На сервере useNow() = null — снимок данных не нужен
            contextAt: () => assert.fail("contextAt на сервере"),
            actions: {},
            active: true,
          }),
        ),
      );
      assert.match(html, /aria-label="Вопрос для Blink"/, `${role}: нет поля`);
      assert.doesNotMatch(html, /lucide-mic\b|Голосов|Слушаю/, role);
    }
  });

  it("getUserMedia — только камера QR-сканера (audio: false); записи и распознавания речи нет; Permissions-Policy: microphone=()", () => {
    const sources = appSources();
    const media = sources.filter(({ text }) => /getUserMedia\(/.test(text));
    assert.deepEqual(
      media.map((f) => f.rel),
      ["components/student-mobile/qr-scanner.tsx"],
    );
    const audio = media[0].text.match(/\baudio:\s*\w+/g) ?? [];
    assert.ok(audio.length > 0, "у камеры не указано audio: false");
    for (const a of audio) assert.match(a, /audio:\s*false/);
    assert.deepEqual(
      sources
        .filter(({ text }) =>
          /SpeechRecognition|MediaRecorder|name:\s*["']microphone["']/.test(
            text,
          ),
        )
        .map((f) => f.rel),
      [],
    );
    assert.match(
      readFileSync(join(root, "next.config.ts"), "utf8"),
      /"microphone=\(\)"/,
    );
  });
});

describe("Turnstile: CSP и токен", () => {
  const policy = (key: string | undefined) => {
    const prev = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    try {
      if (key === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = key;
      const csp = contentSecurityPolicy({
        nonce: "n",
        dev: false,
        https: true,
      });
      return new Map(
        csp.split(";").map((d) => {
          const [name, ...values] = d.trim().split(/\s+/);
          return [name, values] as const;
        }),
      );
    } finally {
      if (prev === undefined) delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
      else process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = prev;
    }
  };

  it("без ключа — Cloudflare нет; frame-src — только плеер YouTube без cookies", () => {
    for (const key of [undefined, "", "  "]) {
      const csp = policy(key);
      assert.deepEqual(csp.get("frame-src"), [
        "https://www.youtube-nocookie.com",
      ]);
      assert.ok(
        ![...csp.values()].flat().some((v) => v.includes("cloudflare")),
      );
    }
  });

  it("с ключом — challenges.cloudflare.com в script-src и frame-src, и только там", () => {
    const csp = policy("1x00000000000000000000BB");
    const cf = "https://challenges.cloudflare.com";
    assert.deepEqual(csp.get("frame-src"), [
      cf,
      "https://www.youtube-nocookie.com",
    ]);
    const script = csp.get("script-src")!;
    assert.ok(script.includes(cf) && script.includes("'strict-dynamic'"));
    for (const [name, values] of csp)
      if (name !== "script-src" && name !== "frame-src")
        assert.ok(!values.includes(cf), name);
    assert.deepEqual(csp.get("frame-ancestors"), ["'none'"]);
  });

  it("captchaToken из тела: только непустая строка до 2048 символов", () => {
    assert.equal(
      bodyCaptchaToken("XXXX.DUMMY.TOKEN.XXXX"),
      "XXXX.DUMMY.TOKEN.XXXX",
    );
    for (const bad of [undefined, null, "", 42, { t: 1 }, "x".repeat(2049)])
      assert.equal(bodyCaptchaToken(bad), undefined);
  });

  it("ошибка Supabase «CAPTCHA не пройдена» узнаётся по коду и тексту", () => {
    assert.ok(isCaptchaFailure({ code: "captcha_failed" }));
    assert.ok(
      isCaptchaFailure({ message: "captcha protection: request disallowed" }),
    );
    assert.ok(!isCaptchaFailure({ code: "invalid_credentials" }));
    assert.ok(!isCaptchaFailure(null));
  });
});

describe("ссылки из писем: /auth/confirm (verifyOtp на сервере)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GET } = require("../app/auth/confirm/route") as {
    GET: (r: NextRequest) => Promise<Response>;
  };
  const open = async (query: string) => {
    const res = await GET(
      new NextRequest(
        h.request("GET", `/auth/confirm${query}`, { origin: null }),
      ),
    );
    const location = new URL(res.headers.get("location") ?? "", "https://x");
    return { status: res.status, path: location.pathname + location.search };
  };
  beforeEach(() => h.reset());

  it("каждый тип — verifyOtp с token_hash и переход по типу", async () => {
    const expected: Record<EmailLinkType, string> = {
      recovery: "/auth/accept?type=recovery",
      invite: "/auth/accept",
      magiclink: "/login",
      email_change: "/login",
    };
    for (const type of EMAIL_LINK_TYPES) {
      h.reset();
      const r = await open(`?token_hash=hash-${type}&type=${type}`);
      assert.equal(r.status, 303, type);
      assert.equal(r.path, expected[type], type);
      const call = h.calls.find((c) => c.name === "verifyOtp")!;
      assert.equal(call.client, "session", "куки — серверный клиент сессии");
      assert.deepEqual(call.args, { type, token_hash: `hash-${type}` });
    }
  });

  it("нет токена, чужой тип, слишком длинный токен — экран ошибки без verifyOtp", async () => {
    for (const query of [
      "?type=recovery",
      "?token_hash=abc&type=signup",
      "?token_hash=abc",
      `?token_hash=${"a".repeat(600)}&type=invite`,
    ]) {
      h.reset();
      const r = await open(query);
      assert.match(r.path, /^\/auth\/link-error\?/, query);
      assert.match(r.path, /reason=invalid/, query);
      assert.equal(h.calls.filter((c) => c.name === "verifyOtp").length, 0);
    }
  });

  it("истёкшая ссылка — reason=expired с типом, в лог не пишется", async () => {
    h.onVerifyOtp(() => ({
      data: { session: null, user: null },
      error: {
        code: "otp_expired",
        status: 403,
        message: "Email link is invalid or has expired",
      },
    }));
    const r = await open("?token_hash=old&type=recovery");
    assert.equal(r.path, "/auth/link-error?type=recovery&reason=expired");
    assert.equal(h.logs.length, 0);
  });

  it("сбой Supabase — reason=unavailable; в адресе и логе нет токена", async () => {
    h.onVerifyOtp(() => ({
      data: { session: null, user: null },
      error: { code: "unexpected_failure", status: 500, message: "boom" },
    }));
    const r = await open("?token_hash=secret-token-hash&type=invite");
    assert.equal(r.path, "/auth/link-error?type=invite&reason=unavailable");
    assert.ok(!h.logs.join("\n").includes("secret-token-hash"));
    assert.ok(h.logs.join("\n").includes("unexpected_failure"));
  });

  it("причины: otp_expired → expired, 5xx/сеть → unavailable, прочее → invalid", () => {
    assert.equal(linkFailure({ code: "otp_expired", status: 403 }), "expired");
    assert.equal(linkFailure({ status: 502 }), "unavailable");
    assert.equal(
      linkFailure({ name: "AuthRetryableFetchError" }),
      "unavailable",
    );
    assert.equal(
      linkFailure({ code: "pkce_code_verifier_not_found", status: 400 }),
      "invalid",
    );
    assert.equal(linkFailure(null), "invalid");
  });

  it("тексты экрана ошибки — по типу, без технических деталей", () => {
    assert.equal(
      LINK_ERROR_TITLE.recovery,
      "Ссылка для сброса пароля не сработала",
    );
    for (const type of [...EMAIL_LINK_TYPES, null])
      for (const failure of ["expired", "invalid", "unavailable"] as const) {
        const text = linkErrorText(type, failure);
        assert.ok(text.length > 20);
        assert.ok(!/pkce|otp|token|verifier|supabase|http/i.test(text), text);
      }
    assert.ok(canRequestNewLink("recovery") && canRequestNewLink("invite"));
    assert.ok(!canRequestNewLink("email_change"));
  });
});
