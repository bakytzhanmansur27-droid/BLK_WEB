/**
 * Тексты сообщений «Telegram-дежурного» (parse_mode HTML). Только числа,
 * названия групп, учреждений и маршрутов — без ФИО, email, телефонов.
 * Любая строка из базы — через escapeHtml.
 */

/** Экранирование для parse_mode HTML Telegram: & < > (и кавычки — для атрибутов). */
export const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Предел Telegram — 4096 символов; длиннее — обрезаем по строке. */
export const TELEGRAM_MAX_TEXT = 4096;

export function fitMessage(text: string) {
  if (text.length <= TELEGRAM_MAX_TEXT) return text;
  const cut = text.slice(0, TELEGRAM_MAX_TEXT - 2);
  const nl = cut.lastIndexOf("\n");
  return `${nl > 0 ? cut.slice(0, nl) : cut}\n…`;
}

/** Число с пробелами тысяч: 12 345. */
export const num = (n: number) =>
  String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");

/** «45%» или «—». */
export const pct = (p: number | null) => (p === null ? "—" : `${p}%`);
