/**
 * S4 «Преподаватель»: массовая выставка оценок по группе — как «Ведомость»
 * (api.saveGrades): upsert всех студентов группы по дисциплине (on_conflict
 * institution_id,student_id,subject_id,semester) → перечитать grades и
 * audit_log. Триггеры: audit, grades_set_final, grades_notify → inbox
 * студентам с аккаунтом → очередь push (inbox_push_state, если у студента
 * есть подписки — run.ts --push-subs). Каждый VU — свой преподаватель со
 * своей группой × дисциплиной (s4-teaching.json), раз в 30…60 с.
 *
 *   npx tsx scripts/load/run.ts s4 --steps 10,25,40 [--push-subs]
 */
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";
import { endpointThresholds, snapshot, write } from "./lib/api.js";
import { state, teachers } from "./lib/config.js";
import { constantStep, summary } from "./lib/step.js";

const teaching = state("s4-teaching.json");
if (!teaching)
  throw new Error("Нет .state/s4-teaching.json — S4 запускается через run.ts");
const saveMs = new Trend("grades_save_ms", true);
const saved = new Counter("grades_rows");

export const options = constantStep(
  endpointThresholds(["post:grades", "snap:grades", "snap:audit"]),
);

export default function gradebook() {
  const job = teaching[(exec.vu.idInTest - 1) % teaching.length];
  const me = teachers.find((t) => t.id === job.teacher);
  if (!me) throw new Error(`нет сессии преподавателя ${job.teacher}`);
  if (exec.vu.iterationInScenario === 0) sleep(Math.random() * 20);
  const rows = job.students.map((id) => ({
    student_id: id,
    subject_id: job.subject,
    semester: 1,
    rk1: 50 + Math.floor(Math.random() * 51),
    rk2: 50 + Math.floor(Math.random() * 51),
    exam: null,
    updated_by: me.uid,
  }));
  const t = Date.now();
  const res = write(
    "POST",
    "grades",
    "on_conflict=institution_id,student_id,subject_id,semester",
    rows,
    me.access_token,
    "resolution=merge-duplicates,return=minimal",
  );
  saveMs.add(Date.now() - t);
  if (res.status < 300) saved.add(rows.length);
  snapshot(me.access_token, ["grades", "audit"]);
  sleep(30 + Math.random() * 30);
}

export const handleSummary = summary;
