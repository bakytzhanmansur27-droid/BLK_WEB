/**
 * «Telegram-дежурный» (lib/telegram-notify): тексты сводок, доли и
 * сравнения, кулдауны и «восстановилось», тихие часы, экранирование HTML,
 * отсутствие личных данных, отправка (ретрай, проглатывание ошибок),
 * сравнение-и-запись состояния. Без сети: fetch и база подменены.
 */
import "./support/server-only";
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { escapeHtml, fitMessage, TELEGRAM_MAX_TEXT } from "../lib/telegram-notify/format";
import {
  aiWindow,
  alertStep,
  almatyDate,
  daysWord,
  digestDue,
  isQuietHours,
  loginWindow,
  parseReportDays,
  percent,
  periodRanges,
  pilotConfig,
  REPORT_DAYS_MAX,
  REPORT_DAYS_MIN,
  reportRanges,
  serverWindow,
  trend,
  type AiRow,
} from "../lib/telegram-notify/rules";
import {
  dailyText,
  periodText,
  pilotBlock,
  pilotNotStarted,
  platformBlock,
  weeklyText,
  type PilotStats,
  type PlatformStats,
} from "../lib/telegram-notify/reports";
import {
  aiAlertText,
  loginAlertText,
  serverAlertText,
} from "../lib/telegram-notify/alert-texts";
import {
  firstLoginText,
  invitesText,
  invitesWord,
  mergeInvites,
  pendingLogins,
  progressSnapshot,
  type ProgressRow,
} from "../lib/telegram-notify/digest-texts";

/** Момент по Алматы (UTC+5): «2026-12-01T08:00». */
const almaty = (local: string) => new Date(Date.parse(`${local}:00Z`) - 5 * 3600_000);

const MIN = 60_000;

describe("время Алматы и тихие часы", () => {
  it("23:00–07:00 — тихо, границы", () => {
    assert.equal(isQuietHours(almaty("2026-12-01T22:59")), false);
    assert.equal(isQuietHours(almaty("2026-12-01T23:00")), true);
    assert.equal(isQuietHours(almaty("2026-12-02T03:00")), true);
    assert.equal(isQuietHours(almaty("2026-12-02T06:59")), true);
    assert.equal(isQuietHours(almaty("2026-12-02T07:00")), false);
  });

  it("03:00 UTC — 08:00 Алматы того же дня; дата — по Алматы", () => {
    const cron = new Date("2026-11-30T03:00:00Z");
    assert.equal(isQuietHours(cron), false);
    assert.equal(almatyDate(new Date("2026-11-30T20:00:00Z")), "2026-12-01");
  });

  it("периоды: вчера, неделя, прошлая неделя, понедельник, старт пилота", () => {
    const r = reportRanges(new Date("2026-11-30T03:00:00Z"), "2026-11-30");
    assert.equal(r.isMonday, true);
    assert.equal(r.pilotStarted, false); // вчера (29.11) ещё до старта
    assert.equal(r.yesterday.from.toISOString(), "2026-11-28T19:00:00.000Z");
    assert.equal(r.yesterday.to.toISOString(), "2026-11-29T19:00:00.000Z");
    assert.equal(r.week.label, "23.11–29.11");
    assert.equal(r.prevWeek.label, "16.11–22.11");
    assert.equal(r.prevWeek.to.getTime(), r.week.from.getTime());
    const next = reportRanges(new Date("2026-12-01T03:00:00Z"), "2026-11-30");
    assert.equal(next.isMonday, false);
    assert.equal(next.pilotStarted, true);
    assert.equal(next.pilot.label, "с 30.11");
  });

  it("пилот: значения по умолчанию и из env", () => {
    assert.deepEqual(pilotConfig({}), { group: "ПРПО-1", start: "2026-11-30" });
    assert.deepEqual(pilotConfig({ PILOT_GROUP_CODE: " ИС-21 ", PILOT_START: "2027-01-10" }), {
      group: "ИС-21",
      start: "2027-01-10",
    });
    assert.equal(pilotConfig({ PILOT_START: "завтра" }).start, "2026-11-30");
  });
});

