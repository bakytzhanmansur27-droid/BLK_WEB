/**
 * Запросы к Supabase как у supabase-js в браузере: PostgREST, RPC, Storage.
 * Каждый ответ классифицируется (429 / 5xx / прочие 4xx / таймаут-обрыв) —
 * счётчики err_* в итогах ступени. Тег kind=supabase — по нему считаются
 * p50/p95/p99 и доля ошибок (запросы к локальному серверу QR — kind=local).
 */
import http from "k6/http";
import { Counter, Rate } from "k6/metrics";
import { ANON, SUPABASE } from "./config.js";
import { INBOX_LIMIT, SNAPSHOT } from "./snapshot.generated.js";

export const err429 = new Counter("err_429");
export const err5xx = new Counter("err_5xx");
export const err4xx = new Counter("err_4xx");
export const errTimeout = new Counter("err_timeout");
/** Доля неудачных запросов к Supabase — правило остановки ступени */
export const failed = new Rate("load_failed");

const TIMEOUT = __ENV.HTTP_TIMEOUT || "30s";
/**
 * LEGACY_SNAPSHOT=1 — снимок как у клиента до исправления (все таблицы, без
 * фильтров own): замер «до» и отдельный эффект клиентской правки.
 */
const LEGACY = __ENV.LEGACY_SNAPSHOT === "1";
/**
 * SNAPSHOT_MODE=tables — по таблицам с фильтрами (без RPC); по умолчанию —
 * как приложение: студент и преподаватель — одним запросом cabinet_snapshot.
 */
const RPC = !LEGACY && __ENV.SNAPSHOT_MODE !== "tables";

const ok2xx = (r) => r.status >= 200 && r.status < 300;

/** Учесть ответ: доля ошибок и счётчик по типу (тег name — запрос). */
export function track(res, name, ok = ok2xx) {
  const tags = name ? { name } : {};
  const good = ok(res);
  failed.add(!good, tags);
  if (good) return res;
  if (res.status === 0 || res.error_code === 1050) errTimeout.add(1, tags);
  else if (res.status === 429) err429.add(1, tags);
  else if (res.status >= 500) err5xx.add(1, tags);
  else err4xx.add(1, tags);
  sampleError(res, name);
  return res;
}

/** Образцы ошибок для разбора: первые SAMPLE_ERRORS на VU — статус и начало тела. */
const SAMPLE_ERRORS = Number(__ENV.SAMPLE_ERRORS || 2);
let sampled = 0;
function sampleError(res, name) {
  if (sampled >= SAMPLE_ERRORS || res.status === 0) return;
  sampled++;
  const body = String(res.body || "")
    .replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "<jwt>")
    .slice(0, 160);
  console.log(`ERR ${name} HTTP ${res.status} ${body}`);
}

export const headers = (token, extra = {}) =>
  Object.assign(
    {
      apikey: ANON,
      Authorization: `Bearer ${token || ANON}`,
      "Content-Type": "application/json",
      "X-Client-Info": "blk-load-test",
    },
    extra,
  );

const params = (token, name, extra) => ({
  headers: headers(token, extra),
  tags: { name, kind: "supabase" },
  timeout: TIMEOUT,
});

/** GET /rest/v1/{path} */
export function get(path, token, name, extra) {
  return track(
    http.get(`${SUPABASE}/rest/v1/${path}`, params(token, name, extra)),
    name,
  );
}

/** POST /rest/v1/rpc/{fn} */
export function rpc(fn, args, token, ok) {
  return track(
    http.post(
      `${SUPABASE}/rest/v1/rpc/${fn}`,
      JSON.stringify(args || {}),
      params(token, `rpc:${fn}`),
    ),
    `rpc:${fn}`,
    ok,
  );
}

/** POST/PATCH на таблицу (upsert — on_conflict + Prefer) */
export function write(method, table, query, body, token, prefer) {
  return track(
    http.request(
      method,
      `${SUPABASE}/rest/v1/${table}${query ? `?${query}` : ""}`,
      JSON.stringify(body),
      params(
        token,
        `${method.toLowerCase()}:${table}`,
        prefer ? { Prefer: prefer } : {},
      ),
    ),
    `${method.toLowerCase()}:${table}`,
  );
}

