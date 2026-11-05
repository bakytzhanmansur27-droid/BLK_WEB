/**
 * Модули курса (миграция 20261108120000_modules): модуль преподавателя у
 * одной группы по одной дисциплине, внутри — файлы, видео YouTube и задания.
 * Правила — те же, что check modules_* / module_videos_* в базе; порядок и
 * модуль по умолчанию — как modules_guard() и default_module().
 */
import type { Database, Module, ModuleCheckpoint, ModuleInput } from "./types";
import { tr } from "@/lib/i18n";

export const MODULE_TITLE_MAX = 200;
export const MODULE_DESCRIPTION_MAX = 2000;
export const VIDEO_TITLE_MAX = 200;
/** Текстовый ответ в сдаче (= check submissions_answer_length). */
export const SUBMISSION_ANSWER_MAX = 5000;
/** Модуль, куда переносятся прежние задания и файлы группы. */
export const DEFAULT_MODULE_TITLE = () => tr("errors.modules.materialy_kursa");

/** Символы, как char_length() в базе (не UTF-16 единицы). */
const length = (s: string) => [...s].length;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** Ошибки полей модуля (null — всё верно). */
export function moduleErrors(
  input: Pick<ModuleInput, "title" | "description">,
) {
  const title = input.title.trim();
  return {
    title: !title
      ? tr("errors.modules.ukazhite_nazvanie_modulya")
      : length(title) > MODULE_TITLE_MAX
        ? tr("errors.modules.nazvanie_ne_dlinnee_simvolov", { MODULE_TITLE_MAX })
        : CONTROL.test(title)
          ? tr("errors.modules.v_nazvanii_est_nedopustimye_simvoly")
          : null,
    description:
      length(input.description) > MODULE_DESCRIPTION_MAX
        ? tr("errors.modules.opisanie_ne_dlinnee_simvolov", { MODULE_DESCRIPTION_MAX })
        : null,
  };
}

/** Первая ошибка модуля или null. */
export function moduleError(input: Pick<ModuleInput, "title" | "description">) {
  const e = moduleErrors(input);
  return e.title ?? e.description;
}

/** Ошибка названия видео или null. */
export function videoTitleError(value: string) {
  const title = value.trim();
  if (!title) return tr("errors.modules.ukazhite_nazvanie_video");
  if (length(title) > VIDEO_TITLE_MAX)
    return tr("errors.modules.nazvanie_ne_dlinnee_simvolov_2", { VIDEO_TITLE_MAX });
  if (CONTROL.test(title)) return tr("errors.modules.v_nazvanii_est_nedopustimye_simvoly");
  return null;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/**
 * id ролика из ссылки YouTube (youtu.be/ID, watch?v=ID, shorts/ID, embed/ID,
 * live/ID) или сам id; иначе null. Только YouTube — другие сайты не принимаем.
 */
export function youtubeId(value: string): string | null {
  const text = value.trim();
  if (YOUTUBE_ID.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (YOUTUBE_HOSTS.has(host)) {
    const [, first, second] = url.pathname.split("/");
    if (first === "watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(first)) id = second;
  }
  return id && YOUTUBE_ID.test(id) ? id : null;
}

/** Источники видео в CSP (lib/security/csp.ts): плеер и превью. */
export const YOUTUBE_EMBED_ORIGIN = "https://www.youtube-nocookie.com";
export const YOUTUBE_THUMB_ORIGIN = "https://i.ytimg.com";

/** Превью ролика (картинка, без cookies YouTube). */
export const youtubeThumbnail = (id: string) =>
  `${YOUTUBE_THUMB_ORIGIN}/vi/${id}/hqdefault.jpg`;

/** Плеер без отслеживающих cookies, запускается сразу (iframe — по нажатию). */
export const youtubeEmbedUrl = (id: string) =>
  `${YOUTUBE_EMBED_ORIGIN}/embed/${id}?autoplay=1&rel=0`;

export const compareModules = (a: Module, b: Module) =>
  a.position - b.position ||
  a.createdAt.localeCompare(b.createdAt) ||
  a.id.localeCompare(b.id);

/** Модули преподавателя в группе × дисциплине, по порядку. */
export function teacherModules(
  db: Pick<Database, "modules">,
  teacherId: string,
  group: string,
  subjectId: string,
) {
  return db.modules
    .filter(
      (m) =>
        m.teacherId === teacherId &&
        m.group === group &&
        m.subjectId === subjectId,
    )
    .sort(compareModules);
}

/**
 * Куда положить задание или файл группы без модуля (как default_module() в
 * базе): первый нескрытый модуль преподавателя по группе × дисциплине; нет —
 * null (создать «Материалы курса»).
 */
export function defaultModule(
  db: Pick<Database, "modules">,
  teacherId: string,
  group: string,
  subjectId: string,
): Module | null {
  const list = teacherModules(db, teacherId, group, subjectId);
  return list.find((m) => !m.hidden) ?? list[0] ?? null;
}

/** Позиция нового модуля — в конец (как modules_guard()). */
export function nextModulePosition(
  db: Pick<Database, "modules">,
  teacherId: string,
  group: string,
  subjectId: string,
) {
  return (
    Math.max(
      0,
      ...teacherModules(db, teacherId, group, subjectId).map((m) => m.position),
    ) + 1
  );
}

/**
 * Подсказка к РК в ведомости (контрольная точка модуля, вариант B — решает
 * преподаватель, «Подставить» только заполняет поле): задания нескрытых
 * модулей группы × дисциплины с этой точкой. Проверенная работа — балл
 * (приводится к 100), не сданная после срока — 0; ждущие проверки, на
 * доработке и с непрошедшим сроком не считаются. Нет ни одной — null.
 */
export function checkpointScore(
  db: Pick<Database, "modules" | "assignments" | "submissions">,
  studentId: string,
  group: string,
  subjectId: string,
  checkpoint: ModuleCheckpoint,
  now: Date,
): { score: number; counted: number; total: number } | null {
  const modules = new Set(
    db.modules
      .filter(
        (m) =>
          m.group === group &&
          m.subjectId === subjectId &&
          m.checkpoint === checkpoint &&
          !m.hidden,
      )
      .map((m) => m.id),
  );
  const tasks = db.assignments.filter((a) => modules.has(a.moduleId));
  let got = 0;
  let max = 0;
  let counted = 0;
  for (const a of tasks) {
    const sub = db.submissions.find(
      (s) => s.assignmentId === a.id && s.studentId === studentId,
    );
    if (sub?.status === "Проверено" && sub.grade !== null) {
      got += sub.grade;
      max += a.maxScore;
      counted++;
    } else if (!sub && Date.parse(a.deadline) <= now.getTime()) {
      max += a.maxScore;
      counted++;
    }
  }
  if (!counted || !max) return null;
  return { score: Math.round((got / max) * 100), counted, total: tasks.length };
}

/**
 * Модули, которые видит студент: своей группы и не скрытые (как
 * my_visible_modules() в базе; в демо RLS нет — фильтр здесь).
 */
export function studentVisibleModules(
  db: Pick<Database, "modules" | "students">,
  studentId: string,
): Set<string> {
  const group = db.students.find((s) => s.id === studentId)?.group;
  return new Set(
    db.modules.filter((m) => m.group === group && !m.hidden).map((m) => m.id),
  );
}