describe("кулдаун и «восстановилось»", () => {
  const COOL = 60 * MIN;
  it("алерт → тишина в кулдаун → повтор → восстановилось один раз", () => {
    let s = { alerting: false, lastAlertAt: null as number | null };
    let step = alertStep(s, true, 0, COOL);
    assert.equal(step.action, "alert");
    s = step.next;
    step = alertStep(s, true, 30 * MIN, COOL);
    assert.equal(step.action, "none");
    step = alertStep(s, true, 60 * MIN, COOL);
    assert.equal(step.action, "alert");
    s = step.next;
    step = alertStep(s, false, 61 * MIN, COOL);
    assert.equal(step.action, "recovered");
    s = step.next;
    assert.equal(alertStep(s, false, 62 * MIN, COOL).action, "none");
    // Снова сломалось сразу после восстановления — алерт без ожидания кулдауна
    assert.equal(alertStep(s, true, 63 * MIN, COOL).action, "alert");
  });
});

describe("пороги алертов", () => {
  const row = (status: string, extra: Partial<AiRow> = {}): AiRow => ({
    status,
    model: "m",
    fallback_used: false,
    input_chars: 100,
    output_chars: 10,
    ...extra,
  });

  it("ИИ: ≥ 5 запросов и ≥ 40% ошибок; основная ошибка — самая частая", () => {
    const rows = [row("ok"), row("ok"), row("ok"), row("quota_429"), row("quota_429"), row("network")];
    const w = aiWindow(rows);
    assert.deepEqual([w.total, w.errors, w.main, w.firing], [6, 3, "quota_429", true]);
    assert.equal(aiWindow(rows.slice(2)).firing, false); // 4 запроса — меньше 5
    assert.equal(aiWindow([row("network"), row("network"), row("ok"), row("ok")]).firing, false);
    assert.equal(aiWindow([row("ok"), row("ok"), row("ok"), row("fallback"), row("network")]).firing, false);
    assert.equal(aiWindow([row("blocked"), row("blocked"), row("blocked"), row("blocked"), row("blocked")]).firing, false);
  });

  it("ИИ: «обработанные попытки» перед ответом запасной модели — не запросы", () => {
    const handled = row("quota_429", { fallback_used: true, input_chars: 0, output_chars: 0 });
    const w = aiWindow([handled, handled, handled, row("fallback", { fallback_used: true }), row("ok")]);
    assert.deepEqual([w.total, w.errors, w.firing], [2, 0, false]);
    // Отказ «перегружен» без запроса (model = null) — запрос с ошибкой
    assert.equal(aiWindow([row("overloaded", { model: null, fallback_used: true, input_chars: 0, output_chars: 0 })]).errors, 1);
  });

  it("сервер: ≥ 10 за 10 мин или ≥ 5 на одном маршруте", () => {
    assert.equal(serverWindow([{ label: "/a", n: 4 }, { label: "/b", n: 4 }]).firing, false);
    assert.equal(serverWindow([{ label: "/a", n: 3 }, { label: "/a", n: 2 }]).firing, true);
    const w = serverWindow([{ label: "/a", n: 4 }, { label: "/b", n: 3 }, { label: "/c", n: 3 }]);
    assert.equal(w.firing, true);
    assert.deepEqual(w.routes[0], ["/a", 4]);
  });

  it("вход: ≥ 15 неудач и ≥ 50%", () => {
    assert.equal(loginWindow(15, 15).firing, true);
    assert.equal(loginWindow(16, 15).firing, false);
    assert.equal(loginWindow(0, 14).firing, false);
  });
});

describe("доли и сравнения", () => {
  it("percent и trend", () => {
    assert.equal(percent(1, 3), 33);
    assert.equal(percent(1, 0), null);
    assert.equal(trend(12, 10), "↑ 20%");
    assert.equal(trend(5, 10), "↓ 50%");
    assert.equal(trend(10, 10), "→ 0%");
    assert.equal(trend(3, 0), "↑ новое");
    assert.equal(trend(0, 0), "→ 0%");
  });
});

