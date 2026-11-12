/**
 * Пользовательское соглашение (гейт), сворачиваемые разделы настроек и
 * отказ от ника. Запуск: npm test
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseOpenMap } from "../components/settings/collapsible-section";
import { dictionaryOutdated, lazyList, LOCALES, tr } from "../lib/i18n";
import {
  catalogVersion,
  dictionaryFiles,
  dictionaryScript,
  dictionaryUrl,
} from "../lib/i18n/catalog";
import { parseDictionaryFile } from "../lib/i18n/config";
import {
  consentName,
  needsTermsAcceptance,
  TERMS_VERSION,
  termsGateVisible,
} from "../lib/legal/terms";

const root = join(__dirname, "..");
const read = (path: string) => readFileSync(join(root, path), "utf8");
const accepted = { terms_version: TERMS_VERSION, terms_accepted_at: "x" };

describe("соглашение: нужно ли принять", () => {
  it("не принимал (null) — показать", () => {
    assert.equal(
      needsTermsAcceptance({ terms_version: null, terms_accepted_at: null }),
      true,
    );
  });
  it("принята текущая версия — не показывать", () => {
    assert.equal(needsTermsAcceptance(accepted), false);
  });
  it("версия изменилась — показать снова", () => {
    assert.equal(
      needsTermsAcceptance({ terms_version: "2026-01" }, "2026-11"),
      true,
    );
    assert.equal(needsTermsAcceptance(accepted, "2099-01"), true);
  });
  it("база без миграции (ключа нет) и нет статуса (демо, не вошёл) — не показывать", () => {
    assert.equal(needsTermsAcceptance({}), false);
    assert.equal(needsTermsAcceptance(null), false);
    assert.equal(needsTermsAcceptance(undefined), false);
  });
  it("версия — короткая строка, как требует check в базе (1–32)", () => {
    assert.ok(TERMS_VERSION.length >= 1 && TERMS_VERSION.length <= 32);
  });
});

describe("соглашение: ФИО в строке согласия", () => {
  it("студент и преподаватель — из своей записи, админ — из профиля", () => {
    const names = { student: "Сейтказы Данияр", teacher: "Сарсенбаев Б. К.", profile: "Админ Учебной Части" };
    assert.equal(consentName({ role: "student", ...names }), names.student);
    assert.equal(consentName({ role: "teacher", ...names }), names.teacher);
    assert.equal(consentName({ role: "admin", ...names }), names.profile);
  });
  it("записи нет — профиль; ничего нет — пусто (строка без имени)", () => {
    assert.equal(consentName({ role: "student", profile: "Из профиля" }), "Из профиля");
    assert.equal(consentName({ role: "teacher", teacher: "", profile: null }), "");
    assert.equal(consentName({ role: null }), "");
  });
  it("лишние пробелы убираются, длинное ФИО не обрезается", () => {
    const long = "Абдулла-Мухаммед Нурсултанович Жаксыбеков-Тулегенов Ерланұлы";
    assert.equal(consentName({ role: "student", student: `  ${long.replace(/ /g, "   ")} ` }), long);
  });
  it("версия текста поднята: прежняя 2026-11 принятием не считается", () => {
    assert.notEqual(TERMS_VERSION, "2026-11");
    assert.equal(needsTermsAcceptance({ terms_version: "2026-11" }), true);
  });
});

describe("соглашение: где и когда показывать экран", () => {
  const fresh = { terms_version: null, terms_accepted_at: null };
  it("кабинеты всех трёх ролей — да", () => {
    for (const path of [
      "/student",
      "/m/student",
      "/teacher",
      "/m/teacher",
      "/admin",
      "/settings",
      "/students",
      "/m/attend",
    ])
      assert.equal(termsGateVisible(fresh, path), true, path);
  });
  it("вход, лендинг, публичные и служебные страницы — нет", () => {
    for (const path of [
      "/",
      "/kk",
      "/en",
      "/login",
      "/verify/ABC",
      "/auth/mfa",
      "/auth/change-password",
      "/auth/accept",
      "/maintenance",
      "/suspended",
      "/dev",
    ])
      assert.equal(termsGateVisible(fresh, path), false, path);
  });
  it("сначала то, что уже было: 2FA, временный пароль, техработы, приостановка", () => {
    assert.equal(
      termsGateVisible({ ...fresh, mfa_ok: false }, "/admin"),
      false,
    );
    assert.equal(
      termsGateVisible({ ...fresh, must_change_password: true }, "/student"),
      false,
    );
    assert.equal(
      termsGateVisible({ ...fresh, maintenance: true }, "/teacher"),
      false,
    );
    assert.equal(
      termsGateVisible({ ...fresh, suspended: true }, "/teacher"),
      false,
    );
    assert.equal(termsGateVisible({ ...fresh, mfa_ok: true }, "/admin"), true);
  });
  it("разработчику — нет; принятая версия — нет", () => {
    assert.equal(
      termsGateVisible({ ...fresh, developer: true }, "/admin"),
      false,
    );
    assert.equal(termsGateVisible(accepted, "/student"), false);
  });
});

describe("соглашение: тексты", () => {
  const dict = (lang: string) =>
    JSON.parse(read(`lib/i18n/messages/${lang}/common.json`)) as Record<
      string,
      string
    >;
  const terms = (lang: string) =>
    Object.fromEntries(
      Object.entries(dict(lang)).filter(([k]) => k.startsWith("terms.")),
    );
  it("ru, kk, en — одни и те же пункты, без пустых", () => {
    const ru = Object.keys(terms("ru")).sort();
    assert.ok(ru.length > 40);
    for (const lang of ["kk", "en"]) {
      assert.deepEqual(Object.keys(terms(lang)).sort(), ru, lang);
      for (const [k, v] of Object.entries(terms(lang)))
        assert.ok(v.trim(), `${lang} ${k}`);
    }
  });
  it("каждый ключ текста показан в TermsDocument", () => {
    const source = read("components/legal/terms-document.tsx");
    for (const key of Object.keys(terms("ru")).filter((k) =>
      /^terms\.s\d/.test(k),
    ))
      assert.ok(source.includes(`"common.${key}"`), key);
  });
  it("без эмодзи и без обещаний, которых платформа не выполняет", () => {
    for (const lang of ["ru", "kk", "en"])
      for (const [k, v] of Object.entries(terms(lang))) {
        assert.doesNotMatch(v, /\p{Extended_Pictographic}/u, `${lang} ${k}`);
        assert.doesNotMatch(
          v,
          /Face ID|распознаван|серверы в Казахстане|100 ?%/i,
          `${lang} ${k}`,
        );
      }
  });
  it("бренд — один раз, в п. 1 с определением; дальше Платформа, Учреждение, Пользователь", () => {
    const defined = {
      ru: ["Blvck.App (далее — Платформа)", "(далее — Учреждение)", "(далее — Пользователь)"],
      kk: ["Blvck.App (бұдан әрі — Платформа)", "(бұдан әрі — Оқу орны)", "(бұдан әрі — Пайдаланушы)"],
      en: ["Blvck.App (the Platform)", "(the Institution)", "(the User)"],
    } as const;
    for (const lang of ["ru", "kk", "en"] as const) {
      const all = terms(lang);
      const text = Object.entries(all)
        .filter(([k]) => /^terms\.(intro|s\d)/.test(k))
        .map(([, v]) => v)
        .join("\n");
      assert.equal(text.split("Blvck.App").length - 1, 1, `${lang}: Blvck.App`);
      const s1 = all["terms.s1_1"] + all["terms.s1_2"] + all["terms.s1_3"];
      for (const phrase of defined[lang])
        assert.ok(s1.includes(phrase), `${lang}: ${phrase}`);
      // Определённые слова — с большой буквы; старое «платформа» строчными — нет
      assert.doesNotMatch(text, /(^|[^А-Яа-яЁё])платформ/u, lang);
      assert.doesNotMatch(text, /\bplatform\b/, lang);
    }
  });
  it("строка согласия: с ФИО и без, без гендерных форм в kk и en", () => {
    for (const lang of ["ru", "kk", "en"] as const) {
      const all = terms(lang);
      assert.match(all["terms.consent"], /\{name\}/, lang);
      assert.doesNotMatch(all["terms.consent_no_name"], /\{name\}/, lang);
      for (const key of ["terms.consent", "terms.consent_no_name"])
        assert.match(all[key], /Платформ|Platform/, `${lang} ${key}`);
    }
    assert.match(terms("ru")["terms.consent"], /^Я, \{name\}, ознакомился\(-ась\)/);
    assert.doesNotMatch(terms("en")["terms.consent"], /\b(he|she|his|her)\b/i);
    assert.match(terms("kk")["terms.consent"], /^Мен, \{name\},/);
  });
  it("почта поддержки — из кода (CONTACTS), не вписана в словарь", () => {
    for (const lang of ["ru", "kk", "en"]) {
      assert.match(terms(lang)["terms.s8_2"], /\{email\}/);
      assert.doesNotMatch(JSON.stringify(terms(lang)), /@gmail|@blk/);
    }
  });
});

/**
 * Что браузер получает на самом деле: скрипт словаря набора роли (тот же,
 * что отдаёт app/i18n/[file]/route.ts) выполняется в «окне», и tr() читает
 * из него — как на странице. Так проверяется не JSON, а доставка текста.
 */
