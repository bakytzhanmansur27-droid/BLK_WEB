/**
 * Сервер E2E (Playwright webServer): мок Gemini на MOCK_GEMINI_PORT +
 * next build / next start на E2E_PORT с ключами staging.
 *
 * Окружение — явно, главнее .env.local: Supabase — staging (после сверки с
 * продакшеном, config.ts), GEMINI_API_KEY — фиктивный, GEMINI_BASE_URL —
 * мок (lib/ai/server.ts принимает только loopback), push и Sentry выключены,
 * Turnstile — тестовый ключ, который всегда проходит (config.ts).
 * После старта адрес Supabase сверяется с CSP (connect-src).
 *
 *   E2E_SKIP_BUILD=1 — без сборки (уже собрано этой командой)
 *
 * Заглушка Telegram: POST /bot<токен>/sendMessage → ok; GET /__telegram —
 * принятые сообщения, DELETE — очистить.
 * Мок Gemini: POST …:generateContent → короткий ответ; GET /__calls —
 * тела запросов (тест проверяет, что ушло в модель), DELETE /__calls —
 * очистить.
 */
import { createServer, type IncomingMessage } from "node:http";
import { connectHosts, nextBuild, nextStart } from "../support/next-server";
import {
  E2E_CRON_SECRET,
  E2E_PORT,
  E2E_TELEGRAM_TOKEN,
  E2E_TURNSTILE_SITE_KEY,
  MOCK_GEMINI_TEXT,
  MOCK_GEMINI_BASE,
  MOCK_GEMINI_PORT,
  e2eTarget,
} from "./config";

const calls: { model: string; body: unknown }[] = [];
/** Сообщения заглушки Bot API (sendMessage) — GET / DELETE /__telegram */
const telegram: unknown[] = [];

const readBody = (req: IncomingMessage) =>
  new Promise<string>((resolve) => {
    let raw = "";
    req.on("data", (d) => (raw += d));
    req.on("end", () => resolve(raw));
  });

type MockBody = {
  contents?: { parts?: { text?: string }[] }[];
  generationConfig?: { responseSchema?: { properties?: Record<string, unknown> } };
};

/**
 * Материалы экзамена (/api/ai/exam-bank) — детерминированно: «Найти ответы»
 * — первый вариант с high, вопрос со словом «неоднозначн» — без ответа и
 * low; «Умный разбор» — блоки «N. вопрос» с вариантами «- …», ответ —
 * строка «Ответ: N». null — не запрос банка.
 */
function examBankMock(body: MockBody): string | null {
  const props = body?.generationConfig?.responseSchema?.properties ?? {};
  const text = body?.contents?.at(-1)?.parts?.map((p) => p.text ?? "").join("") ?? "";
  if ("answers" in props) {
    const blocks = text.split(/\n(?=\d+\. )/).filter((b) => /^\s*\d+\. /.test(b) || /<questions>\n\d+\. /.test(b));
    const answers = blocks.map((b, i) =>
      /неоднозначн/i.test(b)
        ? { index: i, correct: null, confidence: "low", explanation: "" }
        : { index: i, correct: 0, confidence: "high", explanation: "Пояснение заглушки E2E." },
    );
    return JSON.stringify({ answers });
  }
  if ("questions" in props) {
    const questions = text
      .split(/\n(?=\d+\. )/)
      .map((b) => b.replace(/<\/?material>/g, "").trim())
      .filter((b) => /^\d+\. /.test(b))
      .map((b) => {
        const lines = b.split("\n").map((l) => l.trim()).filter(Boolean);
        const options = lines.filter((l) => l.startsWith("- ")).map((l) => l.slice(2));
        const answer = /Ответ:\s*(\d+)/.exec(b);
        return {
          text: lines[0].replace(/^\d+\.\s*/, ""),
          options,
          correct: answer ? Number(answer[1]) - 1 : null,
          topic: "",
          explanation: "",
        };
      });
    return JSON.stringify({ questions });
  }
  return null;
}

