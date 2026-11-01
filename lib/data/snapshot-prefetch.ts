/**
 * Снимок кабинета — раньше JS приложения. Запросы данных начинались только
 * после загрузки и запуска всех скриптов страницы (на медленном 4G — ~5 с),
 * и всё это время на экране был каркас. Маленький inline-скрипт в <head>
 * (snapshotPrefetchScript, с nonce CSP) на /student, /teacher и их /m/*
 * берёт сессию из куки Supabase (@supabase/ssr: sb-<ref>-auth-token,
 * base64-JSON, возможно частями .0, .1…) и сразу шлёт тот же RPC
 * cabinet_snapshot, что потом отправил бы lib/data/supabase.ts, — с тем же
 * токеном и под тем же RLS. Слой данных забирает ответ один раз
 * (takePrefetchedSnapshot), если он для того же аккаунта и того же набора
 * таблиц; иначе — обычный запрос. Так же — профиль и привязки аккаунта
 * (takePrefetchedAccount — те же три запроса, что loadUser). Токен истекает в ближайшие 2 мин — скрипт
 * ничего не делает (клиент Supabase сначала обновит сессию).
 *
 * Здесь же — какие таблицы снимка догружаются после первого экрана (по
 * роли): их разделяют скрипт и lib/data/supabase.ts.
 */

/** Ключи снимка — в порядке TABLES (lib/data/supabase.ts; сверяет npm test). */
export const SNAPSHOT_KEYS = [
  "institution",
  "groups",
  "rooms",
  "subjects",
  "curriculum",
  "students",
  "teachers",
  "departments",
  "specialties",
  "studentPrivate",
  "teacherPrivate",
  "studentFunding",
  "teacherSubjects",
  "lessons",
  "grades",
  "attendance",
  "notifications",
  "inbox",
  "audit",
  "modules",
  "moduleVideos",
  "materials",
  "assignments",
  "submissions",
  "tests",
  "testQuestions",
  "testKeys",
  "testResults",
  "deanRequests",
] as const;

export type SnapshotKey = (typeof SNAPSHOT_KEYS)[number];

/**
 * Админка: что догружается после первого экрана (/admin — справочники,
 * студенты, преподаватели, расписание, лента). Это самые большие таблицы:
 * у учреждения на тысячи студентов посещаемость и оценки — десятки страниц.
 */
export const ADMIN_DEFERRED: SnapshotKey[] = [
  "grades",
  "attendance",
  "modules",
  "moduleVideos",
  "materials",
  "assignments",
  "submissions",
  "tests",
  "testQuestions",
  "testKeys",
  "testResults",
  "deanRequests",
];

/**
 * Преподаватель: тесты (результаты с ответами, вопросы, ключи) и файлы /
 * видео модулей нужны только вкладкам «Ведомость», «Тесты», «Модули»,
 * «Отчёты» и Blink — они ждут полной загрузки (AfterFullLoad). Посещаемость
 * и сдачи — в ядре: по ним «Сегодня», журнал и «N работ ждут проверки».
 */
export const TEACHER_DEFERRED: SnapshotKey[] = [
  "testResults",
  "testQuestions",
  "testKeys",
  "materials",
  "moduleVideos",
  "deanRequests",
];

/** Наборы таблиц, которые кабинет роли просит RPC cabinet_snapshot. */
export function snapshotRequests(role: "student" | "teacher"): SnapshotKey[][] {
  if (role === "student") return [[...SNAPSHOT_KEYS]];
  return [
    SNAPSHOT_KEYS.filter((k) => !TEACHER_DEFERRED.includes(k)),
    [...TEACHER_DEFERRED],
  ];
}

/** Один набор таблиц — один ключ (порядок не важен). */
const requestId = (keys: readonly string[]) => [...keys].sort().join(",");

/** Профиль и привязанные записи — как их читает loadUser в supabase.ts. */
export type PrefetchedAccount = {
  profile: {
    role: "admin" | "teacher" | "student" | "developer";
    full_name: string;
    email: string | null;
    institution_id: string | null;
  } | null;
  teacher: { id: string } | null;
  student: { id: string } | null;
};

type Prefetched = {
  user: string;
  requests: Record<string, Promise<unknown | null>>;
  account?: Promise<PrefetchedAccount | null>;
};

