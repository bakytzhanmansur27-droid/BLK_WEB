/**
 * Разбор источника импорта банка с выбором формата: текст с тегами
 * <question…> и <variant…> — Платонус (bank-platonus.ts), иначе прежний
 * построчный текст или таблица (bank-import.ts). Только в браузере и
 * тестах: файл на сервер не уходит.
 */
import { parseBankTable, parseBankText, type BankSource, type ParsedBankQuestion } from "./bank-import";
import { isPlatonus, parsePlatonus } from "./bank-platonus";

export type BankFormat = "platonus" | "text" | "table";

export type ParsedBankSource = { format: BankFormat; items: ParsedBankQuestion[] };

export function parseBank(source: BankSource): ParsedBankSource {
  if (source.kind === "table") return { format: "table", items: parseBankTable(source.rows) };
  if (isPlatonus(source.text)) return { format: "platonus", items: parsePlatonus(source.text) };
  return { format: "text", items: parseBankText(source.text) };
}

/** Разбор источника любого вида — только вопросы. */
export const parseBankSource = (source: BankSource) => parseBank(source).items;
