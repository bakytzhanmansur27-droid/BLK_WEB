/**
 * Стенд для Route Handlers /api/* без сети и без Next: модули подменяются
 * в кеше require (tsx собирает scripts как CommonJS) до загрузки маршрута.
 *
 *   server-only            — пустой модуль (в Node он бросает)
 *   lib/supabase/server.ts — createClient() отдаёт клиент «сессии» стенда
 *   @supabase/supabase-js  — createClient(url, key): секретный ключ — клиент
 *                            «admin», публичный — «anon» (вход по паролю)
 *   next/server            — настоящий, только after() выполняет задачу сразу
 *   fetch                  — записывается; запросы к Gemini видны в geminiCalls()
 *
 * Сессия — setSession({ uid, role, institutionId, aal, ... }) или null.
 * Ответы RPC и таблиц — rpc() / table(); все обращения — в calls.
 */
import { createRequire } from "node:module";
import { join } from "node:path";

const require = createRequire(__filename);

export const SITE = "http://app.test";
export const SECRET_KEY = "sb_secret_route_harness_key";
export const PUBLISHABLE_KEY = "sb_publishable_route_harness_key";
export const GEMINI_KEY = "gemini-route-harness-key";
export const PUSH_SECRET = "push-secret-route-harness-0123456789";

Object.assign(process.env, {
  NEXT_PUBLIC_SUPABASE_URL: "http://supabase.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE_KEY,
  NEXT_PUBLIC_SITE_URL: SITE,
  SUPABASE_SECRET_KEY: SECRET_KEY,
  GEMINI_API_KEY: GEMINI_KEY,
  PUSH_DISPATCH_SECRET: PUSH_SECRET,
  CRON_SECRET: PUSH_SECRET,
});

export type Session = {
  uid: string;
  email?: string;
  /** profiles.role; null — профиля нет */
  role: "admin" | "teacher" | "student" | "developer" | null;
  institutionId: string | null;
  aal?: "aal1" | "aal2";
  /** Аккаунту нужна 2FA, а сессия aal1: база отвечает PT401 */
  mfaPending?: boolean;
};

export type Call = {
  client: "session" | "admin" | "anon";
  kind: "rpc" | "from" | "auth" | "storage";
  name: string;
  args?: unknown;
  filters?: [string, string, unknown][];
  payload?: unknown;
};

type Result = { data: unknown; error: unknown };
type RpcHandler = (
  args: Record<string, unknown>,
  client: Call["client"],
) => Result;

let session: Session | null = null;
const rpcs = new Map<string, RpcHandler>();
const tables = new Map<string, Record<string, unknown>[]>();
/** Файлы Storage стенда: «бакет/путь» → байты */
const files = new Map<string, Uint8Array>();
export function storageFile(bucket: string, path: string, bytes: Uint8Array) {
  files.set(`${bucket}/${path}`, bytes);
}
export const storageFiles = () => [...files.keys()];
/** Когда «загружен» файл стенда (для list); без записи — сейчас. */
const createdAt = new Map<string, Date>();
export function storageCreatedAt(bucket: string, path: string, at: Date) {
  createdAt.set(`${bucket}/${path}`, at);
}
export const calls: Call[] = [];
export const fetches: { url: string; body: string }[] = [];
let signIn: (email: string, password: string) => Result = () => ({
  data: { session: null, user: null },
  error: {
    code: "invalid_credentials",
    status: 400,
    message: "Invalid login credentials",
  },
});

/** Ответ verifyOtp (ссылки из писем, /auth/confirm); по умолчанию — успех. */
let verifyOtp: (args: { type: string; token_hash: string }) => Result = () =>
  ok({ session: { access_token: "a" }, user: { id: "u-link" } });
export function onVerifyOtp(fn: typeof verifyOtp) {
  verifyOtp = fn;
}

export function setSession(s: Session | null) {
  session = s;
}
export function rpc(name: string, handler: RpcHandler) {
  rpcs.set(name, handler);
}
export function table(name: string, rows: Record<string, unknown>[]) {
  tables.set(name, rows);
}
/** Ответ на insert(...).select(): строка, которую «вернула база», или ошибка */
const inserts = new Map<string, (payload: unknown) => Result>();
export function onInsert(name: string, fn: (payload: unknown) => Result) {
  inserts.set(name, fn);
}
export function onSignIn(fn: typeof signIn) {
  signIn = fn;
}
/**
 * Ответ Gemini: по умолчанию 400 (тестам важен факт вызова), onGemini — свой;
 * url — по нему видно модель (…/models/<модель>:generateContent).
 */