/** Запрос страницы таблицы снимка (как selectAll / fetchTable в supabase.ts). */
function pageRequest(t, me, offset) {
  const token = me.access_token;
  const q = [`select=${encodeURIComponent(t.select)}`];
  if (!LEGACY && t.own && me.role === "student")
    q.push(`${t.own}=eq.${encodeURIComponent(me.id)}`);
  if (t.order) q.push(`order=${t.order}`);
  if (t.limit) q.push(`limit=${t.limit}`);
  else q.push(`offset=${offset}`, `limit=1000`);
  const extra = !t.limit && offset === 0 ? { Prefer: "count=exact" } : {};
  return [
    "GET",
    `${SUPABASE}/rest/v1/${t.table}?${q.join("&")}`,
    null,
    params(token, `snap:${t.key}`, extra),
  ];
}

const total = (res) => {
  const range =
    res.headers["Content-Range"] || res.headers["content-range"] || "";
  const n = Number(range.split("/")[1]);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Снимок кабинета: первые страницы всех таблиц параллельно (HTTP/2, как
 * браузер), затем остальные страницы. keys — подмножество (refresh после
 * записи); без него — все таблицы. me — сессия с role и id (фильтры own /
 * adminOnly, как в supabase.ts). Возвращает { key: rows } для нужных
 * сценарию таблиц (parse).
 */
export function snapshot(me, keys, parse = []) {
  if (RPC && (me.role === "student" || me.role === "teacher")) {
    const res = rpc(
      "cabinet_snapshot",
      { p_keys: keys || null },
      me.access_token,
    );
    const out = {};
    if (res.status === 200 && parse.length) {
      const data = res.json();
      for (const k of parse) out[k] = data[k] || [];
    }
    return out;
  }
  const list = (
    keys ? SNAPSHOT.filter((t) => keys.includes(t.key)) : SNAPSHOT
  ).filter(
    // Как fetchTable: таблицы только для админа остальным не запрашиваются
    (t) => LEGACY || !t.adminOnly || me.role === "admin",
  );
  if (!list.length) return {};
  const first = http.batch(list.map((t) => pageRequest(t, me, 0)));
  const out = {};
  const more = [];
  first.forEach((res, i) => {
    const t = list[i];
    track(res, `snap:${t.key}`);
    if (parse.includes(t.key) && res.status === 200) out[t.key] = res.json();
    if (!t.limit && res.status === 200)
      for (let off = 1000; off < total(res); off += 1000) more.push([t, off]);
  });
  if (more.length) {
    const rest = http.batch(more.map(([t, off]) => pageRequest(t, me, off)));
    rest.forEach((res, i) => {
      const key = more[i][0].key;
      track(res, `snap:${key}`);
      if (parse.includes(key) && res.status === 200)
        out[key] = (out[key] || []).concat(res.json());
    });
  }
  return out;
}

/** Своя лента (useInbox: refreshInbox раз в 60 с) */
export function inbox(token) {
  return get(
    `inbox?select=*&order=created_at.desc,id.asc&limit=${INBOX_LIMIT}`,
    token,
    "snap:inbox",
  );
}

/**
 * Вход в кабинет (supabase.ts load + AppStatusProvider): app_status,
 * профиль и привязка, закрытие истёкших QR-сессий, весь снимок.
 */
export function openCabinet(session, parse = []) {
  const t = session.access_token;
  rpc("app_status", {}, t);
  http
    .batch([
      [
        "GET",
        `${SUPABASE}/rest/v1/profiles?select=role,full_name,email,institution_id&id=eq.${session.uid}`,
        null,
        params(t, "profile"),
      ],
      [
        "GET",
        `${SUPABASE}/rest/v1/teachers?select=id&profile_id=eq.${session.uid}`,
        null,
        params(t, "profile:teacher"),
      ],
      [
        "GET",
        `${SUPABASE}/rest/v1/students?select=id&profile_id=eq.${session.uid}`,
        null,
        params(t, "profile:student"),
      ],
    ])
    .forEach((r, i) =>
      track(r, ["profile", "profile:teacher", "profile:student"][i]),
    );
  rpc("close_expired_attendance_sessions", {}, t);
  return snapshot(session, null, parse);
}

/** Пороги, чтобы в итогах были p95 по нужным запросам (по тегу name). */
export function endpointThresholds(names) {
  const out = {};
  for (const n of names) out[`http_req_duration{name:${n}}`] = ["p(95)<600000"];
  return out;
}
