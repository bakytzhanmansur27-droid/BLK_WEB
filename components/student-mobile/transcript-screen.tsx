"use client";

import { FileDown, ScrollText } from "lucide-react";
import { maxGpa } from "@/lib/data";
import { letterColor } from "@/components/student/subject-progress";
import {
  gpaLabel,
  TRANSCRIPT_EMPTY,
  useTranscript,
} from "@/components/student/transcript-tab";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Транскрипт в мобилке (из «Оценок»): итоги по семестрам и «Скачать PDF». */
export function TranscriptScreen() {
  const { transcript: t, download } = useTranscript();

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-3 gap-2">
        {[
          { label: tr("student.transcript_screen.gpa_iz", { toFixed: maxGpa().toFixed(2) }), value: gpaLabel(t.gpa) },
          { label: tr("student.screens.kreditov"), value: String(t.credits) },
          { label: tr("student.transcript_screen.s_itogom"), value: String(t.completed) },
        ].map((s) => (
          <div
            key={s.label}
            className="rounded-2xl bg-blk-card px-3 py-3 text-center"
          >
            <div className="text-lg font-semibold tabular-nums">{s.value}</div>
            <div className="text-sm text-blk-muted">{s.label}</div>
          </div>
        ))}
      </div>

      <button
        type="button"
        onClick={download}
        className="flex items-center justify-center gap-2 rounded-2xl border border-blk-border bg-blk-card px-4 py-3 text-sm font-medium active:bg-(--blk-surface)"
      >
        <FileDown className="size-4 text-blk-accent" />
        {tr("common.value.10x5vlh")}
      </button>

      {t.terms.map((term) => (
        <section
          key={`${term.term.year}-${term.term.semester}`}
          aria-label={term.label}
          className="overflow-hidden rounded-2xl bg-blk-card"
        >
          <div className="flex items-baseline justify-between gap-2 border-b border-blk-border px-4 py-3">
            <div>
              <h3 className="text-base font-medium">{term.label}</h3>
              <div className="text-sm text-blk-muted">{term.yearLabel}</div>
            </div>
            <div className="text-right">
              <div className="text-base font-semibold tabular-nums">
                {gpaLabel(term.gpa)}
              </div>
              <div className="text-sm text-blk-muted">GPA</div>
            </div>
          </div>
          <ul className="divide-y divide-blk-border/70">
            {term.rows.map((r) => (
              <li
                key={r.subjectId}
                className="flex items-center gap-3 px-4 py-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{r.subject}</div>
                  <div className="text-sm text-blk-muted tabular-nums">
                    {tr("student.study_plan_tab.kr", { credits: r.credits })}
                    {r.final === null
                      ? tr("student.transcript_screen.net_itoga")
                      : tr("student.transcript_screen.itog", { final: r.final, toFixed: r.points!.toFixed(2) })}
                  </div>
                </div>
                {r.letter && (
                  <span
                    className={`inline-flex min-w-10 shrink-0 justify-center rounded-full border px-2 py-0.5 text-sm font-semibold ${letterColor(r.letter)}`}
                  >
                    {r.letter}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between border-t border-blk-border bg-(--blk-surface) px-4 py-3 text-sm">
            <span className="text-blk-muted">{tr("student.transcript_screen.kreditov_za_semestr")}</span>
            <span className="font-semibold tabular-nums">{term.credits}</span>
          </div>
        </section>
      ))}

      {t.terms.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-12 text-center">
          <ScrollText className="size-7 text-[#3a3a42]" />
          <p className="text-sm text-blk-muted">{valueLabel(TRANSCRIPT_EMPTY())}</p>
        </div>
      )}

      <p className="px-1 text-sm text-blk-muted">
        {tr("student.transcript_screen.pdf_vypiska_po_dannym_vedomostey")}
      </p>
    </div>
  );
}
