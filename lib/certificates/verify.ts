import "server-only";

import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { logError } from "@/lib/supabase/errors";
import { CERTIFICATE_CODE_RE } from "./template";

/** Что видит проверяющий — и больше ничего (verify_certificate в базе). */
export type VerifiedCertificate = {
  status: "valid" | "revoked";
  institution: string;
  number: string;
  /** ГГГГ-ММ-ДД (Алматы) */
  issuedAt: string;
  /** ФИО с маской: «Бақытжан М. Е.» */
  name: string;
};

export type VerifyResult =
  | VerifiedCertificate
  | { status: "not_found" }
  | { status: "rate_limited"; wait: number }
  | { status: "unavailable" };

/** Код из адреса или поля: без пробелов и дефисов, заглавными. */
export const normalizeCode = (raw: string) =>
  raw
    .replace(/[^0-9A-Za-z]/g, "")
    .toUpperCase()
    .slice(0, 40);

/** IP клиента (Vercel ставит x-forwarded-for) — только для ключа лимита. */
export function clientIp(headers: Headers) {
  return (
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/**
 * Проверка подлинности справки по коду (страница /verify/<код> и
 * GET /api/verify). RPC verify_certificate — только секретным ключом: лимит
 * частоты по HMAC IP (сырой адрес в базу не попадает) — 20 в минуту,
 * 200 в час. Неверный по формату код — «не найдена» без запроса к базе.
 */
export async function verifyCertificate(
  rawCode: string,
  ip: string,
): Promise<VerifyResult> {
  const code = normalizeCode(rawCode);
  if (!CERTIFICATE_CODE_RE.test(code)) return { status: "not_found" };
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!isSupabaseConfigured || !secret) return { status: "unavailable" };
  const key = createHmac("sha256", secret).update(`verify:${ip}`).digest("hex");
  const { data, error } = await createAdminClient().rpc("verify_certificate", {
    p_code: code,
    p_key: key,
  });
  if (error || !data) {
    if (error) logError("certificates/verify", error);
    return { status: "unavailable" };
  }
  const r = data as Record<string, unknown>;
  if (r.status === "rate_limited")
    return { status: "rate_limited", wait: Number(r.wait) || 60 };
  if (r.status !== "valid" && r.status !== "revoked")
    return { status: "not_found" };
  // Только разрешённые поля — даже если база отдаст больше
  return {
    status: r.status,
    institution: String(r.institution ?? ""),
    number: String(r.number ?? ""),
    issuedAt: String(r.issued_at ?? ""),
    name: String(r.name ?? ""),
  };
}