function startGeminiMock() {
  const server = createServer(async (req, res) => {
    const url = req.url ?? "/";
    if (url === "/__telegram") {
      if (req.method === "DELETE") telegram.length = 0;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(telegram));
      return;
    }
    if (req.method === "POST" && url === `/bot${E2E_TELEGRAM_TOKEN}/sendMessage`) {
      try {
        telegram.push(JSON.parse(await readBody(req)));
      } catch {}
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, result: { message_id: telegram.length } }));
      return;
    }
    if (url === "/__calls") {
      if (req.method === "DELETE") calls.length = 0;
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(calls));
      return;
    }
    const m = /\/models\/([\w.-]+):(generateContent|streamGenerateContent)$/.exec(
      url.split("?")[0],
    );
    if (req.method !== "POST" || !m) {
      res.writeHead(404).end();
      return;
    }
    const raw = await readBody(req);
    let body: unknown = null;
    try {
      body = JSON.parse(raw);
    } catch {}
    calls.push({ model: m[1], body });
    if (m[2] === "streamGenerateContent") {
      // Стриминг (?alt=sse): тот же текст двумя событиями, как у Google
      const half = Math.ceil(MOCK_GEMINI_TEXT.length / 2);
      const event = (text: string, last: boolean) =>
        `data: ${JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text }] },
              ...(last ? { finishReason: "STOP" } : {}),
            },
          ],
        })}\r\n\r\n`;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(event(MOCK_GEMINI_TEXT.slice(0, half), false));
      setTimeout(
        () => res.end(event(MOCK_GEMINI_TEXT.slice(half), true)),
        150,
      );
      return;
    }
    const bankText = examBankMock(body as MockBody);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        candidates: [
          {
            content: { parts: [{ text: bankText ?? MOCK_GEMINI_TEXT }] },
            finishReason: "STOP",
          },
        ],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
      }),
    );
  });
  return new Promise<void>((resolve) =>
    server.listen(MOCK_GEMINI_PORT, "127.0.0.1", () => resolve()),
  );
}

async function main() {
  const target = e2eTarget();
  const env: Record<string, string> = {
    NEXT_PUBLIC_SUPABASE_URL: target.supabaseUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: target.publishableKey,
    SUPABASE_SECRET_KEY: target.secretKey,
    NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${E2E_PORT}`,
    GEMINI_API_KEY: "e2e-mock-key-not-a-real-key",
    GEMINI_BASE_URL: `${MOCK_GEMINI_BASE}/v1beta/models`,
    GEMINI_MODEL: "",
    GEMINI_FALLBACK_MODEL: "",
    GEMINI_LITE_FALLBACK_MODEL: "",
    NEXT_PUBLIC_VAPID_PUBLIC_KEY: "",
    VAPID_PRIVATE_KEY: "",
    PUSH_DISPATCH_SECRET: "",
    CRON_SECRET: E2E_CRON_SECRET,
    TELEGRAM_BOT_TOKEN: E2E_TELEGRAM_TOKEN,
    TELEGRAM_CHAT_ID: "1",
    TELEGRAM_API_BASE: MOCK_GEMINI_BASE,
    NEXT_PUBLIC_SENTRY_DSN: "",
    SENTRY_AUTH_TOKEN: "",
    NEXT_PUBLIC_TURNSTILE_SITE_KEY: E2E_TURNSTILE_SITE_KEY,
  };
  await startGeminiMock();
  if (!process.env.E2E_SKIP_BUILD) nextBuild(env);
  const server = await nextStart(env, E2E_PORT);
  const hosts = await connectHosts(server.base);
  const supabaseHost = new URL(target.supabaseUrl).host;
  if (
    !hosts.includes(supabaseHost) ||
    hosts.some((h) => h !== supabaseHost && !/^127\.0\.0\.1(:\d+)?$/.test(h))
  ) {
    server.stop();
    throw new Error(
      `STOP: сервер E2E ходит не на staging (${hosts.join(", ")}) — пересоберите без E2E_SKIP_BUILD`,
    );
  }
  console.log(
    `E2E: ${server.base} → Supabase ${supabaseHost}, мок Gemini ${MOCK_GEMINI_BASE}`,
  );
  const stop = () => {
    server.stop();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  server.child.on("exit", (code) => process.exit(code ?? 1));
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
