/**
 * Сессии тестовых пользователей заранее — чтобы сценарии не били по Supabase
 * Auth (/token: 150 запросов за 5 мин с одного IP по умолчанию) и по нашему
 * лимиту входа /api/auth/login. Их лимиты меряет отдельный малый сценарий
 * s0-auth.js.
 *
 *   npx tsx scripts/load/sessions.ts             — войти всеми из accounts.json
 *   npx tsx scripts/load/sessions.ts --refresh   — обновить истекающие
 *   npx tsx scripts/load/sessions.ts --students 500 --teachers 40
 *
 * Пишет scripts/load/.state/sessions.json (.gitignore): токены — секреты,
 * не отправлять и не коммитить. Время жизни access-токена — настройка
 * staging (docs/load-test-setup.md, шаг 6): по умолчанию 1 ч.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadTarget, SESSIONS_FILE, STATE_DIR, type Target } from "./config";
import type { LoadAccount, LoadAccounts } from "./seed-core";

export type LoadSession = LoadAccount & {
  access_token: string;
  refresh_token: string;
  /** Unix, с */
  expires_at: number;
};
export type Sessions = {
  target: string;
  createdAt: string;
  students: LoadSession[];
  teachers: LoadSession[];
};

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Фиктивный токен Turnstile: его принимает тестовый секрет на staging. */
const CAPTCHA_TOKEN = process.env.CAPTCHA_TOKEN || "XXXX.DUMMY.TOKEN.XXXX";

/** /auth/v1/token: 429 — подождать и повторить (лимит на IP). */
async function token(
  t: Target,
  grant: "password" | "refresh_token",
  body: Record<string, unknown>,
) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(
      `${t.supabaseUrl}/auth/v1/token?grant_type=${grant}`,
      {
        method: "POST",
        headers: {
          apikey: t.publishableKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    if (res.status === 429 && attempt < 20) {
      process.stdout.write(" [429 — пауза 30 с]");
      await sleep(30_000);
      continue;
    }
    const data = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_at?: number;
      expires_in?: number;
      msg?: string;
      error_description?: string;
    };
    if (!res.ok || !data.access_token)
      throw new Error(
        `HTTP ${res.status}: ${data.error_description ?? data.msg ?? "нет токена"}`,
      );
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token ?? "",
      expires_at:
        data.expires_at ??
        Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600),
    };
  }
}

async function main() {
  const t = loadTarget();
  const accountsFile = join(STATE_DIR, "accounts.json");
  if (!existsSync(accountsFile)) {
    console.error("Нет .state/accounts.json — сначала seed-staging.ts");
    process.exit(1);
  }
  const acc = JSON.parse(readFileSync(accountsFile, "utf8")) as LoadAccounts & {
    target: string;
  };
  if (acc.target !== t.supabaseUrl) {
    console.error(
      "accounts.json засеян в другой проект — пересейте или проверьте .env.staging.local",
    );
    process.exit(1);
  }
  const refresh = process.argv.includes("--refresh");
  const prev: Sessions | null = existsSync(SESSIONS_FILE)
    ? (JSON.parse(readFileSync(SESSIONS_FILE, "utf8")) as Sessions)
    : null;
  if (refresh && (!prev || prev.target !== t.supabaseUrl)) {
    console.error("Нечего обновлять: нет sessions.json для этой цели");
    process.exit(1);
  }

  const nStudents = Number(arg("students") ?? acc.students.length);
  const nTeachers = Number(arg("teachers") ?? acc.teachers.length);
  const out: Sessions = {
    target: t.supabaseUrl,
    createdAt: new Date().toISOString(),
    students: [],
    teachers: [],
  };
  // Обновлять — то, что истечёт в ближайшие 2 ч
  const soon = Math.floor(Date.now() / 1000) + 2 * 3600;
  const parallel = Number(arg("parallel") ?? 3);

  for (const [kind, list, n] of [
    ["students", refresh ? prev!.students : acc.students, nStudents],
    ["teachers", refresh ? prev!.teachers : acc.teachers, nTeachers],
  ] as const) {
    const todo = (list as (LoadAccount | LoadSession)[]).slice(0, n);
    const done: LoadSession[] = [];
    let next = 0;
    process.stdout.write(`${kind}: `);
    await Promise.all(
      Array.from({ length: parallel }, async () => {
        while (next < todo.length) {
          const a = todo[next++];
          const s = a as LoadSession;
          const fresh =
            refresh && s.expires_at > soon
              ? s
              : {
                  ...a,
                  ...(refresh
                    ? await token(t, "refresh_token", {
                        refresh_token: s.refresh_token,
                      })
                    : await token(t, "password", {
                        email: a.email,
                        password: acc.password,
                        // CAPTCHA staging с тестовым секретом Turnstile
                        gotrue_meta_security: { captcha_token: CAPTCHA_TOKEN },
                      })),
                };
          done.push(fresh as LoadSession);
          if (done.length % 100 === 0) process.stdout.write(`${done.length} `);
        }
      }),
    );
    done.sort((a, b) => a.id.localeCompare(b.id));
    out[kind] = done;
    console.log(`— ${done.length}`);
  }
  writeFileSync(SESSIONS_FILE, JSON.stringify(out));
  const minLeft =
    Math.min(...[...out.students, ...out.teachers].map((s) => s.expires_at)) -
    Date.now() / 1000;
  console.log(
    `Сохранено: ${SESSIONS_FILE}. Ближайший токен истекает через ${Math.round(minLeft / 60)} мин.`,
  );
  if (minLeft < 4 * 3600)
    console.log(
      "⚠ Токены живут меньше 4 ч: перед долгим прогоном — sessions.ts --refresh, или увеличьте Access token expiry в staging (шаг 6 инструкции).",
    );
}

if (require.main === module)
  main().catch((e) => {
    console.error(`\nОшибка: ${(e as Error).message}`);
    process.exit(1);
  });
