"use client";

import { Award, Calculator, ChevronRight, CircleAlert } from "lucide-react";
import { useEffect, useRef } from "react";
import { useCurrentStudent } from "@/components/student/data";
import {
  GPA_PENDING,
  ScoreDetails,
  SubjectScore,
} from "@/components/student/subject-progress";
import { useMyProfile } from "./my-profile";

/**
 * «Оценки»: GPA и статус успеваемости, по предметам — текущий балл,
 * РК1/РК2/экзамен, итог и буква, внутри — баллы за занятия, задания и тесты.
 * Пока экран открыт (active), оценки отмечаются просмотренными (бейдж гаснет).
 */
export function GradesScreen({
  active,
  newCount,
  onCalculator,
}: {
  active: boolean;
  newCount: number;
  onCalculator: () => void;
}) {
  const { results, gpa, standing, credits } = useCurrentStudent();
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
      <section className="flex items-center gap-4 rounded-2xl border border-blk-accent/30 bg-blk-accent/10 p-4">
        <div className="text-center">
          <div className="text-4xl leading-none font-bold tabular-nums text-blk-accent">
            {gpa === null ? "—" : gpa.toFixed(2)}
          </div>
          <div className="mt-1 text-[10px] text-blk-muted uppercase">GPA</div>
        </div>
        <div className="min-w-0 flex-1 text-sm">
          {gpa === null ? (
            <span className="text-xs text-blk-muted">GPA {GPA_PENDING}</span>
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
              {standing.label}
            </span>
          ) : (
            <span className="text-[#c9c9cf]">Без статуса</span>
          )}
          <div className="mt-0.5 text-xs text-blk-muted">
            {credits} кредитов · {results.length} предметов
          </div>
        </div>
        <button
          type="button"
          onClick={onCalculator}
          className="flex shrink-0 flex-col items-center gap-1 rounded-xl bg-[#0f0f12]/70 px-3 py-2 text-[11px] text-blk-accent"
        >
          <Calculator className="size-5" />
          Калькулятор
        </button>
      </section>

      <ul className="flex flex-col gap-2">
        {results.map((g) => (
          <li key={g.subjectId} className="rounded-2xl bg-blk-card">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 shrink-0 text-blk-muted transition-transform group-open:rotate-90" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[#e4e4e9]">
                    {g.subject}
                  </span>
                  <span className="block truncate text-[11px] text-blk-muted">
                    РК1 {g.rk1 ?? "—"} · РК2 {g.rk2 ?? "—"} · экзамен{" "}
                    {g.exam ?? "—"}
                  </span>
                </span>
                <SubjectScore result={g} />
              </summary>
              <div className="px-4 pb-3 pl-11">
                <ScoreDetails result={g} />
              </div>
            </details>
          </li>
        ))}
        {results.length === 0 && (
          <li className="rounded-2xl bg-blk-card px-4 py-3 text-sm text-blk-muted">
            В расписании группы пока нет дисциплин
          </li>
        )}
      </ul>
    </div>
  );
}
