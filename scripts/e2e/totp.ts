import { createHmac } from "node:crypto";

/**
 * TOTP (RFC 6238: SHA-1, 6 цифр, шаг 30 с) — как в приложении-
 * аутентификаторе. Секрет — base32 из auth.mfa.enroll (сид E2E).
 */
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[\s=]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch);
    if (i < 0) throw new Error("секрет TOTP — не base32");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export const TOTP_STEP_SEC = 30;

export function totp(secret: string, at = Date.now()): string {
  const counter = Math.floor(at / 1000 / TOTP_STEP_SEC);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", base32(secret)).update(msg).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  const code =
    ((mac[offset] & 0x7f) << 24) |
    (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) |
    mac[offset + 3];
  return String(code % 1_000_000).padStart(6, "0");
}

/** Номер шага TOTP сейчас: один код Supabase повторно не примет. */
export const totpStep = (at = Date.now()) =>
  Math.floor(at / 1000 / TOTP_STEP_SEC);
