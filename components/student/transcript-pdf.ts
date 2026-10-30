import {
  almatyDate,
  fundingText,
  gradeScale,
  institution,
  logoUrl,
  maxGpa,
  type Funding,
  type Specialty,
  type Transcript,
} from "@/lib/data";
import { SUPABASE_URL } from "@/lib/supabase/env";
import {
  escapeHtml,
  filePart,
  printHtml,
} from "@/components/teacher/report-export";

/** Шапка документа: кто и откуда. */
export type TranscriptOwner = {
  id: string;
  name: string;
  group: string;
  course: number;
  specialty: Pick<Specialty, "code" | "name"> | null;
  funding: Funding | null;
};

/** «Транскрипт_ST-24002_Сейтказы_Данияр_2026-10-30» — имя PDF. */
export function transcriptFileName(owner: TranscriptOwner, now = new Date()) {
  return ["Транскрипт", owner.id, owner.name, almatyDate(now.toISOString())]
    .map(filePart)
    .filter(Boolean)
    .join("_");
}

const gpaText = (gpa: number | null) => (gpa === null ? "—" : gpa.toFixed(2));

/**
 * Печатный транскрипт (A4): логотип и название учреждения, данные студента
 * (ФИО, ID, специальность, группа и курс, основа обучения), по семестрам —
 * дисциплина, кредиты, итог, буква, баллы GPA, GPA за семестр; итог — всего
 * кредитов и общий GPA; дата формирования. Строгий чёрно-белый документ в
 * стиле отчётов преподавателя (report-export.ts), все данные — через escapeHtml.
 */