let gemini: ((body: string, url: string) => Response) | null = null;
export function onGemini(fn: typeof gemini) {
  gemini = fn;
}
/** Успешный ответ generateContent с текстом и finishReason. */
export const geminiReply = (text: string, finishReason = "STOP") =>
  new Response(
    JSON.stringify({
      candidates: [{ content: { parts: [{ text }] }, finishReason }],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
/** Ответ streamGenerateContent (?alt=sse): каждый кусок — отдельное событие. */
export const geminiStream = (pieces: string[], finishReason = "STOP") =>
  new Response(
    pieces
      .map(
        (text, i) =>
          `data: ${JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text }] },
                ...(i === pieces.length - 1 ? { finishReason } : {}),
              },
            ],
          })}\r\n\r\n`,
      )
      .join(""),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
export const geminiCalls = () =>
  fetches.filter((f) => f.url.includes("generativelanguage.googleapis.com"));
export const adminCalls = () => calls.filter((c) => c.client === "admin");

/** Сброс между тестами: без сессии, RPC по умолчанию, пустые таблицы. */
export function reset() {
  session = null;
  rpcs.clear();
  tables.clear();
  files.clear();
  createdAt.clear();
  inserts.clear();
  calls.length = 0;
  fetches.length = 0;
  logs.length = 0;
  gemini = null;
  verifyOtp = () =>
    ok({ session: { access_token: "a" }, user: { id: "u-link" } });
  signIn = () => ({
    data: { session: null, user: null },
    error: {
      code: "invalid_credentials",
      status: 400,
      message: "Invalid login credentials",
    },
  });
}

const ok = (data: unknown): Result => ({ data, error: null });
const PT401 = {
  code: "PT401",
  message: "Нужен код двухфакторной аутентификации",
};

/** Ответы базы по умолчанию — как у настоящих функций для этой сессии. */
function defaultRpc(name: string, client: Call["client"]): Result {
  if (client === "session" && session?.mfaPending && name !== "app_status")
    return { data: null, error: PT401 };
  switch (name) {
    case "is_developer":
      return ok(session?.role === "developer");
    case "app_status":
      return ok({ mfa_ok: !session?.mfaPending, must_change_password: false });
    case "teaches_subject":
      return ok(false);
    case "take_ai_quota":
      return ok({ ok: true });
    case "login_throttle_check":
      return ok(0);
    default:
      return ok(null);
  }
}

/** .range() как у PostgREST: страница, count, за концом списка — PGRST103. */
function paged(rows: unknown[], from: number, to: number) {
  if (from > 0 && from >= rows.length)
    return {
      data: null,
      count: null,
      error: { code: "PGRST103", message: "Requested range not satisfiable" },
    };
  return { data: rows.slice(from, to + 1), count: rows.length, error: null };
}

/** Запрос к таблице: цепочка PostgREST, фильтры eq/neq/in/ilike по строкам table(). */
function query(client: Call["client"], name: string) {
  const call: Call = { client, kind: "from", name, filters: [] };
  calls.push(call);
  let op = "select";
  let single = false;
  let range: [number, number] | null = null;
  const builder: Record<string, unknown> = {};
  const chain =
    (fn?: (...a: unknown[]) => void) =>
    (...a: unknown[]) => {
      fn?.(...a);
      return builder;
    };
  for (const m of ["select", "order", "limit", "returns", "throwOnError"])
    builder[m] = chain();
  for (const m of ["insert", "update", "upsert", "delete"])
    builder[m] = chain((payload) => {
      op = m;
      call.payload = payload;
      call.name = `${name}.${m}`;
    });
  for (const f of ["eq", "neq", "in", "ilike", "is", "gt", "lt", "gte", "lte"])
    builder[f] = chain((column, value) =>
      call.filters!.push([f, String(column), value]),
    );
  builder.or = chain((value, opts) =>
    call.filters!.push([
      "or",
      (opts as { referencedTable?: string } | undefined)?.referencedTable ?? "",
      value,
    ]),
  );
  builder.range = chain((from, to) => {
    range = [from as number, to as number];
    call.filters!.push(["range", "", range]);
  });
  builder.maybeSingle = chain(() => (single = true));
  builder.single = chain(() => (single = true));
  builder.then = (
    resolve: (r: Result) => unknown,
    reject: (e: unknown) => unknown,
  ) => {
    try {
      if (client === "session" && session?.mfaPending)
        return Promise.resolve({ data: null, error: PT401 }).then(
          resolve,
          reject,
        );
      let rows =
        name === "profiles" && client === "session" && !tables.has("profiles")
          ? session?.role
            ? [
                {
                  id: session.uid,
                  role: session.role,
                  institution_id: session.institutionId,
                  settings: {},
                },
              ]
            : []
          : (tables.get(name) ?? []);
      for (const [f, column, value] of call.filters!) {
        rows = rows.filter((r) => {
          const v = r[column];
          if (f === "eq") return v === value;
          if (f === "neq") return v !== value;
          if (f === "in") return (value as unknown[]).includes(v);
          if (f === "ilike")
            return (
              String(v).toLowerCase() ===
              String(value).replace(/\\/g, "").toLowerCase()
            );
          return true;
        });
      }
      if (op === "insert" && inserts.has(name)) {
        const r = inserts.get(name)!(call.payload);
        return Promise.resolve(r).then(resolve, reject);
      }
      if (op === "select" && range)
        return Promise.resolve(paged(rows, ...range)).then(resolve, reject);
      const data = op === "select" ? (single ? (rows[0] ?? null) : rows) : null;
      return Promise.resolve(ok(data)).then(resolve, reject);
    } catch (e) {
      return Promise.reject(e).then(resolve, reject);
    }
  };
  return builder;
}

function fakeClient(client: Call["client"]) {
  const auth = (name: string, args?: unknown) =>
    calls.push({ client, kind: "auth", name, args });
  const admin = {
    createUser: async (args: unknown) => {
      auth("admin.createUser", args);
      return ok({ user: { id: "00000000-0000-4000-8000-00000000c0de" } });
    },
    deleteUser: async (id: unknown) => (auth("admin.deleteUser", id), ok(null)),
    inviteUserByEmail: async (email: unknown) => {
      auth("admin.inviteUserByEmail", email);
      return ok({ user: { id: "00000000-0000-4000-8000-00000000beef" } });
    },
    listUsers: async () => ok({ users: [] }),
    getUserById: async () => ok({ user: null }),
    mfa: {
      listFactors: async (args: unknown) => {
        auth("admin.mfa.listFactors", args);
        return ok({ factors: [{ id: "factor-1" }] });
      },
      deleteFactor: async (args: unknown) => (
        auth("admin.mfa.deleteFactor", args),
        ok(null)
      ),
    },
  };
  const storage = {
    from: (bucket: string) => {
      const record = (name: string, args: unknown) =>
        calls.push({
          client,
          kind: "storage",
          name: `${bucket}.${name}`,
          args,
        });
      return {
        download: async (path: string) => {
          record("download", path);
          const bytes = files.get(`${bucket}/${path}`);
          return bytes
            ? ok(new Blob([bytes as unknown as BlobPart]))
            : { data: null, error: { message: "Object not found" } };
        },
        upload: async (path: string, body: unknown) => {
          record("upload", path);
          if (body instanceof Uint8Array) files.set(`${bucket}/${path}`, body);
          return ok({ path });
        },
        // Файлы папки: created_at — из storageCreatedAt (по умолчанию сейчас)
        list: async (folder: string) => {
          record("list", folder);
          const prefix = `${bucket}/${folder}/`;
          return ok(
            [...files.keys()]
              .filter((k) => k.startsWith(prefix))
              .map((k) => ({
                id: k,
                name: k.slice(prefix.length),
                created_at: (
                  createdAt.get(k) ?? new Date()
                ).toISOString(),
              })),
          );
        },
        remove: async (paths: string[]) => {
          record("remove", paths);
          for (const p of paths) files.delete(`${bucket}/${p}`);
          return ok([]);
        },
        createSignedUrl: async (path: string) => {
          record("createSignedUrl", path);
          return ok({
            signedUrl: `http://supabase.test/sign/${bucket}/${path}`,
          });
        },
      };
    },
  };
  return {
    from: (name: string) => query(client, name),
    storage,
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      const call: Call = { client, kind: "rpc", name, args, filters: [] };
      calls.push(call);
      const handler = rpcs.get(name);
      const result =
        client === "session" && session?.mfaPending && name !== "app_status"
          ? { data: null, error: PT401 }
          : handler
            ? handler(args, client)
            : defaultRpc(name, client);
      // Цепочка после rpc: .order() записывается, .range() — страница
      const chained = Object.assign(Promise.resolve(result), {
        order: (column: string) => {
          call.filters!.push(["order", column, null]);
          return chained;
        },
        range: (from: number, to: number) => {
          call.filters!.push(["range", "", [from, to]]);
          return Promise.resolve(
            result.error || !Array.isArray(result.data)
              ? result
              : paged(result.data, from, to),
          );
        },
      });
      return chained;
    },
    auth: {
      getClaims: async () => {
        auth("getClaims");
        return client === "session" && session
          ? ok({
              claims: {
                sub: session.uid,
                aal: session.aal ?? "aal2",
                email: session.email,
              },
            })
          : ok(null);
      },
      getUser: async () => {
        auth("getUser");
        return ok({
          user:
            client === "session" && session
              ? { id: session.uid, email: session.email ?? "" }
              : null,
        });
      },
      signInWithPassword: async (args: {
        email: string;
        password: string;
        options?: { captchaToken?: string };
      }) => {
        auth("signInWithPassword", {
          email: args.email,
          captchaToken: args.options?.captchaToken,
        });
        return signIn(args.email, args.password);
      },
      verifyOtp: async (args: { type: string; token_hash: string }) => (
        auth("verifyOtp", args),
        verifyOtp(args)
      ),
      updateUser: async (args: unknown) => (
        auth("updateUser", Object.keys(args as object)),
        ok({ user: {} })
      ),
      signOut: async () => (auth("signOut"), { error: null }),
      admin,
    },
  };
}

// ---------------------------------------------------------------------------
// Подмена модулей
// ---------------------------------------------------------------------------
type CachedModule = NonNullable<(typeof require.cache)[string]>;
function inject(path: string, exports: unknown) {
  require.cache[path] = {
    id: path,
    filename: path,
    loaded: true,
    exports,
    children: [],
    paths: [],
  } as unknown as CachedModule;
}

// server-only в Next подставляет сборщик, в node_modules его нет
const SERVER_ONLY = join(__dirname, "server-only.stub.js");
const Module = require("node:module") as {
  _resolveFilename: (request: string, ...rest: unknown[]) => string;
};
const resolveFilename = Module._resolveFilename;
Module._resolveFilename = function (request: string, ...rest: unknown[]) {
  if (request === "server-only") return SERVER_ONLY;
  return resolveFilename.call(this, request, ...rest);
};
inject(SERVER_ONLY, {});
inject(require.resolve("../../lib/supabase/server"), {
  createClient: async () => fakeClient("session"),
});
inject(require.resolve("@supabase/supabase-js"), {
  createClient: (_url: string, key: string) =>
    fakeClient(key === SECRET_KEY ? "admin" : "anon"),
});
const nextServer = require("next/server") as { after: (task: unknown) => void };
nextServer.after = (task: unknown) => {
  if (typeof task === "function") void Promise.resolve().then(() => task());
};

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  const body = typeof init?.body === "string" ? init.body : "";
  fetches.push({ url, body });
  if (gemini && url.includes("generativelanguage.googleapis.com"))
    return gemini(body, url);
  // Gemini «отвечает» 400 (без повторов и запасной модели): тестам важен факт вызова
  return new Response(
    JSON.stringify({ error: { code: 400, message: "test" } }),
    {
      status: 400,
      headers: { "content-type": "application/json" },
    },
  );
}) as typeof fetch;

/** Логи сервера (console.error/warn) — копятся здесь, тесты проверяют их на утечки. */
export const logs: string[] = [];
const keep =
  (print: (...a: unknown[]) => void) =>
  (...args: unknown[]) => {
    logs.push(
      args
        .map((a) => {
          if (typeof a === "string") return a;
          try {
            return JSON.stringify(a);
          } catch {
            return String(a);
          }
        })
        .join(" "),
    );
    if (process.env.HARNESS_DEBUG) print(...args);
  };
console.error = keep(console.error.bind(console));
console.warn = keep(console.warn.bind(console));

/** Загрузить маршрут после подмены (app/api/<path>/route.ts). */
export function route<T = Record<string, (r: Request) => Promise<Response>>>(
  path: string,
): T {
  return require(`../../app/api/${path}/route`) as T;
}

/** Запрос к маршруту; origin: undefined — свой сайт, null — без заголовка Origin. */
export function request(
  method: string,
  path: string,
  opts: {
    body?: unknown;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
) {
  const headers = new Headers({ host: new URL(SITE).host, ...opts.headers });
  if (opts.origin !== null) headers.set("origin", opts.origin ?? SITE);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  return new Request(`${SITE}${path}`, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}

/** Ответ маршрута: статус и JSON. */
export async function respond(res: Response) {
  const text = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = JSON.parse(text);
  } catch {
    // не JSON
  }
  return { status: res.status, json, headers: res.headers };
}
