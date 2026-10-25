/**
 * Модули курса (миграция 20261108120000_modules): модуль преподавателя у
 * одной группы по одной дисциплине, внутри — файлы, видео YouTube и задания.
 * Правила — те же, что check modules_* / module_videos_* в базе; порядок и
 * модуль по умолчанию — как modules_guard() и default_module().
 */
import type { Database, Module, ModuleInput } from "./types";

export const MODULE_TITLE_MAX = 200;
export const MODULE_DESCRIPTION_MAX = 2000;
export const VIDEO_TITLE_MAX = 200;
/** Текстовый ответ в сдаче (= check submissions_answer_length). */
export const SUBMISSION_ANSWER_MAX = 5000;
/** Модуль, куда переносятся прежние задания и файлы группы. */
export const DEFAULT_MODULE_TITLE = "Материалы курса";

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
      ? "Укажите название модуля"
      : length(title) > MODULE_TITLE_MAX
        ? `Название — не длиннее ${MODULE_TITLE_MAX} символов`
        : CONTROL.test(title)
          ? "В названии есть недопустимые символы"
          : null,
    description:
      length(input.description) > MODULE_DESCRIPTION_MAX
        ? `Описание — не длиннее ${MODULE_DESCRIPTION_MAX} символов`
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
  if (!title) return "Укажите название видео";
  if (length(title) > VIDEO_TITLE_MAX)
    return `Название — не длиннее ${VIDEO_TITLE_MAX} символов`;
  if (CONTROL.test(title)) return "В названии есть недопустимые символы";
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

/** Превью ролика (без cookies YouTube — с i.ytimg.com). */
export const youtubeThumbnail = (id: string) =>
  `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

/** Плеер без отслеживающих cookies, запускается сразу (iframe — по нажатию). */
export const youtubeEmbedUrl = (id: string) =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;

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
