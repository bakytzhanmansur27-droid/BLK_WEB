import type { ReportTable } from "./reports-data";

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** CSV с BOM и «;» — Excel в русской локали открывает кириллицу и столбцы корректно. */
export function exportExcel(report: ReportTable, filename: string) {
  const escape = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [
    [report.title],
    [report.subtitle],
    [],
    report.head,
    ...report.rows,
  ].map((row) => row.map(escape).join(";"));
  download(
    new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" }),
    `${filename}.csv`,
  );
}

function escapeHtml(value: string | number) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/**
 * Печатная версия отчета в скрытом iframe → системный диалог печати,
 * где выбирается «Сохранить как PDF». Без сторонних библиотек и шрифтов.
 */
export function exportPdf(
  report: ReportTable,
  filename: string,
  teacherName: string,
) {
  const generated = new Date().toLocaleString("ru-RU");
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(filename)}</title>
<style>
  @page { size: A4; margin: 18mm 16mm; }
  body { font-family: Arial, Helvetica, sans-serif; color: #111; font-size: 12px; }
  .brand { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; }
  .brand i { display: inline-block; width: .2em; height: .2em; margin: 0 .25em 0 .07em; border-radius: 50%; background: #b07c8c; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  h1 { font-size: 18px; margin: 18px 0 4px; }
  .sub { color: #555; margin-bottom: 16px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #ddd; padding: 6px 8px; text-align: left; }
  th { background: #f4eef0; font-weight: 600; }
  tr:nth-child(even) td { background: #fafafa; }
  .foot { margin-top: 24px; color: #666; display: flex; justify-content: space-between; }
</style></head><body>
<div class="brand">BLK<i></i>Blvck.App</div>
<h1>${escapeHtml(report.title)}</h1>
<div class="sub">${escapeHtml(report.subtitle)}</div>
<table><thead><tr>${report.head.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
<tbody>${report.rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>
<div class="foot"><span>Преподаватель: ${escapeHtml(teacherName)}</span><span>Сформировано: ${escapeHtml(generated)}</span></div>
</body></html>`;

  const iframe = document.createElement("iframe");
  iframe.style.cssText =
    "position:fixed;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();
  win.onafterprint = () => iframe.remove();
  // Страховка, если onafterprint не сработает (часть браузеров)
  setTimeout(() => iframe.isConnected && iframe.remove(), 60_000);
  win.focus();
  win.print();
}
