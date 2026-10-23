/**
 * Блоки seed.sql для таблиц и колонок справочников (миграции 20261107…:
 * кафедры, специальности, специальность группы). verify-seed вырезает их и
 * применяет остальной seed к копии базы со старой схемой — как прод до
 * миграций, — а затем проверяет перенос данных самими миграциями.
 */
export const NEW_SCHEMA_START = "-- >>> справочники 20261107";
export const NEW_SCHEMA_END = "-- <<< справочники 20261107";

/** SQL в маркерах (пусто — ничего). */
export function newSchemaBlock(sql: string) {
  return sql ? `${NEW_SCHEMA_START}\n${sql}\n${NEW_SCHEMA_END}` : "";
}

/** seed.sql без блоков новой схемы. */
export function withoutNewSchema(seedSql: string) {
  const text = seedSql.replace(/\r\n/g, "\n");
  let out = "";
  let from = 0;
  for (;;) {
    const start = text.indexOf(NEW_SCHEMA_START, from);
    if (start < 0) return out + text.slice(from);
    const end = text.indexOf(NEW_SCHEMA_END, start);
    if (end < 0) throw new Error("seed.sql: блок справочников не закрыт");
    out += text.slice(from, start);
    from = end + NEW_SCHEMA_END.length;
  }
}
