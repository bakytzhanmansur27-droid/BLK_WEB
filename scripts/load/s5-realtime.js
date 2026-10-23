/**
 * S5 «Realtime»: N одновременных подключений — как supabase-js в кабинете
 * (subscribeRealtime в lib/data/supabase.ts): один WebSocket, два канала —
 * db:{uid} (postgres_changes на REALTIME_TABLES без фильтра) и inbox:{uid}
 * (INSERT/UPDATE с фильтром profile_id). Держим DURATION с heartbeat 25 с.
 * Параллельно один преподаватель раз в WRITE_SEC (2) с меняет оценку
 * студентам с аккаунтом — события идут в оба канала; меряем задержку
 * доставки (commit_timestamp → получение; часы машины и базы могут
 * расходиться на доли секунды).
 *
 *   npx tsx scripts/load/run.ts s5 --steps 25,50,100,150   (не больше MAX_CONCURRENT)
 */
import ws from "k6/ws";
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";
import { write } from "./lib/api.js";
import {
  ANON,
  DURATION,
  state,
  students,
  SUPABASE,
  teachers,
  VUS,
} from "./lib/config.js";
import { REALTIME_TABLES } from "./lib/snapshot.generated.js";
import { summary } from "./lib/step.js";

const joinMs = new Trend("rt_join_ms", true);
const readyMs = new Trend("rt_ready_ms", true);
const lagMs = new Trend("rt_event_lag_ms", true);
const joined = new Counter("rt_joined");
const joinFail = new Counter("rt_join_fail");
const events = new Counter("rt_events");
const dropped = new Counter("rt_closed_early");
const WRITE_SEC = Number(__ENV.WRITE_SEC || 2);

/** Отказ подключения: счётчик + первая причина VU — в консоль (для отчёта). */
let reported = false;
function fail(reason) {
  joinFail.add(1, { reason });
  if (!reported) {
    reported = true;
    console.log(`RT_FAIL ${reason}`);
  }
}

const seconds = (d) => {
  const m = /^(\d+)(s|m|h)$/.exec(d);
  return m ? Number(m[1]) * { s: 1, m: 60, h: 3600 }[m[2]] : 180;
};
const HOLD = seconds(DURATION);

export const options = {
  summaryTrendStats: ["avg", "p(50)", "p(95)", "p(99)", "max"],
  scenarios: {
    listeners: {
      executor: "per-vu-iterations",
      vus: VUS,
      iterations: 1,
      maxDuration: `${HOLD + 120}s`,
      exec: "listen",
    },
    writer: {
      executor: "constant-vus",
      vus: 1,
      duration: `${HOLD}s`,
      exec: "writeGrades",
      startTime: "30s",
    },
  },
  thresholds: {
    rt_join_ms: ["p(95)<3000"],
    "http_req_duration{kind:supabase}": ["p(95)<3000"],
  },
};

const URL = `${SUPABASE.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${ANON}&vsn=1.0.0`;

export function listen() {
  const me = students[(exec.vu.idInTest - 1) % students.length];
  // Подключения приходят за 30 с, как утренняя волна
  sleep(Math.random() * 30);
  let ref = 0;
  const msg = (topic, event, payload) =>
    JSON.stringify({
      topic,
      event,
      payload,
      ref: String(++ref),
      join_ref: topic === "phoenix" ? undefined : String(ref),
    });
  const channels = {
    [`realtime:db:${me.uid}`]: REALTIME_TABLES.map((table) => ({
      event: "*",
      schema: "public",
      table,
    })),
    [`realtime:inbox:${me.uid}`]: ["INSERT", "UPDATE"].map((event) => ({
      event,
      schema: "public",
      table: "inbox",
      filter: `profile_id=eq.${me.uid}`,
    })),
  };
  const pending = {};
  let closedByUs = false;
  const res = ws.connect(URL, { tags: { name: "realtime" } }, (socket) => {
    socket.on("open", () => {
      for (const [topic, changes] of Object.entries(channels)) {
        pending[topic] = Date.now();
        socket.send(
          msg(topic, "phx_join", {
            config: {
              broadcast: { ack: false, self: false },
              presence: { key: "", enabled: false },
              postgres_changes: changes,
              private: false,
            },
            access_token: me.access_token,
          }),
        );
      }
      socket.setInterval(
        () => socket.send(msg("phoenix", "heartbeat", {})),
        25000,
      );
      socket.setTimeout(() => {
        closedByUs = true;
        socket.close();
      }, HOLD * 1000);
    });
    socket.on("message", (raw) => {
      let m;
      try {
        m = JSON.parse(raw);
      } catch {
        return;
      }
      if (
        m.event === "phx_reply" &&
        pending[m.topic] !== undefined &&
        m.payload
      ) {
        if (m.payload.status === "ok") {
          joined.add(1);
          joinMs.add(Date.now() - pending[m.topic]);
        } else {
          const reason = JSON.stringify(m.payload.response || {}).slice(0, 80);
          fail(reason);
        }
        pending[`ready:${m.topic}`] = pending[m.topic];
        delete pending[m.topic];
      } else if (m.event === "system" && m.payload) {
        const since = pending[`ready:${m.topic}`];
        if (m.payload.status === "ok" && since !== undefined) {
          readyMs.add(Date.now() - since);
          delete pending[`ready:${m.topic}`];
        } else if (m.payload.status === "error") {
          fail(String(m.payload.message || "system error").slice(0, 80));
        }
      } else if (
        m.event === "postgres_changes" &&
        m.payload &&
        m.payload.data
      ) {
        events.add(1);
        const at = Date.parse(m.payload.data.commit_timestamp);
        if (at) lagMs.add(Math.max(0, Date.now() - at));
      } else if (m.event === "phx_error" || m.event === "phx_close") {
        fail(m.event);
      }
    });
    socket.on("close", () => {
      if (!closedByUs) dropped.add(1);
    });
    socket.on("error", (e) => {
      fail(String(e.error()).slice(0, 80));
    });
  });
  if (!res || res.status !== 101) fail(`http_${res ? res.status : 0}`);
}

/**
 * Источник событий: преподаватель первой группы × дисциплины из
 * s4-teaching.json (его RLS пропускает) меняет РК2 случайному студенту
 * группы — события получают студенты этой группы.
 */
const teaching = state("s4-teaching.json");
if (!teaching)
  throw new Error("Нет .state/s4-teaching.json — S5 запускается через run.ts");
const job = teaching[0];

export function writeGrades() {
  const me = teachers.find((t) => t.id === job.teacher);
  const student = job.students[Math.floor(Math.random() * job.students.length)];
  write(
    "POST",
    "grades",
    "on_conflict=institution_id,student_id,subject_id,semester",
    [
      {
        student_id: student,
        subject_id: job.subject,
        semester: 1,
        rk2: 50 + Math.floor(Math.random() * 51),
        updated_by: me.uid,
      },
    ],
    me.access_token,
    "resolution=merge-duplicates,return=minimal",
  );
  sleep(WRITE_SEC);
}

export const handleSummary = summary;
