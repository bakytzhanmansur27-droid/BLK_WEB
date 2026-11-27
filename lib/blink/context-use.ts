import { continuationTopic, isContinuation } from "./continuation";

/**
 * Какие источники контекста нужны вопросу. Пилот 27.11: на «Да составь план»
 * (продолжение реферата про Халка) модель взяла «Философию» из «Данных
 * студента» и списка дисциплин. Теперь данные платформы и дисциплины уходят в
 * модель, только когда разговор про них: пары, оценки, дедлайны, задания,
 * посещаемость, тесты, модули, подготовка, «мои предметы» или название своей
 * дисциплины. Модуль общий для браузера и сервера.
 */

/** Основы слов о своих учебных данных (ru / kk / en). */
const DATA =
  /(^|[^\p{L}])(пар[аыуе]?|парам|парах|расписан|заняти|урок|лекци|семинар|оценк|балл|gpa|гпа|рк ?[12]|рк|рубежн|экзамен|сесси|итог|ведомост|дедлайн|срок|сдат|сдач|задани|домашк|посещ|пропуск|пропустил|опозд|тест|модул|материал|предмет|дисциплин|преподавател|аудитори|кабинет|завтра|сегодня|послезавтра|недел|понедельн|вторник|сред[ау]|четверг|пятниц|суббот|подготов|готовит|учёб|учеб|горит|сабақ|сабак|кесте|баға|бага|емтихан|тапсырма|мерзім|ертең|бүгін|апта|дайында|пән|қатыс|оқытушы|мұғалім|class|lesson|schedule|timetable|grade|score|exam|deadline|due|assignment|homework|attendance|absen|quiz|module|subject|course|teacher|tomorrow|today|week|prepar)/iu;

/** «Эти предметы», «по ним», «они» — про то, что Blink только что показал. */
const REFERS = /(^|[^\p{L}])(эт(и|их|им|ой|а|у|от)|они|по ним|их|осы|олар|these|them|those)([^\p{L}]|$)/iu;

const lower = (s: string) => s.toLowerCase().replace(/ё/g, "е");

/** Вопрос про свою дисциплину по названию («что у меня по философии»). */
function mentionsSubject(text: string, subjects: string[]): boolean {
  const t = lower(text);
  return subjects.some((s) => {
    const stem = lower(s.trim()).split(/\s+/)[0]?.slice(0, 6) ?? "";
    return stem.length >= 4 && t.includes(stem);
  });
}

type Turn = { role: "user" | "assistant"; text: string };

/**
 * Нужны ли вопросу «Данные студента» («Данные преподавателя») и список
 * дисциплин. Продолжение («да», «ещё») и «эти предметы» — по теме прошлых
 * сообщений и по тому, что Blink показал карточкой («Показал: …»).
 */
export function needsPlatformData(
  question: string,
  history: Turn[],
  subjects: string[],
  shown: string[] = [],
): boolean {
  const about = (text: string) =>
    DATA.test(text) || mentionsSubject(text, subjects);
  if (about(question)) return true;
  const lastAnswer = [...history].reverse().find((t) => t.role === "assistant");
  const showedCard = !!shown.length || !!lastAnswer?.text.startsWith("Показал");
  if (REFERS.test(question) && showedCard) return true;
  if (isContinuation(question))
    return (
      continuationTopic(question, history).slice(-1).some(about) ||
      (showedCard && !!lastAnswer?.text.startsWith("Показал"))
    );
  return false;
}