describe("словарь в браузере: настройки и соглашение", () => {
  /** Ключи tr("…") файла: экраны «Помощь», строка и окно соглашения, экран входа. */
  const keysOf = (path: string) =>
    [...read(path).matchAll(/\btr\(\s*"([^"]+)"/g)].map((m) => m[1]);
  const FILES = [
    "components/legal/terms-document.tsx",
    "components/legal/terms-entry.tsx",
    "components/legal/terms-gate.tsx",
    "components/legal/terms-consent.tsx",
    "components/settings/help-rows.tsx",
    "components/settings/cabinet-settings.tsx",
    "components/support/report-problem.tsx",
  ];
  const keys = [...new Set(FILES.flatMap(keysOf))].filter((k) =>
    k.startsWith("common."),
  );

  /** Страница с одним скриптом словаря; tr() — как в браузере. */
  function inBrowser<T>(scripts: string[], run: () => T): T {
    const g = globalThis as { window?: unknown; self?: unknown };
    const saved = { window: g.window, self: g.self };
    const win: Record<string, unknown> = {};
    g.window = win;
    g.self = win;
    try {
      for (const script of scripts) new Function("self", script)(win);
      return run();
    } finally {
      g.window = saved.window;
      g.self = saved.self;
    }
  }

  it("ключи собраны из компонентов", () => {
    assert.ok(keys.includes("common.terms.title"));
    assert.ok(keys.includes("common.terms.accept"));
    assert.ok(keys.includes("common.cabinet_settings.pomosch"));
    assert.ok(keys.some((k) => /^common\.terms\.s\d+_title$/.test(k)));
  });

  for (const lang of LOCALES)
    for (const bundle of ["student", "teacher", "admin", "base"] as const)
      it(`${lang}-${bundle}: заголовки, пункты и подписи — не пустые`, () => {
        const file = dictionaryUrl(lang, bundle).slice("/i18n/".length);
        const script = dictionaryScript(file);
        assert.ok(script, file);
        const empty = inBrowser([script], () =>
          keys.filter((k) => {
            // Вне продакшена пропавший ключ виден как сам ключ
            const text = tr(k);
            return !text.trim() || text === k;
          }),
        );
        assert.deepEqual(empty, [], `${lang}-${bundle}`);
      });

  it("у всех файлов сборки одна версия, чужая версия — не отдаётся", () => {
    const version = catalogVersion();
    for (const { file } of dictionaryFiles())
      assert.equal(parseDictionaryFile(file)?.version, version, file);
    const stale = dictionaryUrl("ru", "student")
      .slice("/i18n/".length)
      .replace(version, "0".repeat(12));
    assert.equal(dictionaryScript(stale), null);
  });

  it("набор другой версии не смешивается, страница помечается для перезагрузки", () => {
    const own = dictionaryScript(
      dictionaryUrl("ru", "base").slice("/i18n/".length),
    ) as string;
    const other = own.replace(
      `"version":"${catalogVersion()}"`,
      `"version":"${"f".repeat(12)}"`,
    );
    inBrowser([own, other], () => {
      const page = (globalThis as { window?: Window }).window?.__blkI18n;
      assert.equal(page?.mixed, true);
      assert.deepEqual(page?.bundles, ["base"]);
      assert.equal(dictionaryOutdated(page, catalogVersion()), true);
    });
  });

  it("словарь не от этого кода — перезагрузить; свой — нет; вне сборки — нет", () => {
    const v = catalogVersion();
    assert.equal(dictionaryOutdated({ version: v }, v), false);
    assert.equal(dictionaryOutdated({ version: "000000000000" }, v), true);
    assert.equal(dictionaryOutdated(undefined, v), false);
    assert.equal(dictionaryOutdated({ version: "000000000000" }, ""), false);
  });

  it("таблица текстов, собранная до догрузки набора, пересобирается", () => {
    const login = dictionaryScript(
      dictionaryUrl("ru", "login").slice("/i18n/".length),
    ) as string;
    const student = dictionaryScript(
      dictionaryUrl("ru", "student").slice("/i18n/".length),
    ) as string;
    const TABLE = lazyList(() => [tr("common.terms.title")]);
    inBrowser([login], () => {
      assert.notEqual(TABLE[0], "Пользовательское соглашение");
      new Function("self", student)((globalThis as { window?: unknown }).window);
      assert.equal(TABLE[0], "Пользовательское соглашение");
    });
  });
});

describe("сворачиваемые разделы: сохранённое состояние", () => {
  it("пусто, мусор и не-объект — как ничего не сохранено", () => {
    assert.deepEqual(parseOpenMap(null), {});
    assert.deepEqual(parseOpenMap("not json"), {});
    assert.deepEqual(parseOpenMap("[true]"), {});
    assert.deepEqual(parseOpenMap("42"), {});
  });
  it("берутся только булевы значения", () => {
    assert.deepEqual(
      parseOpenMap('{"cabinet.language":true,"x":"yes","mobile.about":false}'),
      { "cabinet.language": true, "mobile.about": false },
    );
  });
  it("все три роли собирают разделы через общий компонент", () => {
    for (const file of [
      "components/settings/cabinet-settings.tsx",
      "components/settings/settings-view.tsx",
      "components/student-mobile/settings-screen.tsx",
    ]) {
      const source = read(file);
      assert.ok(
        /SettingsCard|CollapsibleSection/.test(source),
        `${file}: нет общего раздела`,
      );
    }
    // В админке не осталось карточек без ключа раздела (id)
    const admin = read("components/settings/settings-view.tsx");
    const cards = admin.match(/<Card\b/g)?.length ?? 0;
    const ids = admin.match(/id="admin\.[a-z]+"/g)?.length ?? 0;
    assert.equal(ids, cards);
  });
});

describe("ник убран: везде ФИО", () => {
  const walk = (dir: string): string[] =>
    readdirSync(join(root, dir), { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(`${dir}/${e.name}`)
        : /\.tsx?$/.test(e.name)
          ? [`${dir}/${e.name}`]
          : [],
    );
  it("интерфейс и клиентские запросы не читают и не пишут ник", () => {
    for (const file of [
      ...walk("components"),
      ...walk("app"),
      ...walk("lib"),
    ]) {
      const source = read(file);
      const uses = source
        .split("\n")
        .filter((line) => /nickname/i.test(line))
        // Ник в базе не меняется: RPC получает null
        .filter((line) => !/p_nickname: null/.test(line))
        // Комментарии о том, что ник убран
        .filter((line) => !/^\s*(\/\/|\*)/.test(line));
      assert.deepEqual(uses, [], file);
    }
  });
  it("в словарях нет подписей ника", () => {
    for (const lang of ["ru", "kk", "en"])
      for (const section of ["common", "student", "errors"]) {
        const keys = Object.keys(
          JSON.parse(read(`lib/i18n/messages/${lang}/${section}.json`)),
        );
        assert.deepEqual(
          keys.filter((k) => /(^|[._])nik($|_)|_nik\b|nickname/.test(k)),
          [],
          `${lang}/${section}`,
        );
      }
  });
});
