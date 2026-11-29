import { expect, test } from "@playwright/test";
import { E2E_BASE, E2E_CRON_SECRET, E2E_EMAIL } from "../config";
import {
  accountFullName,
  adminDb,
  clearTelegramMessages,
  telegramMessages,
} from "../helpers";

/**
 * «Telegram-дежурный» (lib/telegram-notify): утренняя сводка по cron.
 * Bot API — заглушка стенда (scripts/e2e/server.ts), реальных отправок нет.
 * Пока миграции 20261202120000…120200 не применены к TEST, сценарии со
 * сводкой пропускаются (проверка доступа идёт всегда).
 */

const URL_ = `${E2E_BASE}/api/cron/daily-report`;

async function migrated() {
  const { error } = await adminDb().rpc("telegram_login_progress");
  return !error;
}

test.describe("Telegram-дежурный: утренняя сводка", () => {
  test("без CRON_SECRET и с неверным — 401", async ({ request }) => {
    expect((await request.get(URL_)).status()).toBe(401);
    const wrong = await request.get(URL_, {
      headers: { authorization: "Bearer wrong-secret-wrong-secret" },
    });
    expect(wrong.status()).toBe(401);
  });

  test("?dry=1 — тексты без отправки и без личных данных", async ({ request }) => {
    test.skip(!(await migrated()), "миграции telegram_* ещё не применены к TEST");
    await clearTelegramMessages();
    const r = await request.get(`${URL_}?dry=1&weekly=1`, {
      headers: { authorization: `Bearer ${E2E_CRON_SECRET}` },
    });
    expect(r.status()).toBe(200);
    const { messages } = (await r.json()) as { messages: string[] };
    expect(messages).toHaveLength(2);
    expect(messages[0]).toContain("Утренняя сводка");
    expect(messages[0]).toContain("Вся платформа");
    expect(messages[1]).toContain("Неделя");
    const text = messages.join("\n");
    for (const role of ["admin", "teacher", "student"] as const) {
      expect(text).not.toContain(E2E_EMAIL[role]);
      const name = await accountFullName(role);
      if (name) expect(text).not.toContain(name);
    }
    expect(text).not.toMatch(/@/);
    expect(await telegramMessages()).toHaveLength(0);
  });

  test("сводка уходит в Bot API (заглушка), HTML", async ({ request }) => {
    test.skip(!(await migrated()), "миграции telegram_* ещё не применены к TEST");
    await clearTelegramMessages();
    const r = await request.get(URL_, {
      headers: { authorization: `Bearer ${E2E_CRON_SECRET}` },
    });
    expect(r.status()).toBe(200);
    const body = (await r.json()) as { sent: number };
    expect(body.sent).toBeGreaterThanOrEqual(1);
    const sent = await telegramMessages();
    const report = sent.find((m) => m.text.includes("Утренняя сводка"));
    expect(report?.parse_mode).toBe("HTML");
    expect(report?.chat_id).toBe("1");
  });
});
