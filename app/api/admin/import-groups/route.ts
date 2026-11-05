import { NextResponse } from "next/server";
import { validateGroups, type GroupImportReport } from "@/lib/data/import";
import { STUDY_FORM_TO_DB } from "@/lib/data/supabase-map";
import { createAdminClient, requireAdmin } from "@/lib/supabase/admin";
import { errorInfo, logError } from "@/lib/supabase/errors";
import {
  loadImportContext,
  MAX_IMPORT_ROWS,
  rowsFromBody,
} from "@/lib/supabase/import-context";
import { tr } from "@/lib/i18n";
import { enterRequestLocale } from "@/lib/i18n/server";

function dbErrorText(e: { code?: string; message?: string }) {
  if (e.code === "23505") return tr("common.route.takaya_gruppa_uzhe_est_obnovite");
  if (e.code === "23503")
    return tr("common.route.kurator_ili_specialnost_ne_naydeny");
  if (e.code === "23514") return tr("common.route.znachenie_ne_proshlo_proverku_bazy");
  return errorInfo(e).message;
}

/**
 * POST { rows } — импорт групп из Excel/CSV: повторная проверка
 * (validateGroups), запись всех проверенных групп одной RPC import_groups
 * под сессией админа (одна транзакция: база не приняла хоть одну — не
 * создаётся ни одной; RLS — только его учреждение) и итог IMPORT в журнал.
 * Ответ — GroupImportReport.
 */
export async function POST(request: Request) {
  enterRequestLocale(request);
  const auth = await requireAdmin(request);
  if (!auth.ok) return auth.response;

  const body = (await request.json().catch(() => null)) as {
    rows?: unknown;
  } | null;
  const rows = rowsFromBody(body?.rows);
  if (!rows)
    return NextResponse.json({ error: tr("common.route.nevernyy_zapros") }, { status: 400 });
  if (!rows.length || rows.length > MAX_IMPORT_ROWS)
    return NextResponse.json(
      { error: tr("common.route.v_fayle_dolzhno_byt_ot", { MAX_IMPORT_ROWS }) },
      { status: 400 },
    );

  const db = auth.supabase;
  try {
    const checked = validateGroups(await loadImportContext(db), rows);
    const valid = checked.filter((r) => r.input);
    const report: GroupImportReport = {
      added: [],
      skipped: checked
        .filter((r) => !r.input)
        .map((r) => ({
          row: r.row,
          id: r.values["Группа"] ?? "",
          reasons: r.errors,
        })),
    };
    if (valid.length) {
      const { error } = await db.rpc("import_groups", {
        p_groups: valid.map((r) => ({
          id: r.input!.id,
          course: r.input!.course,
          specialty_id: r.input!.specialtyId,
          study_form: r.input!.studyForm && STUDY_FORM_TO_DB[r.input!.studyForm],
          curator_id: r.input!.curatorId,
        })),
      });
      if (error) {
        const info = logError("api/admin/import-groups", error);
        return NextResponse.json(
          {
            error: tr("common.route.gruppy_ne_sozdany", { dbErrorText: dbErrorText(error) }),
            code: info.code ?? null,
          },
          { status: 409 },
        );
      }
      report.added = valid.map((r) => ({ row: r.row, id: r.input!.id }));
    }

    // Группы уже в базе (и в audit_log построчно): сбой итога не теряет отчёт
    if (report.added.length)
      try {
        const { error } = await createAdminClient()
          .from("audit_log")
          .insert({
            institution_id: auth.institutionId,
            actor_id: auth.userId,
            action: "IMPORT",
            table_name: "groups",
            new_data: {
              added: report.added.length,
              skipped: report.skipped.length,
              ids: report.added.map((a) => a.id),
            },
          });
        if (error) throw error;
      } catch (e) {
        logError("api/admin/import-groups: audit_log", e);
      }
    return NextResponse.json(report);
  } catch (e) {
    const info = logError("api/admin/import-groups", e);
    return NextResponse.json(
      { error: info.message, code: info.code ?? null },
      { status: 500 },
    );
  }
}
