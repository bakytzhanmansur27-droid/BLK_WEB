/**
 * SQL функции public.cabinet_snapshot(p_keys) — снимок кабинета одним
 * запросом вместо 24 (нагрузочный тест: на Free каждый запрос PostgREST —
 * соединение из пула, JWT, check_request; см. docs/load-test-report.md).
 * Генерируется из того же описания, что читает клиент (SNAPSHOT_TABLES /
 * COLUMNS): колонки, порядок, limit, own (свои строки студента), adminOnly.
 * scripts/load-guard.test.ts сверяет функцию в миграции с генератором.
 *
 *   npx tsx scripts/gen-cabinet-snapshot.ts   — печатает SQL функции
 */
import { SNAPSHOT_TABLES } from "../lib/data/supabase";
import { COLUMNS } from "../lib/data/supabase-map";

export const SNAPSHOT_FUNCTION_START =
  "-- >>> cabinet_snapshot (scripts/gen-cabinet-snapshot.ts)";
export const SNAPSHOT_FUNCTION_END = "-- <<< cabinet_snapshot";

export function cabinetSnapshotSql(): string {
  const blocks = Object.entries(SNAPSHOT_TABLES).map(([key, t]) => {
    const cols = COLUMNS[key as keyof typeof COLUMNS]
      .split(",")
      .map((c) => c.trim())
      .join(", ");
    const order = t.order
      .map(([c, asc]) => `${c} ${asc ? "asc" : "desc"}`)
      .join(", ");
    const query = (where: string) => {
      const rows = `select ${cols}, row_number() over (${order ? `order by ${order}` : ""}) as _n
          from public.${t.table}${where}${order ? `\n         order by ${order}` : ""}${t.limit ? `\n         limit ${t.limit}` : ""}`;
      return `(select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (${rows}) r)`;
    };
    // Студент: свои строки (own) — равенством, отдельной веткой («is null or
    // own = …» не пускало базу в индекс); иначе — своя группа (+ пары, где у
    // него есть отметки)
    const student = t.own
      ? `${t.own} = v_student`
      : t.studentScope === "group"
        ? "group_id = v_group"
        : t.studentScope === "group+attended"
          ? "(group_id = v_group or id in (select a.lesson_id from public.attendance a where a.student_id = v_student))"
          : null;
    // Преподаватель: то же, что по RLS, но явным фильтром по его множествам
    const teacher =
      t.teacherScope === "lessons"
        ? "lesson_id in (select public.my_lesson_ids())"
        : t.teacherScope === "grades"
          ? "(student_id, subject_id) in (select k.student_id, k.subject_id from public.my_teaching_grade_keys() k)"
          : t.teacherScope === "groups"
            ? "group_id in (select public.my_teaching_groups())"
            : null;
    const branches = [
      student &&
        `when v_student is not null then ${query(`\n         where ${student}`)}`,
      teacher && `when v_teacher then ${query(`\n         where ${teacher}`)}`,
    ].filter(Boolean);
    const value = branches.length
      ? `case ${branches.join("\n        ")}
        else ${query("")} end`
      : query("");
    const cond = `p_keys is null or '${key}' = any (p_keys)`;
    return t.adminOnly
      ? `  if (${cond}) then
    v := v || jsonb_build_object('${key}', case when v_admin then ${value} else '[]'::jsonb end);
  end if;`
      : `  if (${cond}) then
    v := v || jsonb_build_object('${key}', ${value});
  end if;`;
  });
  return `${SNAPSHOT_FUNCTION_START}
create or replace function public.cabinet_snapshot(p_keys text[] default null)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  -- Студент: свои строки — фильтром (индекс), RLS проверяет как обычно
  v_student text := (select public.current_student_id());
  v_group text := (select public.current_student_group());
  v_admin boolean := coalesce((select public.is_admin()), false);
  -- Преподаватель (не админ): явные фильтры teacherScope = его RLS
  v_teacher boolean := (select public.current_teacher_id()) is not null and not v_admin;
  v jsonb := '{}'::jsonb;
begin
${blocks.join("\n")}
  return v;
end;
$$;
${SNAPSHOT_FUNCTION_END}`;
}

if (require.main === module) console.log(cabinetSnapshotSql());
