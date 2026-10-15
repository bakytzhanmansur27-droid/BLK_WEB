/**
 * S1 «Утро 08:30»: студенты открывают /m/student — ровно запросы приложения
 * (lib/data/supabase.ts load + AppStatusProvider + useInbox + Главная):
 *   app_status → профиль и привязка (3 параллельно) →
 *   close_expired_attendance_sessions → снимок: 24 таблицы параллельно,
 *   каждая постранично по 1000 (первая страница с count=exact) →
 *   notify_deadlines (checkDeadlines) → test_attempt активного теста (Главная)
 *   → ~2 мин на экране: лента inbox раз в 60 с.
 * Realtime (два канала на пользователя) — отдельно, S5.
 * Каждый VU — свой студент из sessions.json; приходят в течение 30 с.
 *
 *   npx tsx scripts/load/run.ts s1 --steps 50,200,500,1000,2000
 */
import { sleep } from "k6";
import exec from "k6/execution";
import { endpointThresholds, inbox, openCabinet, rpc } from "./lib/api.js";
import { students } from "./lib/config.js";
import { SNAPSHOT } from "./lib/snapshot.generated.js";
import { constantStep, summary } from "./lib/step.js";

export const options = constantStep(
  endpointThresholds([
    "rpc:app_status",
    "profile",
    "rpc:close_expired_attendance_sessions",
    "rpc:notify_deadlines",
    "rpc:test_attempt",
    "rpc:cabinet_snapshot",
    ...SNAPSHOT.map((t) => `snap:${t.key}`),
  ]),
);

export default function morning() {
  const me = students[(exec.vu.idInTest - 1) % students.length];
  if (exec.vu.iterationInScenario === 0) sleep(Math.random() * 30);
  const snap = openCabinet(me, ["tests"]);
  const token = me.access_token;
  rpc("notify_deadlines", {}, token);
  const active = (snap.tests || []).find((t) => t.status === "active");
  if (active) rpc("test_attempt", { p_test_id: active.id }, token);
  sleep(60);
  inbox(token);
  sleep(60 + Math.random() * 30);
}

export const handleSummary = summary;
