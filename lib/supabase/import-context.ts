import "server-only";

import type { ImportContext, RawRow } from "@/lib/data/import";
import type { requireAdmin } from "./admin";

/** Клиент под сессией админа (RLS — его учреждение). */
export type AdminSession = Extract<
  Awaited<ReturnType<typeof requireAdmin>>,
  { ok: true }
>["supabase"];

export const MAX_IMPORT_ROWS = 2000;

/** Все строки таблицы: PostgREST отдаёт не больше 1000 за раз. */
async function selectAll<T>(
  db: AdminSession,
  table: string,
  columns: string,
  key = "id",
) {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from(table)
      .select(columns)
      .order(key)
      .range(from, from + 999);
    if (error) throw error;
    out.push(...((data ?? []) as T[]));
    if ((data?.length ?? 0) < 1000) return out;
  }
}

/** Свежие данные для проверки (файл мог устареть, пока его смотрели). */
export async function loadImportContext(
  db: AdminSession,
): Promise<ImportContext> {
  const [groups, subjects, students, iins, teachers, departments, specialties] =
    await Promise.all([
      selectAll<{ id: string; course: number }>(db, "groups", "id, course"),
      selectAll<{ id: string; name: string }>(db, "subjects", "id, name"),
      selectAll<{ id: string; email: string; archived_at: string | null }>(
        db,
        "students",
        "id, email, archived_at",
      ),
      // ИИН — отдельная таблица, читает только админ
      selectAll<{ student_id: string; iin: string }>(
        db,
        "student_private",
        "student_id, iin",
        "student_id",
      ),
      selectAll<{ id: string; email: string; archived_at: string | null }>(
        db,
        "teachers",
        "id, email, archived_at",
      ),
      selectAll<{ name: string }>(db, "departments", "name", "name"),
      selectAll<{ id: string; code: string | null; name: string }>(
        db,
        "specialties",
        "id, code, name",
      ),
    ]);
  const iinOf = new Map(iins.map((p) => [p.student_id, p.iin]));
  return {
    groups,
    subjects,
    students: students.map((s) => ({
      id: s.id,
      email: s.email,
      iin: iinOf.get(s.id) ?? null,
      archivedAt: s.archived_at,
    })),
    teachers: teachers.map((t) => ({
      id: t.id,
      email: t.email,
      archivedAt: t.archived_at,
    })),
    departments,
    specialties: specialties.map((s) => ({ ...s, code: s.code ?? "" })),
  };
}

/** Строки файла из тела запроса: null — запрос собран неправильно. */
export function rowsFromBody(rows: unknown): RawRow[] | null {
  const ok =
    Array.isArray(rows) &&
    rows.every(
      (r) =>
        r &&
        typeof r.row === "number" &&
        r.values &&
        typeof r.values === "object" &&
        Object.values(r.values).every((v) => typeof v === "string"),
    );
  return ok ? (rows as RawRow[]) : null;
}
