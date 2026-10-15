/**
 * S6 «Сдача работ»: студент загружает PDF (SIZE_KB, по умолчанию 500 КБ) —
 * как api.submitSolution: подписанная ссылка Storage
 * (createSignedUploadUrl) → PUT файла → upsert submissions (on_conflict
 * assignment_id,student_id) → удалить прежний файл (пересдача) → перечитать
 * submissions (audit_log — только админу). Раз в
 * 30…60 с на пользователя — «умеренно». Файлы — load-<uuid>.pdf; run.ts
 * удаляет их после прогона (лимит места Storage).
 *
 *   npx tsx scripts/load/run.ts s6 --steps 10,25,50,100
 */
import http from "k6/http";
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";
import {
  endpointThresholds,
  headers,
  snapshot,
  track,
  write,
} from "./lib/api.js";
import { students, SUPABASE } from "./lib/config.js";
import { constantStep, summary } from "./lib/step.js";

const SIZE_KB = Number(__ENV.SIZE_KB || 500);
const PDF = `%PDF-1.4\n%${"x".repeat(Math.max(0, SIZE_KB * 1024 - 30))}\n%%EOF\n`;
const uploadMs = new Trend("upload_total_ms", true);
const uploaded = new Counter("upload_ok");
const BUCKET = "submissions";

export const options = constantStep(
  endpointThresholds([
    "storage:sign",
    "storage:put",
    "post:submissions",
    "snap:submissions",
  ]),
);

const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );

let assignment = null;
/** Прежний файл этой VU — после пересдачи удаляется, как removeFile в supabase.ts */
let previous = null;

export default function upload() {
  const me = students[(exec.vu.idInTest - 1) % students.length];
  const token = me.access_token;
  if (exec.vu.iterationInScenario === 0) {
    sleep(Math.random() * 20);
    const snap = snapshot(me, ["assignments"], ["assignments"]);
    assignment = (snap.assignments || [])[0] || null;
  }
  if (!assignment) return;
  const path = `${assignment.id}/${me.id}/load-${uuid()}.pdf`;
  const t = Date.now();
  const sign = track(
    http.post(
      `${SUPABASE}/storage/v1/object/upload/sign/${BUCKET}/${path}`,
      "{}",
      {
        headers: headers(token),
        tags: { name: "storage:sign", kind: "supabase" },
      },
    ),
    "storage:sign",
  );
  if (sign.status !== 200) return;
  const put = track(
    http.put(`${SUPABASE}/storage/v1${sign.json().url}`, PDF, {
      headers: headers(token, {
        "Content-Type": "application/pdf",
        "x-upsert": "false",
        "cache-control": "3600",
      }),
      tags: { name: "storage:put", kind: "supabase" },
      timeout: "60s",
    }),
    "storage:put",
  );
  if (put.status !== 200) return;
  const row = write(
    "POST",
    "submissions",
    "on_conflict=assignment_id,student_id",
    {
      assignment_id: assignment.id,
      student_id: me.id,
      file_name: "работа.pdf",
      storage_path: path,
      size_bytes: PDF.length,
      status: "submitted",
      grade: null,
      feedback: null,
      reviewed_by: null,
      reviewed_at: null,
      submitted_at: new Date().toISOString(),
    },
    token,
    "resolution=merge-duplicates,return=minimal",
  );
  uploadMs.add(Date.now() - t);
  if (row.status < 300) {
    uploaded.add(1);
    if (previous)
      track(
        http.del(
          `${SUPABASE}/storage/v1/object/${BUCKET}`,
          JSON.stringify({ prefixes: [previous] }),
          {
            headers: headers(token),
            tags: { name: "storage:remove", kind: "supabase" },
          },
        ),
        "storage:remove",
      );
    previous = path;
  }
  snapshot(me, ["submissions", "audit"]);
  sleep(30 + Math.random() * 30);
}

export const handleSummary = summary;
