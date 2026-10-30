"use client";

import { FileDown, ScrollText } from "lucide-react";
import {
  groupSpecialty,
  maxGpa,
  studentTranscript,
  type Transcript,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { secondaryButtonClass } from "@/components/ui/modal";
import { useCurrentStudent } from "./data";
import { letterColor } from "./subject-progress";
import { downloadTranscriptPdf, type TranscriptOwner } from "./transcript-pdf";

/** Транскрипт своего студента и шапка для PDF. */
export function useTranscript(): {
  transcript: Transcript;
  owner: TranscriptOwner;
  download: () => void;
} {
  const db = useDatabase();
  const { student } = useCurrentStudent();
  const transcript = studentTranscript(db, student.id);
  const owner: TranscriptOwner = {
    id: student.id,
    name: student.name,
    group: student.group,
    course: student.course,
    specialty: groupSpecialty(db, student.group),
    funding: student.funding,
  };
  return {
    transcript,
    owner,
    download: () => downloadTranscriptPdf(transcript, owner),
  };
}

export const gpaLabel = (gpa: number | null) =>
  gpa === null ? "—" : gpa.toFixed(2);

export const TRANSCRIPT_EMPTY =
  "Итоговых оценок пока нет — транскрипт заполнится после первой сессии";

/**
 * Вкладка «Транскрипт»: все семестры с ведомостью — дисциплина, кредиты,
 * итог, буква, баллы GPA, GPA за семестр; сверху общий GPA и кредиты,
 * «Скачать PDF».
 */
export function TranscriptTab() {
  const { transcript: t, download } = useTranscript();

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-blk-border bg-blk-card px-6 py-5">
        <div>
          <h2 className="text-lg font-medium">Транскрипт</h2>
          <p className="mt-1 text-sm text-blk-muted">
            Итоговые оценки за все семестры
          </p>
        </div>
        <dl className="flex flex-wrap gap-8 text-sm">
          <div>
            <dt className="text-xs text-blk-muted">Общий GPA</dt>
            <dd className="mt-0.5 text-lg leading-tight font-semibold tabular-nums">
              {gpaLabel(t.gpa)}
              <span className="text-sm font-normal text-blk-muted">
                {" "}
                / {maxGpa().toFixed(2)}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-blk-muted">Кредитов</dt>
            <dd className="mt-0.5 text-lg leading-tight font-semibold tabular-nums">
              {t.credits}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-blk-muted">Дисциплин с итогом</dt>
            <dd className="mt-0.5 text-lg leading-tight font-semibold tabular-nums">
              {t.completed}
            </dd>
          </div>
        </dl>
        <button
          type="button"
          onClick={download}
          className={`${secondaryButtonClass} flex items-center gap-2`}
        >
          <FileDown className="size-4" />
          Скачать PDF
        </button>
      </section>

      {t.terms.map((term) => (
        <section
          key={`${term.term.year}-${term.term.semester}`}
          aria-label={term.label}
          className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-blk-border px-6 py-4">
            <h3 className="font-medium">
              {term.label}
              <span className="font-normal text-blk-muted">
                {" "}
                · {term.yearLabel}
              </span>
            </h3>
            <span className="text-sm text-blk-muted">
              GPA за семестр:{" "}
              <span className="font-semibold text-blk-text tabular-nums">
                {gpaLabel(term.gpa)}
              </span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="border-b border-blk-border text-xs text-blk-muted">
                  <th className="py-3 pr-4 pl-6 font-medium">Дисциплина</th>
                  <th className="py-3 pr-4 text-center font-medium">Кредиты</th>
                  <th className="py-3 pr-4 text-center font-medium">Итог</th>
                  <th className="py-3 pr-4 text-center font-medium">Оценка</th>
                  <th className="py-3 pr-6 text-right font-medium">
                    Баллы GPA
                  </th>
                </tr>
              </thead>
              <tbody>
                {term.rows.map((r) => (
                  <tr
                    key={r.subjectId}
                    className="border-b border-blk-border/70 last:border-0"
                  >
                    <td className="py-3 pr-4 pl-6 font-medium">{r.subject}</td>
                    <td className="py-3 pr-4 text-center text-[#c9c9cf] tabular-nums">
                      {r.credits}
                    </td>
                    <td className="py-3 pr-4 text-center font-semibold tabular-nums">
                      {r.final ?? (
                        <span className="text-xs font-normal text-blk-muted">
                          нет итога
                        </span>
                      )}
                    </td>
                    <td className="py-3 pr-4 text-center">
                      {r.letter ? (
                        <span
                          className={`inline-flex min-w-9 justify-center rounded-full border px-2 py-0.5 text-xs font-semibold ${letterColor(r.letter)}`}
                        >
                          {r.letter}
                        </span>
                      ) : (
                        <span className="text-blk-muted">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-6 text-right tabular-nums">
                      {r.points === null ? "—" : r.points.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-blk-border bg-[#17171b]">
                  <td className="py-3 pr-4 pl-6 text-blk-muted">
                    Итого за семестр
                  </td>
                  <td className="py-3 pr-4 text-center font-semibold tabular-nums">
                    {term.credits}
                  </td>
                  <td colSpan={2} />
                  <td className="py-3 pr-6 text-right font-semibold tabular-nums">
                    {gpaLabel(term.gpa)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      ))}

      {t.terms.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-blk-border px-6 py-14 text-center">
          <ScrollText className="size-7 text-[#3a3a42]" />
          <p className="text-sm text-blk-muted">{TRANSCRIPT_EMPTY}</p>
        </div>
      )}

      <p className="text-xs text-blk-muted">
        Кредиты и GPA — по дисциплинам с итоговой оценкой. PDF — выписка по
        данным ведомостей; официальный транскрипт с подписью и печатью выдаёт
        учебная часть.
      </p>
    </div>
  );
}