describe("дайджест первых входов", () => {
  const day = almaty("2026-12-01T12:00");
  it("≥ 3 новых — сразу; 1 — если прошло ≥ 30 мин; ночью — никогда", () => {
    assert.equal(digestDue(3, day.getTime() - MIN, day), true);
    assert.equal(digestDue(1, day.getTime() - 10 * MIN, day), false);
    assert.equal(digestDue(1, day.getTime() - 30 * MIN, day), true);
    assert.equal(digestDue(1, null, day), true);
    assert.equal(digestDue(0, null, day), false);
    assert.equal(digestDue(10, null, almaty("2026-12-01T23:30")), false);
  });

  const rows: ProgressRow[] = [
    { institution_id: "i1", institution: "Колледж", kind: "student", group: "ПРПО-1", total: 25, signed_in: 12 },
    { institution_id: "i1", institution: "Колледж", kind: "teacher", group: "", total: 10, signed_in: 3 },
  ];

  it("новые — разница с тем, о чём уже сообщили", () => {
    const seen = progressSnapshot([{ ...rows[0], signed_in: 10 }, rows[1]]);
    const pending = pendingLogins(rows, seen);
    assert.equal(pending.length, 1);
    assert.equal(firstLoginText(pending), "<b>Первые входы</b>\nПРПО-1: зашли ещё 2, всего 12 из 25");
    // Архив уменьшил число — не «минус»
    assert.equal(pendingLogins([{ ...rows[0], signed_in: 5 }], seen).length, 0);
  });

  it("приглашения: склонение, сложение, текст", () => {
    assert.deepEqual([1, 2, 5, 11, 21, 22, 112].map(invitesWord), [
      "приглашение", "приглашения", "приглашений", "приглашений", "приглашение", "приглашения", "приглашений",
    ]);
    const merged = mergeInvites(
      [{ institution: "К", label: "ПРПО-1", n: 3 }],
      [{ institution: "К", label: "ПРПО-1", n: 22 }, { institution: "К", label: "", n: 2 }],
    );
    assert.equal(invitesText(merged), [
      "<b>Приглашения</b>",
      "Отправлено 25 приглашений в группу ПРПО-1 (К)",
      "Отправлено 2 приглашения преподавателям (К)",
    ].join("\n"));
  });
});

const PILOT: PilotStats = {
  groups: 1, students: 25, invited: 25, signed_in: 20, active: 12, returning: 8,
  qr_lessons: 3, qr_students: 18, qr_marks: 40, present_marks: 50, tests: 7,
  prep_students: 4, practice: 9, blink_students: 6, blink_requests: 30,
  blink_calls: 40, blink_errors: 2, teachers: 5, teachers_active: 3, lessons_marked: 4,
};
const ZERO = Object.fromEntries(Object.keys(PILOT).map((k) => [k, 0])) as PilotStats;

const inst = (name: string, n: number) => ({
  name, students: n, teachers: 2, admins: 1, logins: 5, qr: 10, tests: 3, blink: 20, blink_errors: 5,
  top_groups: [{ group: "ПРПО-1", n: 9 }, { group: "<script>", n: 1 }],
});

