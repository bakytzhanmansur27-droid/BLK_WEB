"use client";

import {
  Award,
  Calculator,
  ChevronRight,
  CircleAlert,
  ListChecks,
  ScrollText,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { useCurrentStudent } from "@/components/student/data";
import {
  GPA_PENDING,
  SubjectScore,
} from "@/components/student/subject-progress";
import { sameTerm, semesterLabel, termKey, type Term } from "@/lib/data";
import { useMyProfile } from "./my-profile";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * «Оценки»: GPA за семестр и статус успеваемости, по предметам — текущий
 * балл, РК1/РК2/экзамен, итог и буква; нажатие — экран предмета
 * (subject-screen). Есть ведомость другого семестра — выбор семестра.
 * Пока экран открыт (active), оценки отмечаются просмотренными (бейдж гаснет).
 */
export function GradesScreen({
  active,
  newCount,
  term,
  onTerm,
  onCalculator,
  onSubject,
  onTests,
  onTranscript,
}: {
  active: boolean;
  newCount: number;
  /** Семестр; undefined — текущий */
  term: Term | undefined;
  onTerm: (term: Term) => void;
  onCalculator: () => void;
  onSubject: (subjectId: string) => void;
  /** «Все тесты» — список сданных тестов */
  onTests: () => void;
  /** «Транскрипт» — итоги за все семестры */
  onTranscript: () => void;
}) {
  const {
    results,
    gpa,
    standing,
    credits,
    term: shown,
    terms,
  } = useCurrentStudent(term);
  const { profile, settings, update } = useMyProfile();
  const saving = useRef(false);

  // Открыли «Оценки» с новыми оценками — запоминаем просмотр (в profiles.settings)
  useEffect(() => {
    if (!active || !profile || saving.current) return;
    if (newCount === 0 && settings.gradesSeenAt) return;
    saving.current = true;
    void update({
      settings: { ...settings, gradesSeenAt: new Date().toISOString() },
    })
      .catch(() => {
        // Не сохранилось — бейдж останется до следующего раза
      })
      .finally(() => {
        saving.current = false;
      });
  }, [active, profile, newCount, settings, update]);

  return (
    <div className="flex flex-col gap-4">
      {terms.length > 1 && (
        <div
          data-no-swipe
          role="radiogroup"
          aria-label={valueLabel("Семестр")}
          className="-mx-4 flex gap-2 overflow-x-auto px-4"
        >
          {terms.map((t) => {
            const on = sameTerm(t, shown);
            return (
              <button
                key={termKey(t)}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => onTerm(t)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm ${
                  on
                    ? "bg-blk-accent font-medium text-[#1a1014]"
                    : "bg-blk-card text-[#c9c9cf]"
                }`}
              >
                {semesterLabel(t)}
              </button>
            );
          })}
        </div>
      )}
      <section className="flex items-center gap-4 rounded-2xl border border-blk-accent/30 bg-blk-accent/10 p-4">
        <div className="text-center">
          <div className="text-4xl leading-none font-bold tabular-nums text-blk-accent">
            {gpa === null ? "—" : gpa.toFixed(2)}
          </div>
          <div className="mt-1 text-sm text-blk-muted uppercase">GPA</div>
        </div>
        <div className="min-w-0 flex-1 text-sm">
          {gpa === null ? (
            <span className="text-sm text-blk-muted">GPA {valueLabel(GPA_PENDING())}</span>
          ) : standing ? (
            <span
              className={`flex items-center gap-1.5 font-medium ${
                standing.tone === "debt" ? "text-[#ff8fae]" : "text-emerald-300"
              }`}
            >
              {standing.tone === "debt" ? (
                <CircleAlert className="size-4" />
              ) : (
                <Award className="size-4" />
              )}
              {valueLabel(standing.label)}
            </span>
          ) : (
            <span className="text-[#c9c9cf]">{tr("student.grades_screen.bez_statusa")}</span>
          )}
          <div className="mt-0.5 text-sm text-blk-muted">
            {tr("student.grades_screen.kreditov_predmetov", { credits, count: results.length })}
          </div>
        </div>
        <button
          type="button"
          onClick={onCalculator}
          className="flex shrink-0 flex-col items-center gap-1 rounded-xl bg-[#0f0f12]/70 px-3 py-2 text-sm text-blk-accent"
        >
          <Calculator className="size-5" />
          {tr("student.grades_screen.kalkulyator")}
        </button>
      </section>

      <ul className="flex flex-col gap-2">
        {results.map((g) => (
          <li key={g.subjectId}>
            <button
              type="button"
              onClick={() => onSubject(g.subjectId)}
              className="flex w-full items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left text-sm active:bg-(--blk-surface)"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[#e4e4e9]">
                  {g.subject}
                </span>
                <span className="block truncate text-sm text-blk-muted">
                  {tr("common.blink_screen.rk1_rk2_ekzamen", { value: g.rk1 ?? "—", value2: g.rk2 ?? "—", value3: g.exam ?? "—" })}
                </span>
              </span>
              <SubjectScore result={g} />
              <ChevronRight className="size-4 shrink-0 text-blk-muted" />
            </button>
          </li>
        ))}
        {results.length === 0 && (
          <li className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
            {valueLabel(sameTerm(terms[0], shown)
              ? tr("student.grades_screen.v_raspisanii_gruppy_poka_net")
              : tr("student.grades_screen.za_etot_semestr_ocenok_net"))}
          </li>
        )}
      </ul>

      <button
        type="button"
        onClick={onTests}
        className="flex w-full items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left text-sm active:bg-(--blk-surface)"
      >
        <ListChecks className="size-4 text-blk-accent" />
        <span className="flex-1">{tr("student.grades_screen.vse_testy")}</span>
        <ChevronRight className="size-4 text-blk-muted" />
      </button>
      <button
        type="button"
        onClick={onTranscript}
        className="flex w-full items-center gap-3 rounded-2xl bg-blk-card px-4 py-3 text-left text-sm active:bg-(--blk-surface)"
      >
        <ScrollText className="size-4 text-blk-accent" />
        <span className="flex-1">{tr("common.value.lh76fu")}</span>
        <span className="text-blk-muted">{tr("student.grades_screen.vse_semestry_pdf")}</span>
        <ChevronRight className="size-4 text-blk-muted" />
      </button>
    </div>
  );
}
