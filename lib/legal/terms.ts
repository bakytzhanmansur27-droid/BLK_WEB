/**
 * Пользовательское соглашение (миграция 20261119120000_terms_acceptance).
 *
 * Текст — ключи «common.terms.*» словарей (ru, kk, en), версия — TERMS_VERSION.
 * Изменили смысл текста — поднять версию: у всех, кто принимал прежнюю,
 * экран соглашения покажется заново. Опечатки версию не меняют.
 */
export const TERMS_VERSION = "2026-11";

/** Поля app_status() про соглашение; ключей нет — миграция ещё не применена. */
export type TermsStatus = {
  terms_version?: string | null;
  terms_accepted_at?: string | null;
};

/**
 * Нужен ли экран соглашения. Ключа terms_version в ответе нет (база без
 * миграции) — не показываем: принять всё равно нельзя. null — не принимал,
 * другая версия — принимал прежний текст.
 */
export function needsTermsAcceptance(
  status: TermsStatus | null | undefined,
  current: string = TERMS_VERSION,
): boolean {
  if (!status || !("terms_version" in status)) return false;
  return status.terms_version !== current;
}