describe("тексты сводок", () => {
  it("пилот ещё не начался", () => {
    assert.equal(pilotNotStarted("ПРПО-1", "2026-11-30"), "<b>Пилот ПРПО-1</b>\nПилот стартует 30.11.");
  });

  it("блок пилота: вчера и накопительно, доли", () => {
    const t = pilotBlock("ПРПО-1", { ...PILOT, active: 10 }, PILOT, "вчера 01.12", "с 30.11");
    assert.match(t, /Вошли хотя бы раз: 20 из 25 \(80%\)/);
    assert.match(t, /Активны: 10 · всего 12/);
    assert.match(t, /Доля QR среди отметок: 80% · всего 80%/);
    assert.match(t, /ошибок 5% · всего 5%/);
    assert.match(t, /Преподаватели заходили: 3 из 5/);
    assert.match(pilotBlock("ПРПО-1", ZERO, ZERO, "a", "b"), /не найдена/);
    assert.match(pilotBlock("X", ZERO, { ...ZERO, groups: 1 }, "a", "b"), /Доля QR среди отметок: — · всего —/);
  });

  it("платформа: одно учреждение — без разбивки, несколько — по учреждениям; HTML экранирован", () => {
    const one: PlatformStats = { institutions: [inst("Колледж", 30)], server_errors: [] };
    const t1 = platformBlock(one, "вчера 01.12");
    assert.match(t1, /Активные: студенты 30 · преподаватели 2 · админы 1/);
    assert.match(t1, /Blink: 20 запросов, ошибок 25%/);
    assert.match(t1, /Топ групп: ПРПО-1 \(9\), &lt;script&gt; \(1\)/);
    assert.match(t1, /Ошибок сервера: 0/);
    assert.doesNotMatch(t1, /<b>Колледж<\/b>/);

    const many: PlatformStats = {
      institutions: [inst("A & B", 30), inst("Лицей", 10)],
      server_errors: [{ route: "/api/ai/blink", n: 3 }],
    };
    const t2 = platformBlock(many, "вчера");
    assert.match(t2, /Активные: студенты 40/);
    assert.match(t2, /<b>A &amp; B<\/b>/);
    assert.match(t2, /<b>Лицей<\/b>/);
    assert.match(t2, /Ошибок сервера: 3 \(\/api\/ai\/blink 3\)/);
  });

  it("недельная: стрелки и проценты к прошлой неделе", () => {
    const cur: PlatformStats = { institutions: [inst("К", 30)], server_errors: [] };
    const prev: PlatformStats = { institutions: [inst("К", 20)], server_errors: [{ route: "/x", n: 4 }] };
    const t = weeklyText({
      label: "24.11–30.11", prevLabel: "17.11–23.11", cur, prev,
      pilotGroup: "ПРПО-1", pilotCur: PILOT, pilotPrev: { ...PILOT, tests: 14 },
    });
    assert.match(t, /Активные студенты: 30 \(было 20, ↑ 50%\)/);
    assert.match(t, /Ошибок сервера: 0 \(было 4, ↓ 100%\)/);
    assert.match(t, /Пройдено тестов: 7 \(было 14, ↓ 50%\)/);
  });

  it("?days=N: границы 1–60, остальное — invalid, без параметра — null", () => {
    assert.equal(REPORT_DAYS_MIN, 1);
    assert.equal(REPORT_DAYS_MAX, 60);
    assert.equal(parseReportDays(null), null);
    assert.equal(parseReportDays("1"), 1);
    assert.equal(parseReportDays("14"), 14);
    assert.equal(parseReportDays("60"), 60);
    assert.equal(parseReportDays("01"), 1);
    for (const bad of ["", "0", "61", "100", "-1", "1.5", "7d", " 7", "1e1", "0x10", "abc", "9999"])
      assert.equal(parseReportDays(bad), "invalid", bad);
  });

  it("?days=N: периоды — N полных дней Алматы до сегодня и N перед ними", () => {
    // 03.12.2026 10:00 Алматы
    const now = new Date("2026-12-03T05:00:00Z");
    const p = periodRanges(now, 14);
    assert.equal(p.cur.label, "19.11–02.12");
    assert.equal(p.prev.label, "05.11–18.11");
    assert.equal(p.cur.to.toISOString(), "2026-12-02T19:00:00.000Z");
    assert.equal(p.cur.from.toISOString(), "2026-11-18T19:00:00.000Z");
    assert.equal(p.prev.to.getTime(), p.cur.from.getTime());
    assert.equal(p.cur.to.getTime() - p.cur.from.getTime(), 14 * 86_400_000);
    const one = periodRanges(now, 1);
    assert.equal(one.cur.label, "02.12");
    assert.equal(one.prev.label, "01.12");
    const max = periodRanges(now, 60);
    assert.equal(max.cur.label, "04.10–02.12");
    assert.equal(max.prev.label, "05.08–03.10");
    // Совпадает с недельной при N = 7
    const w = reportRanges(now, "2026-11-30");
    const seven = periodRanges(now, 7);
    assert.deepEqual(seven.cur, w.week);
    assert.deepEqual(seven.prev, w.prevWeek);
  });

  it("?days=N: формат — заголовок «За N дней», те же показатели, что в недельной", () => {
    assert.equal(daysWord(1), "1 день");
    assert.equal(daysWord(3), "3 дня");
    assert.equal(daysWord(11), "11 дней");
    assert.equal(daysWord(14), "14 дней");
    assert.equal(daysWord(21), "21 день");
    assert.equal(daysWord(22), "22 дня");
    assert.equal(daysWord(60), "60 дней");
    const cur: PlatformStats = { institutions: [inst("К", 30)], server_errors: [] };
    const prev: PlatformStats = { institutions: [inst("К", 20)], server_errors: [{ route: "/x", n: 4 }] };
    const parts = {
      label: "19.11–02.12", prevLabel: "05.11–18.11", cur, prev,
      pilotGroup: "ПРПО-1", pilotCur: PILOT, pilotPrev: { ...PILOT, tests: 14 },
    };
    const t = periodText(14, parts);
    assert.match(t, /^<b>За 14 дней · 19\.11–02\.12<\/b>\nСравнение с 05\.11–18\.11\n/);
    assert.match(t, /<b>Вся платформа<\/b>/);
    assert.match(t, /Активные студенты: 30 \(было 20, ↑ 50%\)/);
    assert.match(t, /<b>Пилот ПРПО-1<\/b>/);
    assert.match(t, /Пройдено тестов: 7 \(было 14, ↓ 50%\)/);
    // Тело — как у недельной, отличается только заголовок
    const body = (s: string) => s.split("\n").slice(1).join("\n");
    assert.equal(body(t), body(weeklyText(parts)));
    assert.match(weeklyText(parts), /^<b>Неделя · 19\.11–02\.12<\/b>/);
    assert.match(periodText(1, { ...parts, label: "02.12" }), /^<b>За 1 день · 02\.12<\/b>/);
  });

  it("в текстах нет личных данных: только числа, группы, учреждения", () => {
    const texts = [
      dailyText({
        date: "2026-12-01",
        pilot: pilotBlock("ПРПО-1", PILOT, PILOT, "вчера", "с 30.11"),
        platform: platformBlock({ institutions: [inst("Колледж", 3)], server_errors: [] }, "вчера"),
        extra: [firstLoginText(pendingLogins([
          { institution_id: "i", institution: "Колледж", kind: "student", group: "ПРПО-1", total: 25, signed_in: 3 },
        ], {}))],
      }),
      aiAlertText({ total: 7, errors: 4, main: "quota_429" }),
      serverAlertText({ total: 12, routes: [["/api/ai/blink", 7], ["/teacher", 5]] }),
      loginAlertText({ ok: 2, fail: 18, total: 20 }),
    ];
    for (const t of texts) {
      assert.doesNotMatch(t, /@/); // email
      assert.doesNotMatch(t, /\d{10,}/); // ИИН, телефоны
      assert.doesNotMatch(t, /\+7/);
    }
    assert.match(texts[1], /4 из 7 с ошибкой \(57%\)/);
    assert.match(texts[1], /quota_429 — квота Google/);
    assert.match(texts[2], /\/api\/ai\/blink — 7/);
    assert.match(texts[3], /подбор пароля/);
  });

  it("экранирование HTML и предел длины Telegram", () => {
    assert.equal(escapeHtml(`<a href="x">&</a>`), "&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;");
    const long = Array.from({ length: 1000 }, (_, i) => `строка ${i}`).join("\n");
    const cut = fitMessage(long);
    assert.ok(cut.length <= TELEGRAM_MAX_TEXT);
    assert.ok(cut.endsWith("\n…"));
    assert.equal(fitMessage("коротко"), "коротко");
  });
});

