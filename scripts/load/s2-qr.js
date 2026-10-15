/**
 * S2 «QR-волна»: начало пары, все группы разом. Преподавательскую сторону
 * ведёт run.ts (как экран QR): открывает сессию на пару каждой группы и раз
 * в 5 с берёт attendance_token — текущие токены отдаёт локальный сервер
 * (QR_SERVER, тег kind=local, в метрики Supabase не входит). Каждый VU —
 * студент: за 0…WAVE_SEC (20) с «сканирует» QR своей группы обычной
 * камерой: claim_attendance_token (без входа, как proxy) →
 * mark_attendance_qr(токен, пропуск) → перечитать attendance (refresh).
 * VUS — сколько студентов в волне (≈ 24 на группу).
 *
 *   npx tsx scripts/load/run.ts s2 --steps 50,200,500,1000,2000
 */
import http from "k6/http";
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";
import { endpointThresholds, rpc, snapshot } from "./lib/api.js";
import { students } from "./lib/config.js";
import { summary, waveStep } from "./lib/step.js";

const QR = __ENV.QR_SERVER;
if (!QR)
  throw new Error("S2 запускается только через run.ts (локальный сервер QR)");
const WAVE_SEC = Number(__ENV.WAVE_SEC || 20);

const markMs = new Trend("qr_mark_ms", true);
/** Возраст токена у «экрана» в момент скана: QR принимается ~10 с (два окна по 5 с) */
const tokenAge = new Trend("qr_token_age_ms", true);
const marked = new Counter("qr_marked");
const already = new Counter("qr_already");
const rejected = new Counter("qr_rejected");

export const options = waveStep(
  endpointThresholds([
    "rpc:claim_attendance_token",
    "rpc:mark_attendance_qr",
    "snap:attendance",
  ]),
);

export default function scan() {
  const me = students[(exec.vu.idInTest - 1) % students.length];
  sleep(Math.random() * WAVE_SEC);
  const qr = http.get(`${QR}/token?group=${encodeURIComponent(me.group)}`, {
    tags: { kind: "local", name: "local:qr" },
  });
  if (qr.status !== 200) {
    rejected.add(1, { reason: "no_session" });
    return;
  }
  const token = qr.body;
  tokenAge.add(
    Number(qr.headers["X-Token-Age-Ms"] || qr.headers["x-token-age-ms"] || 0),
  );
  // Камера без входа: proxy меняет токен на пропуск (anon)
  const claim = rpc("claim_attendance_token", { p_token: token }, null);
  const started = Date.now();
  const res = rpc(
    "mark_attendance_qr",
    { p_token: token, p_claim: claim.status === 200 ? claim.json() : null },
    me.access_token,
  );
  markMs.add(Date.now() - started);
  if (res.status === 200) {
    const row = res.json();
    if (row && row.already) already.add(1);
    else marked.add(1);
  } else {
    let reason = `http_${res.status}`;
    try {
      reason = res.json().message.slice(0, 60);
    } catch {}
    rejected.add(1, { reason });
  }
  snapshot(me, ["attendance", "audit"]);
}

export const handleSummary = summary;
