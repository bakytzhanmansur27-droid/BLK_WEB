/**
 * S3 «Тест»: группы по ~24–30 человек одновременно проходят новый тест
 * (run.ts перед ступенью создаёт активные тесты групп — prepareTests).
 * Как в приложении: публикация теста по Realtime перечитывает tests /
 * test_questions / test_question_keys → в течение 30 с start_test →
 * ответы ANSWER_SEC (60…180 с) → submit_test → перечитать test_results.
 *
 *   npx tsx scripts/load/run.ts s3 --steps 50,200,500,1000
 */
import { sleep } from "k6";
import exec from "k6/execution";
import { Counter, Trend } from "k6/metrics";
import { endpointThresholds, rpc, snapshot } from "./lib/api.js";
import { state, students } from "./lib/config.js";
import { summary, waveStep } from "./lib/step.js";

const plan = state("s3-tests.json");
if (!plan)
  throw new Error("Нет .state/s3-tests.json — S3 запускается через run.ts");
const byGroup = {};
for (const p of plan) byGroup[p.group] = p;
const ANSWER_MIN = Number(__ENV.ANSWER_MIN_SEC || 60);
const ANSWER_MAX = Number(__ENV.ANSWER_MAX_SEC || 180);

const startMs = new Trend("test_start_ms", true);
const submitMs = new Trend("test_submit_ms", true);
const submitted = new Counter("test_submitted");
const refused = new Counter("test_refused");

export const options = waveStep(
  endpointThresholds([
    "rpc:start_test",
    "rpc:submit_test",
    "snap:testQuestions",
    "snap:testResults",
  ]),
);

export default function passTest() {
  const me = students[(exec.vu.idInTest - 1) % students.length];
  const test = byGroup[me.group];
  if (!test) {
    refused.add(1, { reason: "no_test" });
    return;
  }
  const token = me.access_token;
  snapshot(token, ["tests", "testQuestions", "testKeys"]);
  sleep(Math.random() * 30);
  let t = Date.now();
  const start = rpc("start_test", { p_test_id: test.test }, token);
  startMs.add(Date.now() - t);
  if (start.status !== 200) {
    refused.add(1, { reason: `start_${start.status}` });
    return;
  }
  sleep(ANSWER_MIN + Math.random() * (ANSWER_MAX - ANSWER_MIN));
  const answers = {};
  for (const q of test.questions) answers[q] = [Math.floor(Math.random() * 4)];
  t = Date.now();
  const res = rpc(
    "submit_test",
    { p_test_id: test.test, p_answers: answers, p_timed_out: false },
    token,
  );
  submitMs.add(Date.now() - t);
  if (res.status === 200) submitted.add(1);
  else refused.add(1, { reason: `submit_${res.status}` });
  snapshot(token, ["testResults", "audit"]);
}

export const handleSummary = summary;
