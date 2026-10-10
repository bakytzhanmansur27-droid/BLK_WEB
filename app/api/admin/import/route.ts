import { NextResponse } from "next/server";
import { assignIds } from "@/lib/data/codes";
import {
  validateImport,
  type ImportContext,
  type ImportKind,
  type ImportReport,
  type RawRow,
  type StudentImport,
  type TeacherImport,
} from "@/lib/data/import";
import {
  STUDENT_STATUS_TO_DB,
  TEACHER_STATUS_TO_DB,
} from "@/lib/data/supabase-map";
import {
  createAdminClient,
  requireAdmin,
  siteOrigin,
} from "@/lib/supabase/admin";
import { errorInfo, logError } from "@/lib/supabase/errors";
import { invitePeople } from "@/lib/supabase/invite";

const MAX_ROWS = 2000;

type Session = Extract<
  Awaited<ReturnType<typeof requireAdmin>>,
  { ok: true }
>["supabase"];

/** Все строки таблицы: PostgREST отдаёт не больше 1000 за раз. */
async function selectAll<T>(
  db: Session,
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
async function loadContext(db: Session): Promise<ImportContext> {
  const [groups, subjects, students, iins, teachers] = await Promise.all([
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
  ]);
  return {
    groups,
    subjects,
    students: students.map((s) => ({
      id: s.id,
      email: s.email,
      iin: iins.find((p) => p.student_id === s.id)?.iin ?? null,
      archivedAt: s.archived_at,
    })),
    teachers: teachers.map((t) => ({
      id: t.id,
      email: t.email,
      archivedAt: t.archived_at,
    })),
  };
}

function dbErrorText(e: { code?: string; message?: string }) {
  if (e.code === "23505") return "такой email, ИИН или ID уже есть в базе";
  if (e.code === "23503") return "группа или дисциплина не найдена";
  if (e.code === "23514") return "значение не прошло проверку базы";
  return errorInfo(e).message;
}

function studentRow(id: string, s: StudentImport) {
  return {
    id,
    full_name: s.name,
    email: s.email,
    group_id: s.group,
    status: STUDENT_STATUS_TO_DB[s.status],
  };
}

/** ИИН / телефон — в student_private / teacher_private; null — нечего писать. */
function privateRow(
  kind: ImportKind,
  id: string,
  input: StudentImport | TeacherImport,
): { table: string; row: Record<string, string> } | null {
  if (kind === "students") {
    const { iin } = input as StudentImport;
    return iin
      ? { table: "student_private", row: { student_id: id, iin } }
      : null;
  }
  const phone = (input as TeacherImport).phone.trim();
  return phone
    ? { table: "teacher_private", row: { teacher_id: id, phone } }
    : null;
}

function teacherRow(id: string, t: TeacherImport) {
  return {
    id,
    full_name: t.name,
    email: t.email,
    department: t.department,
    position: t.position,
    status: TEACHER_STATUS_TO_DB[t.status],
  };
}

/**
 * POST { kind, rows } — импорт строк из Excel/CSV: повторная проверка,
 * запись под сессией админа (audit_log видит, кто добавил), приглашения
 * добавленным и итог IMPORT в журнал. Ответ — отчёт ImportReport.
 */
export async function POST(request: Request) {
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    kind?: ImportKind;
    rows?: RawRow[];
  } | null;
  const kind = body?.kind;
  const rows = body?.rows;
  const wellFormed =
    Array.isArray(rows) &&
    rows.every(
      (r) =>
        r &&
        typeof r.row === "number" &&
        r.values &&
        typeof r.values === "object" &&
        Object.values(r.values).every((v) => typeof v === "string"),
    );
  if ((kind !== "students" && kind !== "teachers") || !wellFormed)
    return NextResponse.json({ error: "Неверный запрос" }, { status: 400 });
  if (!rows.length || rows.length > MAX_ROWS)
    return NextResponse.json(
      { error: `В файле должно быть от 1 до ${MAX_ROWS} строк` },
      { status: 400 },
    );

  const db = auth.supabase;
  const report: ImportReport = { kind, added: [], skipped: [] };
  try {
    const ctx = await loadContext(db);
    const checked = validateImport(ctx, kind, rows);
    for (const r of checked)
      if (!r.input)
        report.skipped.push({
          row: r.row,
          name: r.values["ФИО"] ?? "",
          email: r.values["Email"] ?? "",
          reasons: r.errors,
        });

    const valid = checked.filter((r) => r.input);
    const taken = [
      ...(kind === "students" ? ctx.students : ctx.teachers).map((x) => x.id),
      ...valid.flatMap((r) => (r.input!.id ? [r.input!.id] : [])),
    ];
    const fresh = assignIds(
      kind,
      taken,
      valid.filter((r) => !r.input!.id).length,
    );
    const withIds = valid.map((r) => ({
      ...r,
      id: r.input!.id ?? fresh.shift()!,
    }));

    // Вставляем по одной: ошибка в строке не мешает остальным
    const inserted: typeof withIds = [];
    const notes = new Map<string, string>();
    for (const r of withIds) {
      const row: Record<string, unknown> =
        kind === "students"
          ? studentRow(r.id, r.input as StudentImport)
          : teacherRow(r.id, r.input as TeacherImport);
      let { error } = await db.from(kind).insert(row);
      const personal = privateRow(kind, r.id, r.input!);
      if (!error && personal) {
        const res = await db.from(personal.table).insert(personal.row);
        if (res.error) {
          // Без ИИН/телефона строку не оставляем — пропускаем целиком
          error = res.error;
          await db.from(kind).delete().eq("id", r.id);
        }
      }
      if (!error && kind === "teachers") {
        const subjectIds = (r.input as TeacherImport).subjectIds;
        if (subjectIds.length) {
          const links = await db
            .from("teacher_subjects")
            .insert(
              subjectIds.map((s) => ({ teacher_id: r.id, subject_id: s })),
            );
          if (links.error)
            notes.set(
              r.id,
              `дисциплины не сохранены: ${dbErrorText(links.error)}`,
            );
        }
      }
      if (error) logError(`api/admin/import: строка ${r.row}`, error);
      if (error)
        report.skipped.push({
          row: r.row,
          name: r.input!.name,
          email: r.input!.email,
          reasons: [`База не приняла строку: ${dbErrorText(error)}`],
        });
      else inserted.push(r);
    }

    // Строки уже в базе: сбой приглашений не должен терять отчёт —
    // причина попадёт в каждую добавленную строку, письмо можно отправить позже
    let inviteFailure: string | null = null;
    let admin: ReturnType<typeof createAdminClient> | null = null;
    let invites: Awaited<ReturnType<typeof invitePeople>> = [];
    try {
      admin = createAdminClient();
      if (inserted.length)
        invites = await invitePeople(admin, {
          institutionId: auth.institutionId,
          kind,
          ids: inserted.map((r) => r.id),
          actorId: auth.userId,
          origin: siteOrigin(),
        });
    } catch (e) {
      inviteFailure = logError("api/admin/import: приглашения", e).message;
    }
    report.added = inserted.map((r) => ({
      row: r.row,
      id: r.id,
      name: r.input!.name,
      note: notes.get(r.id),
      invite: invites.find((i) => i.id === r.id) ?? {
        id: r.id,
        email: r.input!.email,
        status: "error",
        message: inviteFailure ?? "приглашение не отправлено",
      },
    }));
    report.skipped.sort((a, b) => a.row - b.row);

    const audit = await admin?.from("audit_log").insert({
      institution_id: auth.institutionId,
      actor_id: auth.userId,
      action: "IMPORT",
      table_name: kind,
      new_data: {
        added: report.added.length,
        skipped: report.skipped.length,
        invited: invites.filter((i) => i.status !== "error").length,
        ids: report.added.map((a) => a.id),
      },
    });
    if (audit?.error) logError("api/admin/import: audit_log", audit.error);
    return NextResponse.json(report);
  } catch (e) {
    const info = logError("api/admin/import", e);
    return NextResponse.json(
      { error: info.message, code: info.code ?? null },
      { status: 500 },
    );
  }
}