export function transcriptHtml(
  t: Transcript,
  owner: TranscriptOwner,
  now = new Date(),
) {
  const inst = institution();
  const logo = logoUrl(inst.logoPath, SUPABASE_URL);
  const instName = inst.name.trim();
  const generated = now.toLocaleString("ru-RU", {
    timeZone: "Asia/Almaty",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const date = now.toLocaleDateString("ru-RU", { timeZone: "Asia/Almaty" });
  const specialty = owner.specialty
    ? [owner.specialty.code, owner.specialty.name].filter(Boolean).join(" ")
    : "не указана";
  const info: [string, string][] = [
    ["Студент", owner.name],
    ["ID студента", owner.id],
    ["Специальность", specialty],
    ["Группа", `${owner.group} · ${owner.course} курс`],
    ["Основа обучения", fundingText(owner.funding)],
    ["Дата формирования", date],
  ];
  const scale = gradeScale()
    .map((r) => `${r.letter} — ${r.points.toFixed(2)}`)
    .join(" · ");

  const termTable = (term: Transcript["terms"][number]) => `
<section class="term">
  <h2>${escapeHtml(term.label)} <span>· учебный год ${escapeHtml(term.yearLabel)}</span></h2>
  <table>
    <colgroup><col class="n"><col><col class="num"><col class="num"><col class="num"><col class="num"></colgroup>
    <thead><tr><th>№</th><th>Дисциплина</th><th class="r">Кредиты</th><th class="r">Итог</th><th class="r">Оценка</th><th class="r">Баллы GPA</th></tr></thead>
    <tbody>${term.rows
      .map(
        (r, i) =>
          `<tr><td>${i + 1}</td><td>${escapeHtml(r.subject)}</td><td class="r">${r.credits}</td><td class="r">${r.final ?? "—"}</td><td class="r">${escapeHtml(r.letter ?? "—")}</td><td class="r">${r.points === null ? "—" : r.points.toFixed(2)}</td></tr>`,
      )
      .join("")}</tbody>
    <tfoot><tr><td></td><td>Итого за семестр</td><td class="r">${term.credits}</td><td colspan="2" class="r">GPA за семестр</td><td class="r">${gpaText(term.gpa)}</td></tr></tfoot>
  </table>
</section>`;

  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(transcriptFileName(owner, now))}</title>
<style>
  @page { size: A4; margin: 16mm 16mm 18mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 11.5px; line-height: 1.4; margin: 0; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding-bottom: 12px; border-bottom: 2px solid #111; }
  .inst { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .inst img { width: 48px; height: 48px; object-fit: contain; }
  .inst b { font-size: 14px; }
  .brand { font-size: 13px; font-weight: 700; letter-spacing: -0.02em; color: #555; white-space: nowrap; }
  .brand i { display: inline-block; width: .2em; height: .2em; margin: 0 .06em; border-radius: 50%; background: #b07c8c; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h1 { font-size: 20px; letter-spacing: .08em; text-transform: uppercase; margin: 18px 0 2px; }
  .sub { color: #555; margin-bottom: 14px; }
  .info { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; padding: 12px 14px; border: 1px solid #ccc; margin-bottom: 18px; }
  .info dt { color: #666; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  .info dd { margin: 1px 0 0; font-weight: 600; }
  .term { break-inside: avoid; margin-bottom: 16px; }
  h2 { font-size: 13px; margin: 0 0 6px; }
  h2 span { font-weight: 400; color: #555; }
  table { width: 100%; border-collapse: collapse; }
  col.n { width: 28px; } col.num { width: 72px; }
  th, td { border: 1px solid #ccc; padding: 5px 7px; text-align: left; }
  th { background: #f2f2f2; font-weight: 600; font-size: 10.5px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .r { text-align: right; font-variant-numeric: tabular-nums; }
  tfoot td { font-weight: 600; background: #f7f7f7; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .total { display: flex; gap: 32px; padding: 12px 14px; border: 2px solid #111; margin-top: 6px; break-inside: avoid; }
  .total dt { color: #666; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
  .total dd { margin: 2px 0 0; font-size: 16px; font-weight: 700; }
  .empty { padding: 18px; border: 1px solid #ccc; color: #555; }
  .note { margin-top: 14px; color: #555; font-size: 10px; }
  .foot { margin-top: 22px; padding-top: 8px; border-top: 1px solid #ccc; color: #666; font-size: 10px; display: flex; justify-content: space-between; gap: 16px; }
</style></head><body>
<div class="head">
  <div class="inst">${logo ? `<img src="${escapeHtml(logo)}" alt="">` : ""}${instName ? `<b>${escapeHtml(instName)}</b>` : ""}</div>
  <div class="brand">Blvck<i></i>App</div>
</div>
<h1>Транскрипт</h1>
<div class="sub">Выписка итоговых оценок за все семестры</div>
<dl class="info">${info.map(([k, v]) => `<div><dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd></div>`).join("")}</dl>
${t.terms.length ? t.terms.map(termTable).join("") : `<div class="empty">Итоговых оценок пока нет.</div>`}
<dl class="total">
  <div><dt>Всего кредитов</dt><dd>${t.credits}</dd></div>
  <div><dt>Дисциплин с итогом</dt><dd>${t.completed}</dd></div>
  <div><dt>Общий GPA</dt><dd>${gpaText(t.gpa)} <span style="font-size:11px;font-weight:400;color:#555">из ${maxGpa().toFixed(2)}</span></dd></div>
</dl>
<p class="note">GPA — среднее баллов по буквенным оценкам итогов, взвешенное по кредитам; дисциплины без итога не учитываются. Шкала: ${escapeHtml(scale)}.<br>Выписка сформирована по данным электронных ведомостей. Официальный транскрипт с подписью и печатью выдаёт учебная часть.</p>
<div class="foot"><span>${escapeHtml(instName || "Blvck.App")}</span><span>Сформировано: ${escapeHtml(generated)}</span></div>
</body></html>`;
}

/** «Скачать PDF»: системный диалог печати → «Сохранить как PDF». */
export function downloadTranscriptPdf(t: Transcript, owner: TranscriptOwner) {
  printHtml(transcriptHtml(t, owner));
}