// -----------------------------------------------------------------------------
// Отправка (fetch подменён) и состояние (база подменена)
// -----------------------------------------------------------------------------

const realFetch = globalThis.fetch;
const ENV_KEYS = ["TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "TELEGRAM_API_BASE", "CRON_SECRET"];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe("sendTelegram", async () => {
  const { sendTelegram, telegramEndpoint } = await import("../lib/telegram-notify/send");
  const calls: { url: string; body: string }[] = [];
  const mock = (responses: (() => Response | Promise<Response>)[]) => {
    calls.length = 0;
    let i = 0;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url: String(url), body: String(init.body) });
      return responses[Math.min(i++, responses.length - 1)]();
    }) as typeof fetch;
  };
  const setBot = () => {
    process.env.TELEGRAM_BOT_TOKEN = "123:token";
    process.env.TELEGRAM_CHAT_ID = "42";
  };

  it("без токена — ничего не шлёт", async () => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    mock([() => new Response("{}")]);
    assert.equal(await sendTelegram("x"), false);
    assert.equal(calls.length, 0);
  });

  it("sendMessage с parse_mode HTML", async () => {
    setBot();
    mock([() => new Response('{"ok":true}')]);
    assert.equal(await sendTelegram("<b>a</b>"), true);
    assert.equal(calls[0].url, "https://api.telegram.org/bot123:token/sendMessage");
    assert.deepEqual(JSON.parse(calls[0].body), {
      chat_id: "42", text: "<b>a</b>", parse_mode: "HTML", disable_web_page_preview: true,
    });
  });

  it("500 — один повтор; 400 — без повтора; сбой сети — проглатывается", async () => {
    setBot();
    mock([() => new Response("", { status: 500 }), () => new Response('{"ok":true}')]);
    assert.equal(await sendTelegram("x"), true);
    assert.equal(calls.length, 2);
    mock([() => new Response("", { status: 400 })]);
    assert.equal(await sendTelegram("x"), false);
    assert.equal(calls.length, 1);
    mock([() => Promise.reject(new TypeError("fetch failed"))]);
    assert.equal(await sendTelegram("x"), false);
    assert.equal(calls.length, 2);
    // 429 с долгим retry_after — не ждём
    mock([() => new Response('{"parameters":{"retry_after":30}}', { status: 429 })]);
    assert.equal(await sendTelegram("x"), false);
    assert.equal(calls.length, 1);
  });

  it("TELEGRAM_API_BASE — только loopback", () => {
    process.env.TELEGRAM_API_BASE = "http://127.0.0.1:3101/";
    assert.equal(telegramEndpoint(), "http://127.0.0.1:3101");
    process.env.TELEGRAM_API_BASE = "https://evil.example";
    assert.equal(telegramEndpoint(), "https://api.telegram.org");
  });
});