/** Ранний ответ «профиль и привязки» этого аккаунта — один раз (null — нет). */
export function takePrefetchedAccount(
  userId: string,
): Promise<PrefetchedAccount | null> | null {
  if (typeof window === "undefined") return null;
  const pre = (window as { __blkSnapshot?: Prefetched }).__blkSnapshot;
  if (!pre || pre.user !== userId || !pre.account) return null;
  const account = pre.account;
  delete pre.account;
  return account;
}

/**
 * Ответ раннего запроса для этих таблиц и этого аккаунта — один раз.
 * null — раннего запроса не было (или он для другого аккаунта / набора).
 * Промис даёт null, если запрос не удался: тогда — обычный запрос.
 */
export function takePrefetchedSnapshot(
  keys: readonly string[],
  userId: string,
): Promise<unknown | null> | null {
  if (typeof window === "undefined") return null;
  const pre = (window as { __blkSnapshot?: Prefetched }).__blkSnapshot;
  if (!pre || pre.user !== userId) return null;
  const id = requestId(keys);
  const request = pre.requests[id];
  if (!request) return null;
  delete pre.requests[id];
  return request;
}

/**
 * Текст inline-скрипта для <head> (корневой layout, только с Supabase).
 * Всё — в try: любой сбой (нет куки, другой формат) — просто без раннего
 * запроса, как раньше.
 */
export function snapshotPrefetchScript(url: string, key: string): string {
  const cookie = `sb-${new URL(url).hostname.split(".")[0]}-auth-token`;
  const sets = {
    s: snapshotRequests("student"),
    t: snapshotRequests("teacher"),
  };
  return `(function(){try{
var p=location.pathname,r=/^\\/(m\\/)?student(\\/|$)/.test(p)?"s":/^\\/(m\\/)?teacher(\\/|$)/.test(p)?"t":null;if(!r)return;
var n=${JSON.stringify(cookie)},one,parts=[],c=document.cookie?document.cookie.split("; "):[];
for(var i=0;i<c.length;i++){var e=c[i].indexOf("="),k=c[i].slice(0,e),v=c[i].slice(e+1);if(k===n)one=v;else if(k.indexOf(n+".")===0)parts[+k.slice(n.length+1)]=v;}
var raw=one;if(raw===undefined){raw="";for(var j=0;parts[j]!==undefined;j++)raw+=parts[j];}
if(!raw)return;raw=decodeURIComponent(raw);
if(raw.indexOf("base64-")===0){var b=raw.slice(7).replace(/-/g,"+").replace(/_/g,"/");while(b.length%4)b+="=";var bin=atob(b),u=new Uint8Array(bin.length);for(var q=0;q<bin.length;q++)u[q]=bin.charCodeAt(q);raw=new TextDecoder().decode(u);}
var s=JSON.parse(raw),t=s&&s.access_token,id=s&&s.user&&s.user.id;
if(!t||!id||!s.expires_at||s.expires_at*1000<Date.now()+120000)return;
var rest=${JSON.stringify(`${url}/rest/v1/`)},key=${JSON.stringify(key)},auth="Bearer "+t,u=encodeURIComponent(id),req={},sets=${JSON.stringify(sets)}[r];
var json=function(res){return res.ok?res.json():null},none=function(){return null};
for(var x=0;x<sets.length;x++)req[sets[x].slice().sort().join(",")]=fetch(rest+"rpc/cabinet_snapshot",{method:"POST",headers:{apikey:key,Authorization:auth,"Content-Type":"application/json"},body:JSON.stringify({p_keys:sets[x]})}).then(json,none);
var get=function(q){return fetch(rest+q,{headers:{apikey:key,Authorization:auth}}).then(json,none)};
var acc=Promise.all([get("profiles?select=role,full_name,email,institution_id&id=eq."+u),get("teachers?select=id&profile_id=eq."+u),get("students?select=id&profile_id=eq."+u)]).then(function(a){return a[0]&&a[1]&&a[2]?{profile:a[0][0]||null,teacher:a[1][0]||null,student:a[2][0]||null}:null},none);
window.__blkSnapshot={user:id,requests:req,account:acc};
}catch(e){}})();`;
}
