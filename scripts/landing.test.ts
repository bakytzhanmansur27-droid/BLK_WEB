/**
 * Лендинг: честные тексты (без обещаний, которых нет в продукте), тексты не
 * уходят в браузерные словари, ролик — одна константа.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  LANDING_INSTAGRAM_URL,
  LANDING_SHOW_WHATSAPP,
  LANDING_VIDEO_URL,
} from "../components/landing/config";
import { CONTACTS } from "../lib/contacts";
import { bundleMessages } from "../lib/i18n/catalog";
import { BUNDLES, LOCALES } from "../lib/i18n/config";
import { landingLang } from "../lib/supabase/home";

const dictionary = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(
      join(__dirname, "..", "lib", "i18n", "messages", lang, "landing.json"),
      "utf8",
    ),
  );

/** Чего в продукте нет: распознавания лица, отзывов, цен, счётчиков. */
const BANNED = [
  /face\s*id/i,
  /распознав/i,
  /сканирован\w* лица/i,
  /отметить друга/i,
  /бет(ті)? тану/i,
  /facial|face recognition/i,
  /отзыв/i,
  /\breview(s)? from\b/i,
  /₸\s*\/\s*(мес|month)/i,
  /\d+\s*%\s*(эффективн|efficien)/i,
  /(тысяч|млн|thousands of)\s+(студент|пользовател|students|users)/i,
  // Сравнения с другими системами нечем подтвердить
  /чего нет у других/i,
  /басқаларда жоқ/i,
  /what others don/i,
  /конкурент|в отличие от|competitor|unlike other/i,
  // Запуск автотестов ручной: без обещаний про каждое обновление
  /перед каждым обновлением/i,
  /әр жаңарту алдында/i,
  /before every update/i,
];

describe("тексты лендинга", () => {
  for (const lang of LOCALES)
    it(`${lang}: нет запрещённых обещаний`, () => {
      for (const [key, text] of Object.entries(dictionary(lang)))
        for (const banned of BANNED)
          assert.ok(!banned.test(text), `${key}: ${text}`);
    });

  it("серверы в Казахстане — только «планируется»", () => {
    const ru = dictionary("ru");
    assert.match(ru["security.kz_text"], /в планах/);
    assert.equal(ru["security.planned"], "Планируется");
    for (const [key, text] of Object.entries(ru))
      if (/Казахстан/.test(text) && /сервер/i.test(text))
        assert.match(key, /^security\.kz_/, `${key}: ${text}`);
  });
});

describe("акцент в заголовках", () => {
  it("*.title_accent — одно слово, ровно как в заголовке", () => {
    for (const lang of LOCALES) {
      const dict = dictionary(lang);
      const keys = Object.keys(dict).filter((k) => k.endsWith(".title_accent"));
      assert.ok(keys.length >= 9, `${lang}: ${keys.length}`);
      for (const key of keys) {
        const word = dict[key];
        const title = dict[key.replace(/_accent$/, "")];
        assert.ok(word && !/\s/.test(word), `${lang} ${key}: «${word}»`);
        assert.ok(
          title?.includes(word),
          `${lang} ${key}: «${word}» / «${title}»`,
        );
      }
    }
  });
});

describe("блок основателя", () => {
  it("только утверждённые строки: роль, ТарГУ, абзац, свидетельство", () => {
    for (const lang of LOCALES) {
      const keys = Object.keys(dictionary(lang)).filter((k) =>
        k.startsWith("founder."),
      );
      assert.deepEqual(keys.sort(), [
        "founder.certificate",
        "founder.kicker",
        "founder.name",
        "founder.photo_alt",
        "founder.role",
        "founder.study",
        "founder.text",
      ]);
    }
    const ru = dictionary("ru");
    assert.equal(ru["founder.role"], "Основатель и разработчик Blvck.App");
    // Подпись фото — только роль, без имени
    assert.equal(ru["founder.photo_alt"], "Основатель Blvck.App");
    assert.equal(ru["founder.study"], "Студент ТарГУ им. М.Х. Дулати");
    assert.match(ru["founder.text"], /^Blvck\.App спроектирован/);
    assert.match(ru["founder.certificate"], /№ 80595 от 02\.11\.2026/);
  });
});

describe("словари лендинга", () => {
  it("не входят ни в один браузерный набор", () => {
    for (const lang of LOCALES)
      for (const bundle of Object.keys(BUNDLES) as (keyof typeof BUNDLES)[])
        assert.ok(
          !Object.keys(bundleMessages(lang, bundle)).some((key) =>
            key.startsWith("landing."),
          ),
          `${lang}-${bundle}`,
        );
  });
});

describe("адреса и настройки", () => {
  it("язык лендинга — его адрес", () => {
    assert.equal(landingLang("/"), "ru");
    assert.equal(landingLang("/kk"), "kk");
    assert.equal(landingLang("/en"), "en");
  });

  it("ролика пока нет: блок не показывается", () => {
    assert.equal(LANDING_VIDEO_URL, null);
  });

  it("Instagram бренда пока нет: ссылки не показываются", () => {
    assert.equal(LANDING_INSTAGRAM_URL, null);
  });

  it("WhatsApp скрыт флагом, номер остаётся в контактах", () => {
    assert.equal(LANDING_SHOW_WHATSAPP, false);
    assert.match(CONTACTS.whatsapp.href, /^https:\/\/wa\.me\/\d+$/);
  });
});
