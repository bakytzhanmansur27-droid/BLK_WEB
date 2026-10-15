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
    const where = t.own
      ? `\n         where v_student is null or ${t.own} = v_student`
      : "";
    const rows = `select ${cols}, row_number() over (${order ? `order by ${order}` : ""}) as _n
          from public.${t.table}${where}${order ? `\n         order by ${order}` : ""}${t.limit ? `\n         limit ${t.limit}` : ""}`;
    const value = `(select coalesce(jsonb_agg(to_jsonb(r) - '_n' order by r._n), '[]'::jsonb)
        from (${rows}) r)`;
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
  v_admin boolean := coalesce((select public.is_admin()), false);
  v jsonb := '{}'::jsonb;
begin
${blocks.join("\n")}
  return v;
end;
$$;
${SNAPSHOT_FUNCTION_END}`;
}

if (require.main === module) console.log(cabinetSnapshotSql());
