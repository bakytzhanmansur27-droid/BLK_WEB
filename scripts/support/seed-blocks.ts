/**
 * Блоки seed.sql для таблиц и колонок новых миграций: справочники
 * (20261107…: кафедры, специальности, специальность группы), модули курса
 * (20261108120000_modules), кабинет студента (20261110…: основа обучения) и
 * справки (20261111…: форма обучения группы). verify-seed вырезает их и применяет остальной
 * seed к копии базы со старой схемой — как прод до миграций, — а затем
 * проверяет перенос данных самими миграциями.
 */
export const SCHEMA_BLOCKS = {
  directories: "справочники 20261107",
  modules: "модули 20261108",
  student: "кабинет студента 20261110",
  certificates: "справки 20261111",
} as const;
export type SchemaBlock = keyof typeof SCHEMA_BLOCKS;

const startOf = (block: SchemaBlock) => `-- >>> ${SCHEMA_BLOCKS[block]}`;
const endOf = (block: SchemaBlock) => `-- <<< ${SCHEMA_BLOCKS[block]}`;

/** SQL в маркерах блока (пусто — ничего). */
export function newSchemaBlock(
  sql: string,
  block: SchemaBlock = "directories",
) {
  return sql ? `${startOf(block)}\n${sql}\n${endOf(block)}` : "";
}

/** seed.sql без блоков новой схемы (по умолчанию — всех). */
export function withoutNewSchema(
  seedSql: string,
  blocks: SchemaBlock[] = Object.keys(SCHEMA_BLOCKS) as SchemaBlock[],
) {
  let text = seedSql.replace(/\r\n/g, "\n");
  for (const block of blocks) {
    let out = "";
    let from = 0;
    for (;;) {
      const start = text.indexOf(startOf(block), from);
      if (start < 0) {
        out += text.slice(from);
        break;
      }
      const end = text.indexOf(endOf(block), start);
      if (end < 0)
        throw new Error(`seed.sql: блок «${SCHEMA_BLOCKS[block]}» не закрыт`);
      out += text.slice(from, start);
      from = end + endOf(block).length;
    }
    text = out;
  }
  return text;
}
