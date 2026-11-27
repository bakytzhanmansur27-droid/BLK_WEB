/**
 * Короткие продолжения: «да», «да составь», «давай», «продолжай», «ещё»,
 * «подробнее» (иә, жарайды, тағы, толығырақ; yes, go on, more) относятся к
 * последней теме или задаче пользователя, а не к дисциплинам из <context>.
 * Пилот 27.11: «Составь план реферата про Халка» → «Тогда как поможешь по
 * реферату?» → «Да составь план» — модель взяла дисциплину студента
 * («Философия») вместо Халка. Модуль общий для браузера и сервера.
 */

/** Слова, с которых начинается продолжение. */
const LEADS = new Set([
  // ru
  "да",
  "ага",
  "угу",
  "ок",
  "окей",
  "хорошо",
  "ладно",
  "давай",
  "давайте",
  "го",
  "конечно",
  "продолжай",
  "продолжи",
  "продолжим",
  "дальше",
  "ещё",
  "еще",
  "подробнее",
  "поподробнее",
  "можно",
  "валяй",
  // kk
  "иә",
  "ия",
  "иа",
  "жарайды",
  "жақсы",
  "болады",
  "кәне",
  "жалғастыр",
  "жалғастыршы",
  "тағы",
  "толығырақ",
  // en
  "yes",
  "yeah",
  "yep",
  "ok",
  "okay",
  "sure",
  "go",
  "continue",
  "more",
  "please",
]);

/** «Составь», «сделай», «напиши» без своей темы — тоже продолжение. */
const VERBS =
  /^(составь|сделай|напиши|распиши|покажи|дай|продолжи|расскажи|объясни|жаса|жасап|жаз|жазып|құрастыр|көрсет|бер|make|write|do|show|give)\p{L}*$/u;

/** Не длиннее стольких слов — иначе это новый вопрос со своей темой. */
const MAX_WORDS = 5;
/** «Составь план» — глагол и не больше стольких слов. */
const VERB_MAX_WORDS = 3;

const words = (text: string) =>
  text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Сообщение — короткое продолжение прошлого разговора. */
export function isContinuation(text: string): boolean {
  const w = words(text);
  if (!w.length || w.length > MAX_WORDS) return false;
  if (LEADS.has(w[0])) return true;
  return w.length <= VERB_MAX_WORDS && VERBS.test(w[0]);
}

/** Сколько прошлых сообщений пользователя показать модели как тему. */
const TOPIC_TURNS = 3;
/** Сообщение темы — не длиннее (в подсказке). */
const TOPIC_CHARS = 300;

/**
 * К чему относится продолжение: последние сообщения пользователя со своей
 * темой (не продолжения), от раннего к позднему. Пусто — продолжать нечего
 * (или вопрос — не продолжение).
 */
export function continuationTopic(
  question: string,
  history: { role: "user" | "assistant"; text: string }[],
): string[] {
  if (!isContinuation(question)) return [];
  const topics: string[] = [];
  for (let i = history.length - 1; i >= 0 && topics.length < TOPIC_TURNS; i--) {
    const t = history[i];
    if (t.role !== "user" || isContinuation(t.text)) continue;
    const text = t.text.replace(/\s+/g, " ").trim();
    if (text) topics.unshift(text.slice(0, TOPIC_CHARS));
  }
  return topics;
}
