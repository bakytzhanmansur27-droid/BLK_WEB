/**
 * Постраничное чтение (lib/data/pagination.ts): страница не больше pageSize,
 * count, 1500+ строк доходят до конца, потолок сервера ничего не обрезает,
 * фильтры из адреса и экранирование поиска.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCertificateFilter } from "../lib/certificates/list";
import {
  containsFilter,
  fetchPage,
  pageNumbers,
  pageOf,
  pageRange,
  pageSpan,
  PAGE_SIZE_DEFAULT,
  PAGE_SIZE_MAX,
  parsePage,
  readAllPages,
  retryStatementTimeout,
} from "../lib/data/pagination";
import {
  listUrl,
  matchesStudent,
  parsePlanFilter,
  parseReceiptFilter,
} from "../lib/data/payments-list";

const rows = Array.from({ length: 1523 }, (_, i) => ({ id: i }));

/** Таблица как у PostgREST: потолок строк, count, за концом — PGRST103. */
const table =
  (list: { id: number }[], maxRows = 1000) =>
  async (from: number, to: number) => {
    if (from > 0 && from >= list.length)
      return { data: null, error: { code: "PGRST103" }, count: null };
    return {
      data: list.slice(from, Math.min(to + 1, from + maxRows)),
      error: null,
      count: list.length,
    };
  };

describe("parsePage", () => {
  const parse = (query: string) => parsePage(new URLSearchParams(query));

  it("по умолчанию — первая страница на 50 строк", () => {
    assert.deepEqual(parse(""), { page: 1, pageSize: PAGE_SIZE_DEFAULT });
    assert.equal(PAGE_SIZE_DEFAULT, 50);
  });

  it("предел страницы — 200", () => {
    assert.equal(PAGE_SIZE_MAX, 200);
    assert.deepEqual(parse("page=2&pageSize=200"), { page: 2, pageSize: 200 });
    assert.equal(parse("pageSize=201"), null);
  });

  for (const bad of [
    "page=0",
    "page=-1",
    "page=1.5",
    "page=abc",
    "page=",
    "pageSize=0",
    "pageSize=-5",
    "pageSize=1e2",
    "page=99999999999",
  ])
    it(`«${bad}» — отказ`, () => assert.equal(parse(bad), null));
});

describe("retryStatementTimeout", () => {
  const reader = (...answers: { error: { code?: string } | null }[]) => {
    const seen = { calls: 0 };
    const read = async () => answers[seen.calls++];
    return { seen, read };
  };

  it("statement_timeout — один повтор", async () => {
    const { seen, read } = reader({ error: { code: "57014" } }, { error: null });
    assert.equal((await retryStatementTimeout(read)).error, null);
    assert.equal(seen.calls, 2);
  });

  it("второй раз — ошибка наружу, третьего запроса нет", async () => {
    const failed = { error: { code: "57014" } };
    const { seen, read } = reader(failed, failed, { error: null });
    assert.equal((await retryStatementTimeout(read)).error?.code, "57014");
    assert.equal(seen.calls, 2);
  });

  it("другая ошибка и успех не повторяются", async () => {
    for (const answer of [{ error: { code: "42501" } }, { error: null }]) {
      const { seen, read } = reader(answer, { error: null });
      await retryStatementTimeout(read);
      assert.equal(seen.calls, 1);
    }
  });
});

describe("fetchPage", () => {
  const request = { page: 1, pageSize: 50 };

  it("страница не больше pageSize, count — всего строк", async () => {
    const page = await fetchPage(table(rows), request);
    assert.equal(page.rows.length, 50);
    assert.equal(page.total, 1523);
  });

  it("1500+ строк: страницы доходят до конца без дублей и пропусков", async () => {
    const seen: number[] = [];
    for (let n = 1; ; n++) {
      const page = await fetchPage<{ id: number }>(table(rows), {
        page: n,
        pageSize: 200,
      });
      assert.ok(page.rows.length <= 200);
      seen.push(...page.rows.map((r) => r.id));
      if (n >= pageSpan(page).totalPages) break;
    }
    assert.deepEqual(
      seen,
      rows.map((r) => r.id),
    );
  });

  it("страница за концом — последняя непустая, с её номером", async () => {
    const page = await fetchPage<{ id: number }>(table(rows), {
      page: 99,
      pageSize: 50,
    });
    assert.equal(page.page, 31);
    assert.equal(page.rows.length, 23);
    assert.equal(page.rows.at(-1)?.id, 1522);
  });

  it("список опустел — первая страница без строк", async () => {
    let calls = 0;
    const page = await fetchPage(
      async () =>
        calls++
          ? { data: [], error: null, count: 0 }
          : { data: null, error: { code: "PGRST103" }, count: null },
      { page: 3, pageSize: 50 },
    );
    assert.deepEqual([page.page, page.total, page.rows.length], [1, 0, 0]);
  });

  it("другая ошибка базы — наружу", async () => {
    await assert.rejects(
      fetchPage(
        async () => ({ data: null, error: { code: "42501" }, count: null }),
        request,
      ),
      (e: { code: string }) => e.code === "42501",
    );
  });
});

