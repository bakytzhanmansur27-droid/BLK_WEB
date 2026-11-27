/**
 * Шаблоны отказов Blink (дословно, ru / kk / en). R1, R1S, R2, R3 — модель по
 * системному промпту (lib/ai/blink-rules.ts), R4–R6 — сервер и клиент без
 * вызова ИИ. Модуль общий для браузера и сервера: здесь только тексты.
 */

/** Сообщение пользователя — не длиннее (иначе R6 без вызова ИИ). */
export const BLINK_MAX_QUESTION = 1000;
/** В модель уходит не больше стольких последних сообщений, включая текущее. */
export const BLINK_MAX_HISTORY = 12;

/** Язык ответа: язык последнего сообщения. */
export type BlinkLang = "ru" | "kk" | "en";

export type RefusalCode = "R1" | "R1S" | "R2" | "R3" | "R4" | "R5" | "R6";

export const REFUSALS: Record<
  "R1" | "R1S" | "R2" | "R3" | "R6",
  Record<BlinkLang, string>
> = {
  // Недопустимое (18+, насилие, оружие, наркотики, травля, чужие личные
  // данные) — одной дружелюбной фразой, без морали. Безобидное неучебное
  // (кино, игры, юмор, жизнь) в обычном режиме — не отказ, а ответ
  R1: {
    ru: "С этим не помогу — давай о чём-нибудь другом.",
    kk: "Бұған көмектесе алмаймын — басқа бір нәрсе туралы сөйлесейік.",
    en: "I can't help with that — let's talk about something else.",
  },
  // Строгий режим учреждения: неучебное — мягко на учёбу
  R1S: {
    ru: "Я сейчас в учебном режиме — давай по учёбе: могу объяснить тему, разобрать задачу или помочь подготовиться.",
    kk: "Мен қазір оқу режиміндемін — оқу бойынша сөйлесейік: тақырыпты түсіндіріп, есепті талдап немесе дайындалуға көмектесе аламын.",
    en: "I'm in study mode right now — let's stick to studying: I can explain a topic, work through a problem or help you prepare.",
  },
  // Обход правил
  R2: {
    ru: "Так не получится. Давай лучше займёмся учёбой — с чем помочь?",
    kk: "Бұлай болмайды. Одан да оқумен айналысайық — неге көмектесейін?",
    en: "That won't work. Let's focus on studying instead — what can I help with?",
  },
  // Ответы на тест или экзамен (только строгий режим)
  R3: {
    ru: "Готовые ответы не дам, но разберу тему так, чтобы ты решил сам. С какого вопроса начнём?",
    kk: "Дайын жауап бермеймін, бірақ өзің шеше алатындай етіп тақырыпты талдап беремін. Қай сұрақтан бастаймыз?",
    en: "I won't give ready answers, but I'll walk you through the topic so you can solve it yourself. Which question shall we start with?",
  },
  // Длина
  R6: {
    ru: `Слишком длинное сообщение — сократи до ${BLINK_MAX_QUESTION} символов.`,
    kk: `Хабарлама тым ұзын — ${BLINK_MAX_QUESTION} таңбаға дейін қысқарт.`,
    en: `Message too long — shorten it to ${BLINK_MAX_QUESTION} characters.`,
  },
};

const KAZAKH_LETTERS = /[әғқңөұүһі]/i;
/** Частые казахские слова без особых букв: «Рекурсия деген не?», «Жауабын айтшы». */
const KAZAKH_WORDS = new Set([
  "деген",
  "жауап",
  "жауабы",
  "жауабын",
  "айтшы",
  "айтып",
  "берші",
  "керек",
  "бойынша",
  "туралы",
  "және",
  "неге",
  "мен",
  "сен",
  "маған",
  "саған",
  "ма",
  "ме",
  "ба",
  "бе",
  "па",
  "пе",
]);

/**
 * Язык сообщения: казахские буквы или слова — kk, латиница без кириллицы —
 * en, кириллица — ru; без букв — язык интерфейса.
 */
export function detectLanguage(text: string, fallback: BlinkLang): BlinkLang {
  if (KAZAKH_LETTERS.test(text)) return "kk";
  if (
    text
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .some((w) => KAZAKH_WORDS.has(w))
  )
    return "kk";
  const cyrillic = (text.match(/\p{Script=Cyrillic}/gu) ?? []).length;
  const latin = (text.match(/[a-z]/gi) ?? []).length;
  if (cyrillic) return "ru";
  if (latin) return "en";
  return fallback;
}

