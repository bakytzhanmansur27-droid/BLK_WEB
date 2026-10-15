/**
 * Куда пишет сид нагрузки: в Supabase staging (REST секретным ключом, пачками)
 * или в PGlite (локальная проверка на настоящей схеме: миграции, триггеры,
 * RLS). Один интерфейс — один и тот же сид.
 */
import type { PGlite } from "@electric-sql/pglite";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Row, Table } from "./synthetic";

export type Sink = {
  insert(t: Table): Promise<void>;
  /** Аккаунт с подтверждённым email; id пользователя */
  createUser(email: string, password: string): Promise<string>;
  /** Сколько строк уже есть у учреждения в таблице */
  count(table: string, institutionId: string): Promise<number>;
};

const CHUNK = 1000;
const PARALLEL = 4;

async function inChunks<T>(
  items: T[],
  size: number,
  parallel: number,
  fn: (chunk: T[]) => Promise<void>,
) {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size)
    chunks.push(items.slice(i, i + size));
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(parallel, chunks.length) }, async () => {
      while (next < chunks.length) await fn(chunks[next++]);
    }),
  );
}

// ─── Supabase (staging) ────────────────────────────────────────────────────
export function restSink(url: string, secretKey: string): Sink {
  const client: SupabaseClient = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async insert(t) {
      let done = 0;
      await inChunks(t.rows, CHUNK, PARALLEL, async (rows) => {
        const q = t.conflict
          ? client
              .from(t.table)
              .upsert(rows, { onConflict: t.conflict, ignoreDuplicates: true })
          : client.from(t.table).insert(rows);
        const { error } = await q;
        if (error)
          throw new Error(
            `${t.table}: ${error.code ?? ""} ${error.message}`.trim(),
          );
        done += rows.length;
        if (t.rows.length > CHUNK)
          process.stdout.write(`\r  ${t.table}: ${done}/${t.rows.length}`);
      });
      if (t.rows.length > CHUNK) process.stdout.write("\n");
    },
    async createUser(email, password) {
      const { data, error } = await client.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
      });
      if (!error && data.user) return data.user.id;
      // Повторный запуск: аккаунт уже есть — id по профилю
      const { data: profile } = await client
        .from("profiles")
        .select("id")
        .eq("email", email)
        .maybeSingle();
      if (profile?.id) {
        await client.auth.admin.updateUserById(profile.id, { password });
        return profile.id as string;
      }
      throw new Error(`аккаунт ${email}: ${error?.message ?? "не создан"}`);
    },
    async count(table, institutionId) {
      const { count, error } = await client
        .from(table)
        .select("*", { count: "exact", head: true })
        .eq("institution_id", institutionId);
      if (error) throw new Error(`${table}: ${error.message}`);
      return count ?? 0;
    },
  };
}

// ─── PGlite (локальная проверка) ───────────────────────────────────────────
/** Колонки jsonb у сида (остальные массивы — массивы Postgres). */
const JSONB = new Set(["test_questions.options"]);

function literal(table: string, column: string, v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (Array.isArray(v) && !JSONB.has(`${table}.${column}`))
    return `array[${v.map((x) => literal(table, column, x)).join(",")}]`;
  if (typeof v === "object")
    return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function pgliteSink(pg: PGlite): Sink {
  return {
    async insert(t) {
      if (!t.rows.length) return;
      const columns = [...new Set(t.rows.flatMap((r) => Object.keys(r)))];
      for (let i = 0; i < t.rows.length; i += CHUNK) {
        const values = t.rows
          .slice(i, i + CHUNK)
          .map(
            (r: Row) =>
              `(${columns.map((c) => (c in r ? literal(t.table, c, r[c]) : "default")).join(", ")})`,
          )
          .join(",\n");
        await pg.exec(
          `insert into public.${t.table} (${columns.join(", ")}) values ${values}${t.conflict ? ` on conflict (${t.conflict}) do nothing` : ""};`,
        );
      }
    },
    async createUser(email) {
      const id = crypto.randomUUID();
      // Как Auth: подтверждённый email → профиль и привязка (link_person)
      await pg.query(
        "insert into auth.users (id, email, email_confirmed_at) values ($1, $2, now())",
        [id, email],
      );
      return id;
    },
    async count(table, institutionId) {
      const r = await pg.query<{ n: number }>(
        `select count(*)::int as n from public.${table} where institution_id = $1`,
        [institutionId],
      );
      return r.rows[0].n;
    },
  };
}