describe("readAllPages", () => {
  /** Без count: за концом PostgREST отдаёт пустой список, а не PGRST103. */
  const batches = (list: { id: number }[], maxRows = 1000) => {
    const read = table(list, maxRows);
    return (from: number, to: number) =>
      read(from, to).then((r) => (r.error ? { data: [], error: null } : r));
  };

  it("все 1500+ строк, пакетами по 1000", async () => {
    const spans: number[] = [];
    const read = batches(rows);
    const all = await readAllPages<{ id: number }>((from, to) => {
      spans.push(to - from + 1);
      return read(from, to);
    });
    assert.equal(all.length, 1523);
    assert.equal(new Set(all.map((r) => r.id)).size, 1523);
    assert.ok(spans.every((n) => n === 1000));
  });

  it("сервер отдаёт меньше пакета (max_rows 300) — ничего не теряется", async () => {
    const all = await readAllPages<{ id: number }>(batches(rows, 300));
    assert.equal(all.length, 1523);
  });

  it("ровно на границе пакета — без лишних строк", async () => {
    const all = await readAllPages<{ id: number }>(
      batches(rows.slice(0, 1000)),
    );
    assert.equal(all.length, 1000);
  });

  it("ошибка пакета — наружу, а не обрезанный список", async () => {
    let n = 0;
    await assert.rejects(
      readAllPages(async () =>
        n++
          ? { data: null, error: new Error("сбой") }
          : { data: [{ id: 1 }], error: null },
      ),
      /сбой/,
    );
  });
});

describe("страницы в интерфейсе", () => {
  it("pageRange — границы .range()", () => {
    assert.deepEqual(pageRange({ page: 1, pageSize: 50 }), { from: 0, to: 49 });
    assert.deepEqual(pageRange({ page: 3, pageSize: 50 }), {
      from: 100,
      to: 149,
    });
  });

  it("pageOf (демо) ведёт себя как сервер", () => {
    const page = pageOf(rows, { page: 99, pageSize: 50 });
    assert.deepEqual([page.page, page.rows.length], [31, 23]);
    assert.deepEqual(pageOf([], { page: 2, pageSize: 50 }).page, 1);
  });

  it("pageSpan — футер таблицы", () => {
    assert.deepEqual(
      pageSpan({
        rows: rows.slice(0, 23),
        total: 1523,
        page: 31,
        pageSize: 50,
      }),
      { totalPages: 31, rangeStart: 1501, rangeEnd: 1523 },
    );
  });

  it("pageNumbers сворачивает длинный список", () => {
    assert.deepEqual(pageNumbers(1, 1), [1]);
    assert.deepEqual(pageNumbers(2, 3), [1, 2, 3]);
    assert.deepEqual(pageNumbers(15, 30), [1, null, 14, 15, 16, null, 30]);
    assert.deepEqual(pageNumbers(1, 30), [1, 2, null, 30]);
    assert.deepEqual(pageNumbers(30, 30), [1, null, 29, 30]);
  });
});

describe("поиск и фильтры из адреса", () => {
  it("containsFilter: текст пользователя — буквально", () => {
    assert.equal(
      containsFilter(["full_name", "id"], "Иван"),
      'full_name.ilike."*Иван*",id.ilike."*Иван*"',
    );
    assert.equal(
      containsFilter(["id"], '100%_a"b,c)'),
      'id.ilike."*100\\\\%\\\\_a\\"b,c)*"',
    );
    assert.equal(containsFilter(["id"], "a*b"), 'id.ilike."*a b*"');
  });

  it("matchesStudent — подстрока ФИО или ID, без учёта регистра", () => {
    assert.ok(matchesStudent("", "Иванов", "ST-1"));
    assert.ok(matchesStudent("ива", "Иванов", "ST-1"));
    assert.ok(matchesStudent(" st-1 ", "Иванов", "ST-1"));
    assert.ok(!matchesStudent("%", "Иванов", "ST-1"));
  });

  it("parsePlanFilter", () => {
    const parse = (q: string) => parsePlanFilter(new URLSearchParams(q));
    assert.deepEqual(parse("year=2026&q=+Иван+&group=CS-1&show=debt"), {
      year: 2026,
      query: "Иван",
      group: "CS-1",
      show: "debt",
    });
    assert.equal(parse(""), null);
    assert.equal(parse("year=1999"), null);
    assert.equal(parse("year=2026&show=evil"), null);
    assert.equal(parse(`year=2026&q=${"я".repeat(101)}`), null);
  });

  it("parseReceiptFilter и parseCertificateFilter", () => {
    const params = (q: string) => new URLSearchParams(q);
    assert.deepEqual(parseReceiptFilter(params("group=A")), {
      query: "",
      group: "A",
    });
    assert.equal(parseReceiptFilter(params(`q=${"я".repeat(101)}`)), null);
    assert.deepEqual(
      parseCertificateFilter(params("status=revoked&year=2026")),
      {
        query: "",
        status: "revoked",
        group: null,
        year: 2026,
      },
    );
    assert.equal(parseCertificateFilter(params("status=evil")), null);
    assert.equal(parseCertificateFilter(params("year=abc")), null);
  });

  it("listUrl: пустые значения не передаются, текст — экранирован", () => {
    assert.equal(
      listUrl("/api/x", { query: "a&b", group: null, year: 2026, page: 1 }),
      "/api/x?q=a%26b&year=2026&page=1",
    );
  });
});
