import { NextResponse } from "next/server";
import { assignIds } from "@/lib/data/codes";
import {
  groupsToCreate,
  studentImportPlan,
  validateTeachers,
  type ImportKind,
  type ImportReport,
  type NewGroupOptions,
  type StudentImport,
  type TeacherImport,
  type ValidatedRow,
} from "@/lib/data/import";
import {
  FUNDING_TO_DB,
  STUDENT_STATUS_TO_DB,
  TEACHER_STATUS_TO_DB,
} from "@/lib/data/supabase-map";
import {
  createAdminClient,
  requireAdmin,
  siteOrigin,
} from "@/lib/supabase/admin";
import { errorInfo, logError } from "@/lib/supabase/errors";
import {
  loadImportContext,
  MAX_IMPORT_ROWS,
  rowsFromBody,
  type AdminSession,
} from "@/lib/supabase/import-context";
import { invitePeople } from "@/lib/supabase/invite";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

function dbErrorText(e: { code?: string; message?: string }) {
  if (e.code === "23505") return tr("common.route.takoy_email_iin_ili_id");
  if (e.code === "23503") return tr("common.route.gruppa_ili_disciplina_ne_naydena");
  if (e.code === "23514") return tr("common.route.znachenie_ne_proshlo_proverku_bazy");
  return errorInfo(e).message;
}

/** Параметры новых групп из запроса: только известные поля и числа. */
function groupOptions(raw: unknown): NewGroupOptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const courses: Record<string, number> = {};
  if (o.courses && typeof o.courses === "object")
    for (const [key, value] of Object.entries(o.courses))
      if (typeof value === "number") courses[key] = value;
  return { create: o.create !== false, courses };
}

type Row<T> = ValidatedRow<T> & { id: string };
type Written<T> = {
  inserted: Row<T>[];
  failed: { row: Row<T>; reason: string }[];
  /** Добавлен, но не полностью: id → что не сохранилось */
  notes: Map<string, string>;
  /** Созданные группы */
  groups: string[];
};

/**
 * Студенты и новые группы — одной RPC import_students (одна транзакция):
 * сбой групп откатывает весь импорт, строку, которую не приняла база,
 * функция пропускает, а новую группу, где не осталось студентов, удаляет.
 */
async function writeStudents(
  db: AdminSession,
  rows: Row<StudentImport>[],
  groups: { id: string; course: number }[],
): Promise<Written<StudentImport>> {
  const { data, error } = await db.rpc("import_students", {
    p_groups: groups.map((g) => ({ id: g.id, course: g.course })),
    p_students: rows.map((r) => ({
      row: r.row,
      id: r.id,
      full_name: r.input!.name,
      email: r.input!.email,
      group_id: r.input!.group,
      status: STUDENT_STATUS_TO_DB[r.input!.status],
      iin: r.input!.iin,
      // Старая import_students (миграция не применена) поле не прочтёт
      funding: r.input!.funding && FUNDING_TO_DB[r.input!.funding],
    })),
  });
  if (error) throw error;
  const result = data as {
    added: number[];
    failed: { row: number; code: string; message: string }[];
    groups: string[];
  };
  const added = new Set(result.added);
  return {
    inserted: rows.filter((r) => added.has(r.row)),
    failed: result.failed.flatMap((f) => {
      logError(`api/admin/import: строка ${f.row}`, f);
      const row = rows.find((r) => r.row === f.row);
      return row ? [{ row, reason: dbErrorText(f) }] : [];
    }),
    notes: new Map(),
    groups: result.groups,
  };
}

/** Преподаватели — по одному: ошибка в строке не мешает остальным. */
async function writeTeachers(
  db: AdminSession,
  rows: Row<TeacherImport>[],
): Promise<Written<TeacherImport>> {
  const out: Written<TeacherImport> = {
    inserted: [],
    failed: [],
    notes: new Map(),
    groups: [],
  };
  for (const r of rows) {
    const t = r.input!;
    let { error } = await db.from("teachers").insert({
      id: r.id,
      full_name: t.name,
      email: t.email,
      // Без кафедры — null (ссылка на справочник departments)
      department: t.department || null,
      position: t.position,
      status: TEACHER_STATUS_TO_DB[t.status],
    });
    const phone = t.phone.trim();
    if (!error && phone) {
      const res = await db
        .from("teacher_private")
        .insert({ teacher_id: r.id, phone });
      if (res.error) {
        // Без телефона строку не оставляем — пропускаем целиком
        error = res.error;
        await db.from("teachers").delete().eq("id", r.id);
      }
    }
    if (!error && t.subjectIds.length) {
      const links = await db
        .from("teacher_subjects")
        .insert(t.subjectIds.map((s) => ({ teacher_id: r.id, subject_id: s })));
      if (links.error)
        out.notes.set(
          r.id,
          tr("common.route.discipliny_ne_sohraneny", { dbErrorText: dbErrorText(links.error) }),
        );
    }
    if (error) {
      logError(`api/admin/import: строка ${r.row}`, error);
      out.failed.push({ row: r, reason: dbErrorText(error) });
    } else out.inserted.push(r);
  }
  return out;
}

/**
 * POST { kind, rows, groups? } — импорт строк из Excel/CSV: повторная
 * проверка, запись под сессией админа (audit_log видит, кто добавил; RLS —
 * только его учреждение), приглашения добавленным и итог IMPORT в журнал.
 * `groups` (студенты) — NewGroupOptions: создавать ли недостающие группы
 * и их курс, если в файле пусто. Ответ — отчёт ImportReport.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    kind?: ImportKind;
    rows?: unknown;
    groups?: unknown;
  } | null;
  const kind = body?.kind;
  const rows = rowsFromBody(body?.rows);
  if ((kind !== "students" && kind !== "teachers") || !rows)
    return NextResponse.json({ error: tr("common.route.nevernyy_zapros") }, { status: 400 });
  if (!rows.length || rows.length > MAX_IMPORT_ROWS)
    return NextResponse.json(
      { error: tr("common.route.v_fayle_dolzhno_byt_ot", { MAX_IMPORT_ROWS }) },
      { status: 400 },
    );

  const db = auth.supabase;
  const report: ImportReport = { kind, added: [], skipped: [] };
  try {
    const ctx = await loadImportContext(db);
    const plan =
      kind === "students"
        ? studentImportPlan(ctx, rows, groupOptions(body?.groups))
        : null;
    const checked: ValidatedRow<StudentImport | TeacherImport>[] =
      plan?.rows ?? validateTeachers(ctx, rows);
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

    const written: Written<StudentImport | TeacherImport> = plan
      ? await writeStudents(
          db,
          withIds as Row<StudentImport>[],
          groupsToCreate(plan).map((g) => ({ id: g.id, course: g.course! })),
        )
      : await writeTeachers(db, withIds as Row<TeacherImport>[]);
    for (const { row, reason } of written.failed)
      report.skipped.push({
        row: row.row,
        name: row.input!.name,
        email: row.input!.email,
        reasons: [tr("common.route.baza_ne_prinyala_stroku", { reason })],
      });
    const inserted = written.inserted;
    if (plan) report.groups = written.groups;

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
      note: written.notes.get(r.id),
      invite: invites.find((i) => i.id === r.id) ?? {
        id: r.id,
        email: r.input!.email,
        status: "error",
        message: inviteFailure ?? tr("common.route.priglashenie_ne_otpravleno"),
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
        ...(plan ? { groups: written.groups } : {}),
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
