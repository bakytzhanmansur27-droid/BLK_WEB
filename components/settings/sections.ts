/**
 * Ключи разделов настроек, к которым ведут ссылки из других экранов
 * (раскрыть — openSection в collapsible-section.tsx). Отдельный модуль:
 * кабинет не тянет код вкладки «Настройки» ради строки.
 */

/** «Память Blink» во вкладке «Настройки» (пометка «Blink запомнил» ведёт сюда). */
export const BLINK_MEMORY_SECTION = "cabinet.blink-memory";
/** id обёртки раздела на странице — прокрутка к нему. */
export const BLINK_MEMORY_ANCHOR = "blink-memory";
