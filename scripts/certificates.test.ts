/**
 * Справки: поля шаблона и подстановка, проверки шаблона и печати, данные
 * предпросмотра из снимка, прореживание шрифта и сборка PDF.
 *
 *   npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import fontkit from "@pdf-lib/fontkit";
import { pruneFont } from "../lib/certificates/font-prune";
import { buildCertificatePdf } from "../lib/certificates/pdf";
import {
  assetError,
  CERTIFICATE_CODE_RE,
  certificateFileName,
  DEFAULT_CERTIFICATE_TEMPLATE,
  previewFields,
  renderCertificateText,
  templateError,
  verifyLink,
  type CertificateFields,
} from "../lib/certificates/template";
import { createSeed } from "../lib/data/seed";
import { activityText, type AuditRow } from "../lib/data/supabase-map";

const FONTS = join(__dirname, "..", "lib", "certificates", "fonts");
const regular = new Uint8Array(readFileSync(join(FONTS, "PTSans-Regular.ttf")));
const bold = new Uint8Array(readFileSync(join(FONTS, "PTSans-Bold.ttf")));

const FIELDS: CertificateFields = {
  full_name: "Мансур Бақытжан Ерланович",
  course: 2,
  group: "ИС 2-23 (каз)",
  specialty: "06130100 Программное обеспечение",
  study_form: "part_time",
  funding: "paid",
  academic_year: 2026,
  institution: "Алматинский колледж связи",
  number: "2026/000123",
  date: "30.10.2026",
};

describe("шаблон справки", () => {
  it("текст по умолчанию: все поля подставлены, без фигурных скобок", () => {
    const text = renderCertificateText(DEFAULT_CERTIFICATE_TEMPLATE, FIELDS);
    assert.equal(
      text,
      "Настоящая справка выдана Мансур Бақытжан Ерланович в том, что он(а) действительно обучается в Алматинский колледж связи на 2 курсе по специальности 06130100 Программное обеспечение, форма обучения — заочная, основа обучения — платная. Справка выдана для предъявления по месту требования.",
    );
  });

  it("пустые данные — «не указана» / «—», учебный год — «2026–2027», номер и дата", () => {
    const text = renderCertificateText(
      "{курс}|{группа}|{специальность}|{форма обучения}|{основа обучения}|{учебный год}|{номер}|{дата}",
      {
        ...FIELDS,
        course: null,
        group: null,
        specialty: null,
        study_form: null,
        funding: null,
      },
    );
    assert.equal(
      text,
      "—|—|не указана|не указана|не указана|2026–2027|2026/000123|30.10.2026",
    );
  });

  it("проверка: пусто, длиннее 4000, неизвестные поля (ИИН — нет такого поля)", () => {
    assert.equal(templateError("  "), "Введите текст справки");
    assert.match(templateError("x".repeat(4001))!, /не длиннее 4000/);
    assert.equal(
      templateError("{ФИО}, ИИН {ИИН}, {ИИН}, {фио}"),
      "В шаблоне неизвестные поля: {ИИН}, {фио}",
    );
    assert.equal(templateError(DEFAULT_CERTIFICATE_TEMPLATE), null);
  });

  it("печать и подпись: только PNG до 1 МБ", () => {
    assert.equal(assetError({ type: "image/png", size: 1024 * 1024 }), null);
    assert.match(assetError({ type: "image/jpeg", size: 10 })!, /PNG/);
    assert.match(
      assetError({ type: "image/png", size: 1024 * 1024 + 1 })!,
      /1 МБ/,
    );
  });

  it("предпросмотр из снимка: данные студента, группы и специальности, номер-образец", () => {
    const db = createSeed();
    const s = db.students.find((x) => x.funding)!;
    const f = previewFields(db, s.id, new Date("2026-10-30T10:00:00Z"))!;
    const group = db.groups.find((g) => g.id === s.group)!;
    assert.equal(f.full_name, s.name);
    assert.equal(f.course, group.course);
    assert.equal(f.study_form, "full_time");
    assert.equal(f.funding, s.funding === "Грант" ? "grant" : "paid");
    assert.equal(f.number, "2026/000000");
    assert.equal(f.date, "30.10.2026");
    assert.equal(previewFields(db, "нет-такого"), null);
  });

  it("ссылка проверки и имя файла", () => {
    assert.deepEqual(
      verifyLink("7K3QXW9M2PZR4TB8HC6D", "https://blvckapp.com/"),
      {
        url: "https://blvckapp.com/verify/7K3QXW9M2PZR4TB8HC6D",
        label: "blvckapp.com/verify/7K3QXW9M2PZR4TB8HC6D",
      },
    );
    assert.ok(CERTIFICATE_CODE_RE.test("7K3QXW9M2PZR4TB8HC6D"));
    assert.ok(!CERTIFICATE_CODE_RE.test("0O1IL3QXW9M2PZR4TB8H"));
    assert.equal(certificateFileName("2026/000123"), "Справка_2026-000123.pdf");
  });
});

describe("журнал действий", () => {
  const row = (r: Partial<AuditRow>): AuditRow =>
    ({
      id: 1,
      action: "UPDATE",
      table_name: "certificates",
      record_id: "x",
      old_data: null,
      new_data: null,
      created_at: "2026-10-30T10:00:00Z",
      ...r,
    }) as AuditRow;

  it("аннулирование справки, шаблон, выгрузка в Excel", () => {
    assert.equal(
      activityText(
        row({
          old_data: { status: "valid" },
          new_data: {
            status: "revoked",
            number: "2026/000007",
            student_name: "Мансур Бақытжан",
            revoke_reason: "Выдана по ошибке",
          },
        }),
        [],
      ),
      "Справка № 2026/000007 (Мансур Бақытжан) аннулирована: Выдана по ошибке",
    );
    assert.equal(
      activityText(
        row({
          action: "INSERT",
          table_name: "certificate_templates",
          new_data: {},
        }),
        [],
      ),
      "Шаблон справки настроен",
    );
    assert.equal(
      activityText(row({ action: "EXPORT", new_data: { count: 12 } }), []),
      "Выгрузка справок в Excel: 12",
    );
  });
});

describe("шрифт PDF", () => {
  it("прореженный шрифт: глифы текста на месте, лишних контуров нет, файл меньше", () => {
    const text = "Бақытжан ӘҒҚҢӨҰҮҺІ Ёё №";
    const pruned = pruneFont(regular, text);
    assert.ok(pruned.length < regular.length / 2, `${pruned.length}`);
    const full = fontkit.create(regular as unknown as Buffer);
    const font = fontkit.create(pruned as unknown as Buffer);
    for (const ch of text.replace(/\s/g, "")) {
      const cp = ch.codePointAt(0)!;
      const id = font.glyphForCodePoint(cp).id;
      assert.equal(id, full.glyphForCodePoint(cp).id, `номер глифа ${ch}`);
      assert.ok(font.getGlyph(id).path.toSVG().length > 0, `контур ${ch}`);
    }
    const unused = font.glyphForCodePoint("Z".codePointAt(0)!);
    assert.equal(unused.path.toSVG(), "");
  });
});

describe("PDF справки", () => {
  it("собирается: A4, метаданные, без лишнего размера", async () => {
    const pdf = await buildCertificatePdf({
      institution: FIELDS.institution,
      logo: null,
      number: FIELDS.number,
      date: FIELDS.date,
      text: renderCertificateText(DEFAULT_CERTIFICATE_TEMPLATE, FIELDS),
      signerName: "Жумабаев А. К.",
      signerPosition: "Директор",
      stamp: null,
      signature: null,
      verify: {
        ...verifyLink("7K3QXW9M2PZR4TB8HC6D", "https://blvckapp.com"),
        code: "7K3QXW9M2PZR4TB8HC6D",
      },
      issuedAt: new Date("2026-10-30T10:00:00Z"),
      fonts: { regular, bold },
    });
    const head = new TextDecoder().decode(pdf.slice(0, 8));
    assert.ok(head.startsWith("%PDF-"), head);
    assert.ok(pdf.length < 150_000, `${pdf.length} байт`);
  });
});
