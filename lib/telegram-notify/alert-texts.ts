/**
 * Тексты алертов и «восстановилось». Только числа и маршруты (routePath из
 * Next: «/api/ai/blink», «/teacher») — без пользователей и адресов с query.
 */
import { escapeHtml, num, pct } from "./format";
import {
  AI_WINDOW_MIN,
  LOGIN_WINDOW_MIN,
  percent,
  SERVER_WINDOW_MIN,
} from "./rules";

const AI_ERROR_TEXT: Record<string, string> = {
  quota_429: "квота Google (429)",
  overloaded: "модель перегружена (500/503 или таймаут)",
  network: "сбой сети",
  unavailable: "нет ключа или модели",
  bad_response: "битый ответ модели",
  limit: "лимит (429)",
};

export const aiErrorLabel = (status: string | null) =>
  status ? `${escapeHtml(status)} — ${AI_ERROR_TEXT[status] ?? "другое"}` : "—";

export function aiAlertText(w: { total: number; errors: number; main: string | null }) {
  return [
    "<b>Алерт · Blink/Gemini</b>",
    `За ${AI_WINDOW_MIN} мин: ${num(w.errors)} из ${num(w.total)} с ошибкой (${pct(percent(w.errors, w.total))}).`,
    `Основная ошибка: ${aiErrorLabel(w.main)}.`,
  ].join("\n");
}

export const aiRecoveredText = (w: { total: number; errors: number }) =>
  `<b>Восстановилось · Blink/Gemini</b>\nЗа ${AI_WINDOW_MIN} мин: ${num(w.errors)} из ${num(w.total)} с ошибкой.`;

export function serverAlertText(w: { total: number; routes: [string, number][] }) {
  return [
    "<b>Алерт · ошибки сервера</b>",
    `За ${SERVER_WINDOW_MIN} мин: ${num(w.total)} ошибок 5xx.`,
    ...w.routes.slice(0, 5).map(([route, n]) => `${escapeHtml(route || "—")} — ${num(n)}`),
  ].join("\n");
}

export const serverRecoveredText = (w: { total: number }) =>
  `<b>Восстановилось · ошибки сервера</b>\nЗа ${SERVER_WINDOW_MIN} мин: ${num(w.total)} ошибок 5xx.`;

export function loginAlertText(w: { ok: number; fail: number; total: number }) {
  return [
    "<b>Алерт · вход</b>",
    `За ${LOGIN_WINDOW_MIN} мин: ${num(w.fail)} неудачных попыток из ${num(w.total)} (${pct(percent(w.fail, w.total))}).`,
    "Возможна проблема со входом или подбор пароля.",
  ].join("\n");
}

export const loginRecoveredText = (w: { ok: number; fail: number }) =>
  `<b>Восстановилось · вход</b>\nЗа ${LOGIN_WINDOW_MIN} мин: удачных ${num(w.ok)}, неудачных ${num(w.fail)}.`;
