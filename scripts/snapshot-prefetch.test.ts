/**
 * Ранний запрос снимка кабинета из <head> (lib/data/snapshot-prefetch.ts):
 * скрипт в песочнице node:vm с поддельными document.cookie / location /
 * fetch — разбор куки @supabase/ssr (целиком и частями, base64-JSON), наборы
 * таблиц по роли, отказ при истекающем токене и вне кабинета; ключи снимка
 * совпадают с TABLES слоя данных.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { SNAPSHOT_TABLES } from "../lib/data/supabase";
import {
  SNAPSHOT_KEYS,
  snapshotPrefetchScript,
  snapshotRequests,
  takePrefetchedSnapshot,
} from "../lib/data/snapshot-prefetch";

const URL_ = "https://abcdefgh.supabase.co";
const COOKIE = "sb-abcdefgh-auth-token";

const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");

function session(expiresInSec: number) {
  return JSON.stringify({
    access_token: "jwt.token.value",
    refresh_token: "r",
    expires_at: Math.floor(Date.now() / 1000) + expiresInSec,
    user: { id: "user-1", email: "a@b.c" },
  });
}

function run(path: string, cookie: string) {
  const calls: { url: string; body: { p_keys: string[] }; auth: string }[] = [];
  const window: Record<string, unknown> = {};
  runInNewContext(snapshotPrefetchScript(URL_, "pk_test"), {
    window,
    location: { pathname: path },
    document: { cookie },
    atob: (s: string) => Buffer.from(s, "base64").toString("binary"),
    TextDecoder,
    Uint8Array,
    Date,
    JSON,
    fetch: (
      url: string,
      init: { body?: string; headers: Record<string, string> },
    ) => {
      calls.push({
        url,
        body: init.body ? JSON.parse(init.body) : { p_keys: [] },
        auth: init.headers.Authorization,
      });
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
    },
  });
  return { calls, window };
}

describe("ранний запрос снимка кабинета", () => {
  it("ключи снимка — ровно таблицы слоя данных, в том же порядке", () => {
    assert.deepEqual([...SNAPSHOT_KEYS], Object.keys(SNAPSHOT_TABLES));
  });

  it("студент: один RPC со всеми таблицами, токен из куки (base64, одной кукой)", () => {
    const { calls, window } = run(
      "/m/student",
      `other=1; ${COOKIE}=base64-${b64url(session(3600))}`,
    );
    assert.equal(calls.length, 4);
    assert.equal(calls[0].url, `${URL_}/rest/v1/rpc/cabinet_snapshot`);
    assert.ok(calls.every((c) => c.auth === "Bearer jwt.token.value"));
    assert.deepEqual(calls[0].body.p_keys, snapshotRequests("student")[0]);
    // Профиль и привязки — те же запросы, что loadUser
    assert.deepEqual(
      calls.slice(1).map((c) => c.url.replace(`${URL_}/rest/v1/`, "")),
      [
        "profiles?select=role,full_name,email,institution_id&id=eq.user-1",
        "teachers?select=id&profile_id=eq.user-1",
        "students?select=id&profile_id=eq.user-1",
      ],
    );
    assert.equal((window.__blkSnapshot as { user: string }).user, "user-1");
  });

  it("преподаватель: ядро и остальное — два RPC; кука частями .0 .1", () => {
    const value = `base64-${b64url(session(3600))}`;
    const half = Math.floor(value.length / 2);
    const { calls } = run(
      "/teacher",
      `${COOKIE}.1=${value.slice(half)}; ${COOKIE}.0=${value.slice(0, half)}`,
    );
    assert.deepEqual(
      calls
        .filter((c) => c.url.endsWith("cabinet_snapshot"))
        .map((c) => c.body.p_keys),
      snapshotRequests("teacher"),
    );
  });

  it("токен истекает в ближайшие 2 минуты, нет куки, не кабинет — ничего", () => {
    assert.equal(
      run("/student", `${COOKIE}=base64-${b64url(session(60))}`).calls.length,
      0,
    );
    assert.equal(run("/student", "").calls.length, 0);
    assert.equal(
      run("/admin", `${COOKIE}=base64-${b64url(session(3600))}`).calls.length,
      0,
    );
    assert.equal(run("/student", `${COOKIE}=мусор`).calls.length, 0);
  });

  it("ответ забирается один раз и только для того же аккаунта и набора", async () => {
    const keys = snapshotRequests("student")[0];
    const answer = Promise.resolve({ institution: [] });
    (globalThis as { window?: unknown }).window = {
      __blkSnapshot: {
        user: "user-1",
        requests: { [[...keys].sort().join(",")]: answer },
      },
    };
    try {
      assert.equal(takePrefetchedSnapshot(keys, "user-2"), null);
      assert.equal(takePrefetchedSnapshot(keys.slice(1), "user-1"), null);
      assert.equal(
        await takePrefetchedSnapshot([...keys].reverse(), "user-1"),
        await answer,
      );
      assert.equal(takePrefetchedSnapshot(keys, "user-1"), null);
    } finally {
      delete (globalThis as { window?: unknown }).window;
    }
  });
});
