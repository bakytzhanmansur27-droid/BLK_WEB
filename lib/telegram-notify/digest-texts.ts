/**
 * Дайджест первых входов и приглашений — чистые функции (тексты и подсчёт).
 * Только числа, коды групп и названия учреждений.
 */
import { escapeHtml, num } from "./format";

export type ProgressRow = {
  institution_id: string;
  institution: string;
  kind: "student" | "teacher";
  group: string;
  total: number;
  signed_in: number;
};

export type PendingLogins = ProgressRow & { added: number };

export const progressKey = (r: Pick<ProgressRow, "institution_id" | "kind" | "group">) =>
  `${r.institution_id}|${r.kind}|${r.group}`;

/** Вошедшие сейчас — по ключу. */
export const progressSnapshot = (rows: ProgressRow[]) =>
  Object.fromEntries(rows.map((r) => [progressKey(r), Number(r.signed_in) || 0]));

/** Кто вошёл впервые с прошлого сообщения (отрицательное — архив — не считаем). */
export function pendingLogins(rows: ProgressRow[], seen: Record<string, number>): PendingLogins[] {
  return rows
    .map((r) => ({ ...r, added: (Number(r.signed_in) || 0) - (seen[progressKey(r)] ?? 0) }))
    .filter((r) => r.added > 0);
}

export const pendingTotal = (p: PendingLogins[]) => p.reduce((a, r) => a + r.added, 0);

const MAX_LINES = 20;

function who(r: ProgressRow, withInstitution: boolean) {
  const name = r.kind === "teacher" ? "Преподаватели" : escapeHtml(r.group);
  return withInstitution ? `${escapeHtml(r.institution)} · ${name}` : name;
}

export function firstLoginLines(pending: PendingLogins[]) {
  const multi = new Set(pending.map((p) => p.institution_id)).size > 1;
  const sorted = [...pending].sort((a, b) => b.added - a.added);
  const lines = sorted
    .slice(0, MAX_LINES)
    .map(
      (r) =>
        `${who(r, multi)}: зашли ещё ${num(r.added)}, всего ${num(r.signed_in)} из ${num(r.total)}`,
    );
  if (sorted.length > MAX_LINES) lines.push(`…и ещё групп: ${sorted.length - MAX_LINES}`);
  return lines;
}

export const firstLoginText = (pending: PendingLogins[]) =>
  ["<b>Первые входы</b>", ...firstLoginLines(pending)].join("\n");

export type InviteItem = { institution: string; label: string; n: number };

/** 1 приглашение, 2 приглашения, 5 приглашений. */
export function invitesWord(n: number) {
  const a = n % 10;
  const b = n % 100;
  if (a === 1 && b !== 11) return "приглашение";
  if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return "приглашения";
  return "приглашений";
}

export function inviteLine(i: InviteItem) {
  const where = i.label ? `в группу ${escapeHtml(i.label)}` : "преподавателям";
  return `Отправлено ${num(i.n)} ${invitesWord(i.n)} ${where} (${escapeHtml(i.institution)})`;
}

export const invitesText = (items: InviteItem[]) =>
  ["<b>Приглашения</b>", ...items.slice(0, MAX_LINES).map(inviteLine)].join("\n");

/** Сложить приглашения (тихие часы копят до утра). */
export function mergeInvites(a: InviteItem[], b: InviteItem[]) {
  const map = new Map<string, InviteItem>();
  for (const i of [...a, ...b]) {
    const key = `${i.institution}|${i.label}`;
    const prev = map.get(key);
    map.set(key, { ...i, n: (prev?.n ?? 0) + i.n });
  }
  return [...map.values()];
}

/** Строки утренней сводки «с прошлой сводки / за ночь». */
export function morningLines(pending: PendingLogins[], invites: InviteItem[]) {
  const lines: string[] = [];
  if (pending.length) lines.push("<b>Первые входы с прошлого сообщения</b>", ...firstLoginLines(pending));
  if (invites.length) {
    if (lines.length) lines.push("");
    lines.push("<b>Приглашения за ночь</b>", ...invites.slice(0, MAX_LINES).map(inviteLine));
  }
  return lines;
}
