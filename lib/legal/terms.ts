import { sectionRole } from "@/lib/supabase/home";

/**
 * Пользовательское соглашение (миграция 20261119120000_terms_acceptance).
 *
 * Текст — ключи «common.terms.*» словарей (ru, kk, en), версия — TERMS_VERSION.
 * Изменили смысл текста — поднять версию: у всех, кто принимал прежнюю,
 * экран соглашения покажется заново. Опечатки версию не меняют.
 */
export const TERMS_VERSION = "2026-11-b";

/**
 * ФИО для строки согласия («Я, {ФИО}, ознакомился(-ась)…»): у студента и
 * преподавателя — из их записи, как в шапках, иначе — из профиля. Лишние
 * пробелы убираются; имени нет — пустая строка (строка без имени).
 */
export function consentName({
  role,
  student,
  teacher,
  profile,
}: {
  role: "admin" | "teacher" | "student" | null;
  student?: string | null;
  teacher?: string | null;
  profile?: string | null;
}): string {
  const own =
    role === "student" ? student : role === "teacher" ? teacher : null;
  return (own || profile || "").replace(/\s+/g, " ").trim();
}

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

/** Что из app_status() решает, показывать ли экран соглашения. */
export type TermsGateStatus = TermsStatus & {
  developer?: boolean;
  maintenance?: boolean;
  suspended?: boolean;
  mfa_ok?: boolean;
  must_change_password?: boolean;
};

/**
 * Показать экран соглашения на странице pathname. Сначала — то, что уже было:
 * техработы и приостановка (свои экраны), 2FA, временный пароль; соглашение —
 * после них. Только в кабинетах ролей учреждения (sectionRole): не на входе,
 * не на публичных и служебных страницах, не у разработчика.
 */
export function termsGateVisible(
  status: TermsGateStatus | null | undefined,
  pathname: string,
  current: string = TERMS_VERSION,
): boolean {
  if (!status || !needsTermsAcceptance(status, current)) return false;
  if (status.developer) return false;
  if (status.maintenance || status.suspended) return false;
  if (status.mfa_ok === false || status.must_change_password) return false;
  return sectionRole(pathname) !== null;
}
