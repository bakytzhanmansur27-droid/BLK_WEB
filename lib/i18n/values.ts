/**
 * Подписи значений-идентификаторов: «Платное», «Активен», «РК1» — это данные,
 * их сравнивают и пишут в базу, поэтому в коде они остаются по-русски. Так
 * же — готовые сообщения триггеров базы. Перевод лежит в common.json под
 * ключом value.<хэш текста> (valueKey): таблица в бандл не попадает, а новый
 * ключ подсказывает npm run check:i18n. Неизвестное значение (название
 * дисциплины, текст пользователя) возвращается как есть.
 */
import { DEFAULT_LOCALE, locale, translation } from "@/lib/i18n";

/** FNV-1a: ключ словаря по русскому тексту. */
export function valueKey(text: string) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `common.value.${(hash >>> 0).toString(36)}`;
}

export function valueLabel(value: string): string;
export function valueLabel(value: null): null;
export function valueLabel(value: undefined): undefined;
export function valueLabel(
  value: string | null | undefined,
): string | null | undefined;
export function valueLabel(value: string | null | undefined) {
  if (!value || locale() === DEFAULT_LOCALE) return value;
  return translation(valueKey(value)) ?? value;
}

/** Значение из ячейки файла: по-русски или на языке пользователя. */
export function matchValue<T extends string>(
  raw: string,
  options: readonly T[],
): T | undefined {
  const v = raw.trim().toLowerCase();
  return options.find(
    (o) => o.toLowerCase() === v || valueLabel(o).toLowerCase() === v,
  );
}
