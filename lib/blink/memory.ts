/**
 * Память Blink: устойчивые учебные факты, которые пользователь сам рассказал
 * в чате (миграция 20261126120000_blink_memory). Общее для браузера и
 * сервера: категории, лимиты, фильтр личных данных, команды «запомни» /
 * «забудь». Извлечение и запись — lib/blink/memory-server.ts, экран —
 * components/blink/memory-panel.tsx, клиент — memory-client.ts.
 */

export const MEMORY_CATEGORIES = [
  "goal",
  "weak_subject",
  "strong_subject",
  "learning_style",
  "answer_format",
  "language",
  "plan",
  "other",
] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];

export type MemoryFact = {
  id: string;
  fact: string;
  category: MemoryCategory;
  /** ISO */
  updatedAt: string;
};

/** = blink_memory_max() в базе: лишние вытесняет триггер blink_memory_trim. */
export const MEMORY_MAX = 40;
/** = check blink_memory_fact_length. */
export const MEMORY_FACT_MAX = 200;
/** Сколько операций с памятью примем из одного обмена. */
export const MEMORY_MAX_OPS = 5;

export const isMemoryCategory = (v: unknown): v is MemoryCategory =>
  typeof v === "string" && (MEMORY_CATEGORIES as readonly string[]).includes(v);

/**
 * 9+ цифр подряд, между ними — до двух символов из пробела, точки, дефиса и
 * скобок: ИИН, телефон, карта, номер документа. Как check blink_memory_no_pii;
 * дата и учебный год (8 цифр) проходят.
 */
const LONG_NUMBER = /(\d[\s().-]{0,2}){9,}/;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
/** Короткий телефон с кодом страны: «+7 701…» без 9 цифр подряд тоже не нужен. */
const PHONE_START = /(^|\s)\+\d/;
const URL = /https?:\/\/|www\./i;

/**
 * Темы, которые не храним никогда, даже если модель решила запомнить:
 * документы и коды, пароли, деньги, здоровье, семья и отношения, религия,
 * политика, адрес. Корни — ru / kk / en.
 */
const SENSITIVE = [
  // документы, коды, пароли, карты (JS \b не видит кириллицу — без него)
  /иин|жсн|паспорт|удостоверени|куәлік|снилс|pin.?код|пин.?код|cvv|cvc|парол|құпия.?сөз|password|номер карты|карт[аыу] \d|kaspi|каспи|iban|банковск/i,
  // контакты и адрес («адресация», «приложение для телефона» — учёба)
  /номер телефона|мой телефон|телефон:? ?\+|whatsapp|ватсап|телеграм|мой адрес|домашний адрес|мекенжайым|живу (на|в|по) |улица|көшесі|квартир|пәтер|my address|phone number/i,
  // здоровье
  /болез|болен|болею|диагноз|лекарств|таблетк|депресс|психиатр|беремен|инвалид|аллерг|ауырам|ауруым|дәрі|жүкті|illness|diagnos|pregnan|medicat|disabilit/i,
  // семья и отношения
  /девушк|парень|парня|бойфренд|отношени[яй] с|влюб|развод|(^|[\s,.])(муж|мужа|мужем|жена|жену|женой)([\s,.!?]|$)|свадьб|родител|мама|мамы|маме|папа|папы|отец|отца|семья|семьи|семье|ата.?ана|анам|әкем|жігіт|қызым|үйлен|ажыраса|boyfriend|girlfriend|husband|wife|divorce|my parents|my family/i,
  // религия и политика
  /религ|ислам|мусульм|христиан|православ|намаз|мечет|церк|молюсь|мешіт|religio|church|mosque|политик|парти[яиюей]|выборы|выборах|выборов|президент|митинг|саясат|politic|election/i,
  // деньги («кредиты» дисциплин и академический долг — учёба)
  /зарплат|ипотек|займ|микрокредит|деньг|жалақы|несие|ақша|salary|mortgage|money/i,
  // ответы на тесты
  /ответ[ыа]? (на|к|для) тест|правильн(ый|ые) ответ|ключ[и]? (к|от) тест|тест(ке|тің)? жауаб|test answers?/i,
];

/**
 * Можно ли запомнить факт: null — можно, иначе причина. Двойная защита: то
 * же запрещает промпт извлечения (memory-server.ts), а длинные числа и email —
 * ещё и база (check blink_memory_no_pii).
 */
export function memoryFactError(fact: string): string | null {
  const text = fact.replace(/\s+/g, " ").trim();
  if (!text) return "empty";
  if (text.length > MEMORY_FACT_MAX) return "too_long";
  if (LONG_NUMBER.test(text) || PHONE_START.test(text)) return "number";
  if (EMAIL.test(text)) return "email";
  if (URL.test(text)) return "url";
  if (SENSITIVE.some((re) => re.test(text))) return "sensitive";
  return null;
}

/** Факт для записи: один пробел, без кавычек по краям, не длиннее предела. */
export const cleanFact = (fact: string) =>
  fact
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^["«„']+|["»“']+$/g, "")
    .trim()
    .slice(0, MEMORY_FACT_MAX);

/**
 * Команда памяти в начале сообщения: «запомни …», «забудь …», «есте сақта»,
 * «ұмыт», remember / forget. Такие сообщения — сразу в ИИ (локальный движок
 * увидел бы в «запомни, что по оценкам…» вопрос об оценках).
 */
const MEMORY_COMMAND =
  /^\s*(пожалуйста,?\s+)?(запомни|забудь|не запоминай|удали из памяти|есіңде сақта|есте сақта|есіңе сақта|ұмыт|жадыңнан өшір|remember|forget|don'?t remember)/i;

export const isMemoryCommand = (question: string) =>
  MEMORY_COMMAND.test(question);
