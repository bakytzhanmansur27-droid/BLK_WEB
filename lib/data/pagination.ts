/**
 * Постраничное чтение списков. PostgREST отдаёт не больше 1000 строк на
 * ответ, и .limit() этот потолок не поднимает: длинные списки — страницами на
 * сервере (.range + count), выгрузки — пакетами (readAllPages), суммы — в базе.
 */

export const PAGE_SIZE_DEFAULT = 50;
/** Предел страницы маршрутов /api/*: больше — 400. */
export const PAGE_SIZE_MAX = 200;
/** Пакет выгрузки (= max_rows PostgREST в Supabase). */
export const READ_BATCH = 1000;
/** Поиск в списках — не длиннее. */
export const SEARCH_MAX = 100;

const PAGE_NUMBER = /^[1-9]\d{0,6}$/;

export type PageRequest = { page: number; pageSize: number };
export type Page<T> = PageRequest & { rows: T[]; total: number };

type Queried = PromiseLike<{
  data: unknown;
  error: unknown;
  count?: number | null;
}>;

/** Запрос отменён по statement_timeout: база на миг перегружена. */
const STATEMENT_TIMEOUT = "57014";

/**
 * Чтение: один повтор, если запрос упёрся в statement_timeout. Иначе одна
 * такая таблица снимка закрывает весь кабинет экраном ошибки. Другие ошибки
 * не повторяются; запись сюда не передавать.
 */
export async function retryStatementTimeout<
  R extends { error: { code?: string } | null },
>(read: () => PromiseLike<R>): Promise<R> {
  const first = await read();
  return first.error?.code === STATEMENT_TIMEOUT ? read() : first;
}

/** page и pageSize из адреса; не целые, меньше 1 или больше предела — null. */
export function parsePage(params: URLSearchParams): PageRequest | null {
  const page = params.get("page") ?? "1";
  const pageSize = params.get("pageSize") ?? String(PAGE_SIZE_DEFAULT);
  if (!PAGE_NUMBER.test(page) || !PAGE_NUMBER.test(pageSize)) return null;
  const size = Number(pageSize);
  return size > PAGE_SIZE_MAX ? null : { page: Number(page), pageSize: size };
}

/** Строки страницы для .range(from, to). */
export const pageRange = ({ page, pageSize }: PageRequest) => ({
  from: (page - 1) * pageSize,
  to: page * pageSize - 1,
});

/**
 * Страница с общим числом строк. read строит запрос заново на каждый вызов
 * (с count: "exact"). Страница за концом списка (PGRST103: чек проверили, и
 * последняя опустела) — отдаётся последняя непустая, в ответе её номер.
 */
export async function fetchPage<T>(
  read: (from: number, to: number) => Queried,
  request: PageRequest,
): Promise<Page<T>> {
  const load = (page: number) => {
    const { from, to } = pageRange({ ...request, page });
    return read(from, to);
  };
  const done = (page: number, r: Awaited<Queried>): Page<T> => {
    if (r.error) throw r.error;
    const rows = (r.data ?? []) as T[];
    return {
      rows,
      total: r.count ?? rows.length,
      page,
      pageSize: request.pageSize,
    };
  };
  const first = await load(request.page);
  if ((first.error as { code?: string } | null)?.code !== "PGRST103")
    return done(request.page, first);
  const head = done(1, await load(1));
  const last = Math.max(1, Math.ceil(head.total / request.pageSize));
  return last === 1 ? head : done(last, await load(last));
}

/**
 * Все строки запроса пакетами по READ_BATCH. Порядок в read — обязательно
 * однозначный (с id), иначе строки на границе пакетов теряются и задваиваются.
 * Конец — пустой пакет: сервер мог отдать меньше пакета (свой max_rows).
 */
export async function readAllPages<T>(
  read: (from: number, to: number) => Queried,
): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await read(out.length, out.length + READ_BATCH - 1);
    if (error) throw error;
    const rows = (data ?? []) as T[];
    if (!rows.length) return out;
    out.push(...rows);
  }
}

/**
 * Значение .or(): «содержит текст» в любой из колонок. Символы шаблона
 * (% _ *) и синтаксиса PostgREST (запятая, скобки, кавычки) в тексте
 * пользователя — буквально.
 */
export function containsFilter(columns: string[], text: string) {
  const pattern = text.replace(/\*/g, " ").replace(/[\\%_]/g, "\\$&");
  const quoted = `*${pattern}*`.replace(/[\\"]/g, "\\$&");
  return columns.map((c) => `${c}.ilike."${quoted}"`).join(",");
}

/** Страница готового массива (демо): за концом — последняя, как на сервере. */
export function pageOf<T>(rows: T[], request: PageRequest): Page<T> {
  const last = Math.max(1, Math.ceil(rows.length / request.pageSize));
  const page = Math.min(request.page, last);
  const { from, to } = pageRange({ ...request, page });
  return {
    rows: rows.slice(from, to + 1),
    total: rows.length,
    page,
    pageSize: request.pageSize,
  };
}

/** Номера страниц для футера: «1 … 4 5 6 … 30»; null — разрыв. */
export function pageNumbers(page: number, totalPages: number) {
  const out: (number | null)[] = [];
  for (let n = 1; n <= totalPages; n++) {
    if (n === 1 || n === totalPages || Math.abs(n - page) <= 1) out.push(n);
    else if (out.at(-1) !== null) out.push(null);
  }
  return out;
}

/** Числа футера таблицы по странице ответа. */
export const pageSpan = ({ rows, total, page, pageSize }: Page<unknown>) => ({
  totalPages: Math.max(1, Math.ceil(total / pageSize)),
  rangeStart: (page - 1) * pageSize + 1,
  rangeEnd: (page - 1) * pageSize + rows.length,
});