describe("CRON_SECRET", async () => {
  const { isCronSecret } = await import("../lib/telegram-notify/daily");
  it("только Bearer = CRON_SECRET (≥ 16 символов)", () => {
    process.env.CRON_SECRET = "cron-secret-0123456789";
    assert.equal(isCronSecret("Bearer cron-secret-0123456789"), true);
    assert.equal(isCronSecret("Bearer cron-secret-012345678"), false);
    assert.equal(isCronSecret(null), false);
    assert.equal(isCronSecret("cron-secret-0123456789x"), false);
    process.env.CRON_SECRET = "short";
    assert.equal(isCronSecret("Bearer short"), false);
  });
});

describe("alertTransition: сравнение-и-запись", async () => {
  const { alertTransition } = await import("../lib/telegram-notify/state");
  type Row = Record<string, unknown> & { key: string; version: number };
  /** Минимальная «таблица» telegram_alert_state с update … eq(version). */
  function fakeAdmin(rows: Map<string, Row>, opts: { steal?: boolean } = {}) {
    return {
      from() {
        const filters: Record<string, unknown> = {};
        let patch: Record<string, unknown> | null = null;
        const q = {
          select() {
            return q;
          },
          eq(col: string, v: unknown) {
            filters[col] = v;
            return q;
          },
          async maybeSingle() {
            return { data: rows.get(filters.key as string) ?? null, error: null };
          },
          async upsert(v: { key: string }) {
            if (!rows.has(v.key))
              rows.set(v.key, { key: v.key, alerting: false, last_alert_at: null, last_value: null, counters: {}, version: 0 });
            return { error: null };
          },
          update(p: Record<string, unknown>) {
            patch = p;
            return q;
          },
          then(resolve: (r: unknown) => void) {
            const row = rows.get(filters.key as string);
            if (opts.steal && row) row.version += 1; // другой инстанс успел раньше
            if (patch && row && row.version === filters.version) {
              Object.assign(row, patch);
              return resolve({ data: [{ key: row.key }], error: null });
            }
            return resolve({ data: [], error: null });
          },
        };
        return q;
      },
    } as never;
  }

  it("алерт, тишина в кулдаун, восстановилось", async () => {
    const rows = new Map<string, Row>();
    const admin = fakeAdmin(rows);
    const t0 = new Date("2026-12-01T06:00:00Z");
    assert.equal(await alertTransition(admin, "ai", true, 60 * MIN, 4, t0), "alert");
    assert.equal(rows.get("ai")?.alerting, true);
    assert.equal(await alertTransition(admin, "ai", true, 60 * MIN, 5, new Date(t0.getTime() + 5 * MIN)), "none");
    assert.equal(await alertTransition(admin, "ai", false, 60 * MIN, 0, new Date(t0.getTime() + 6 * MIN)), "recovered");
    assert.equal(await alertTransition(admin, "ai", false, 60 * MIN, 0, new Date(t0.getTime() + 7 * MIN)), "none");
  });

  it("проиграл гонку — не шлёт", async () => {
    const rows = new Map<string, Row>();
    const admin = fakeAdmin(rows, { steal: true });
    assert.equal(await alertTransition(admin, "server", true, 30 * MIN, 12), "none");
  });
});