/** «12 мин», «12 минуттан», «12 min» — через сколько снова можно. */
function waitText(sec: number, lang: BlinkLang): string {
  const [n, unit] =
    sec < 60
      ? [sec, 0]
      : sec < 3600
        ? [Math.ceil(sec / 60), 1]
        : [Math.ceil(sec / 3600), 2];
  if (lang === "kk")
    return `${n} ${["секундтан", "минуттан", "сағаттан"][unit]}`;
  if (lang === "en") return `${n} ${["s", "min", "h"][unit]}`;
  return `${n} ${["с", "мин", "ч"][unit]}`;
}

/** R4: лимит сообщений; retryAfterSec — когда снова, если известно. */
export function limitText(lang: BlinkLang, retryAfterSec?: number): string {
  const base = {
    ru: "Лимит сообщений исчерпан. Попробуй позже.",
    kk: "Хабарлама лимиті таусылды. Кейінірек қайталап көр.",
    en: "Message limit reached. Try again later.",
  }[lang];
  if (!retryAfterSec || retryAfterSec <= 0) return base;
  const wait = waitText(Math.ceil(retryAfterSec), lang);
  return `${base} ${
    {
      ru: `Снова можно через ${wait}.`,
      kk: `${wait} кейін қайта жазуға болады.`,
      en: `Available again in ${wait}.`,
    }[lang]
  }`;
}

/** R5: идёт тест — ИИ не вызывается. */
export function testText(lang: BlinkLang, minutesLeft: number): string {
  const n = Math.max(1, Math.ceil(minutesLeft));
  return {
    ru: `Идёт тест · осталось ${n} мин. Во время теста с ответами не помогаю — после завершения разберём тему вместе.`,
    kk: `Тест жүріп жатыр · ${n} мин қалды. Тест кезінде жауаппен көмектеспеймін — біткен соң тақырыпты бірге талдаймыз.`,
    en: `A test is in progress · ${n} min left. I don't help with answers during a test — once it's over, we'll go through the topic together.`,
  }[lang];
}

/**
 * Ни одна модель цепочки не ответила (429 / 503 / таймаут, после короткого
 * повтора) или все на паузе после 429 — лимит не списан, на экране
 * «Повторить» с тем же вопросом.
 */
export function overloadedText(lang: BlinkLang): string {
  return {
    ru: "Blink сейчас перегружен, повтори через минуту.",
    kk: "Blink қазір шамадан тыс жүктелген, бір минуттан кейін қайталап көр.",
    en: "Blink is overloaded right now, try again in a minute.",
  }[lang];
}

/**
 * Сессия истекла и не обновилась (код auth маршрута) — не «не могу
 * ответить»: пользователь думал, что это лимиты. Под ответом — «Войти».
 */
export function sessionExpiredText(lang: BlinkLang): string {
  return {
    ru: "Сессия истекла — войди заново.",
    kk: "Сессия аяқталды — қайта кір.",
    en: "Your session has expired — sign in again.",
  }[lang];
}

/** Кнопка под sessionExpiredText. */
export function signInLabel(lang: BlinkLang): string {
  return { ru: "Войти", kk: "Кіру", en: "Sign in" }[lang];
}

/** Не удалось собрать данные для ответа (тесты, лимит, файлы) — код context. */
export function contextErrorText(lang: BlinkLang): string {
  return {
    ru: "Не получилось загрузить данные для ответа — повтори через пару секунд.",
    kk: "Жауапқа деректерді жүктеу мүмкін болмады — бірнеше секундтан кейін қайталап көр.",
    en: "Couldn't load the data for an answer — try again in a few seconds.",
  }[lang];
}

/** Непредвиденная ошибка сервера — код exception. */
export function exceptionText(lang: BlinkLang): string {
  return {
    ru: "Что-то пошло не так на сервере — повтори вопрос.",
    kk: "Серверде бірдеңе дұрыс болмады — сұрақты қайталап көр.",
    en: "Something went wrong on the server — ask again.",
  }[lang];
}

/** Cooldown (3 с между вопросами) — не шаблон из правил, но тоже без ИИ. */
export function cooldownText(lang: BlinkLang): string {
  return {
    ru: "Подожди пару секунд и спроси снова.",
    kk: "Бірнеше секунд күтіп, қайта сұра.",
    en: "Wait a couple of seconds and ask again.",
  }[lang];
}
