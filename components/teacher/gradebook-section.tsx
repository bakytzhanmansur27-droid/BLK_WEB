"use client";

import { BookCheck, Save } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { primaryButtonClass, selectClass } from "@/components/ui/modal";
import {
  addDays,
  averageScore,
  checkpointScore,
  testKindScore,
  editableTerms,
  finalFormulaLabel,
  formatShortDate,
  GRADE_GRACE_DAYS,
  GRADE_PART_LABEL,
  GRADE_PARTS,
  gradeFinal,
  gradePeriod,
  groupRoster,
  isoDate,
  letter,
  parseIsoDate,
  sameTerm,
  semesterLabel,
  semesterStart,
  studentScoreItems,
  subjectName,
  termKey,
  type Grade,
  type GradePart,
  type ModuleCheckpoint,
  type Term,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { useNow } from "@/components/ui/use-now";
import { useTeacherId } from "./data";

/** Колонка ведомости → контрольная точка модулей (у экзамена — нет). */
const CHECKPOINT_OF: Partial<Record<GradePart, ModuleCheckpoint>> = {
  rk1: "РК1",
  rk2: "РК2",
};

type Row = Record<GradePart, string>;
type Draft = Record<string, Row>;

const toText = (v: number | null) => (v === null ? "" : String(v));
const toValue = (v: string) => (v === "" ? null : Number(v));
const isValid = (v: string) =>
  v === "" ||
  (Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 100);

/** Периоды колонок — от настроек учреждения (недели РК, начало семестра term). */
const periodText = (term: Term) =>
  Object.fromEntries(
    GRADE_PARTS.map((p) => {
      const { from, to } = gradePeriod(p, term);
      return [
        p,
        p === "exam"
          ? "весь семестр"
          : `${formatShortDate(from)} – ${formatShortDate(to)}`,
      ];
    }),
  ) as Record<GradePart, string>;

/** Последний день, когда ещё открыт прошлый семестр (= grade_term_open() в базе). */
const graceLastDay = () =>
  isoDate(addDays(parseIsoDate(semesterStart()), GRADE_GRACE_DAYS - 1));

/**
 * Ведомость преподавателя: РК1, РК2 и экзамен по своей дисциплине у группы
 * за текущий семестр; первые GRADE_GRACE_DAYS дней нового семестра — ещё и
 * за прошлый (экзамены сессии). Под каждой клеткой — средний балл за
 * занятия, задания и тесты за период этой колонки и «Подставить»: поле
 * заполняется, решение и сохранение — за преподавателем. У РК1 / РК2 —
 * ещё балл за задания модулей с этой контрольной точкой (checkpointScore);
 * у каждой колонки — результат тестов с типом этой колонки (testKindScore:
 * РК1, РК2, экзамен и сессия → «Экзамен»).
 */
export function GradebookSection() {
  const db = useDatabase();
  const api = useDataApi();
  const teacherId = useTeacherId();
  const now = useNow();

  // Дисциплины преподавателя у групп: по расписанию и учебному плану
  const pairs = [
    ...new Set(
      [
        ...db.lessons.filter((l) => l.teacherId === teacherId),
        ...db.curriculum
          .filter((c) => c.teacherId === teacherId)
          .map((c) => ({ group: c.group, subjectId: c.subjectId })),
      ].map((x) => `${x.group}|${x.subjectId}`),
    ),
  ].sort((a, b) => a.localeCompare(b, "ru"));

  const [picked, setPicked] = useState<string | null>(null);
  const [pickedTerm, setPickedTerm] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [saving, setSaving] = useState(false);
  const pair = picked && pairs.includes(picked) ? picked : pairs[0];
  // Открытые семестры: текущий, в льготный срок — и прошлый
  const terms = editableTerms();
  const term = terms.find((t) => termKey(t) === pickedTerm) ?? terms[0];

  if (!pair)
    return (
      <section className="rounded-2xl border border-blk-border bg-blk-card px-6 py-12 text-center text-sm text-blk-muted">
        У вас нет дисциплин в расписании — ведомость пуста
      </section>
    );

  // Черновик — на семестр × группу × дисциплину
  const key = `${termKey(term)}|${pair}`;
  const [group, subjectId] = pair.split("|");
  const students = groupRoster(db, group);
  const stored: Draft = Object.fromEntries(
    students.map((s) => {
      const g = db.grades.find(
        (x) =>
          x.studentId === s.id &&
          x.subjectId === subjectId &&
          sameTerm(x, term),
      );
      return [
        s.id,
        {
          rk1: toText(g?.rk1 ?? null),
          rk2: toText(g?.rk2 ?? null),
          exam: toText(g?.exam ?? null),
        },
      ];
    }),
  );
  const draft = drafts[key] ?? stored;
  const row = (id: string) => draft[id] ?? { rk1: "", rk2: "", exam: "" };
  const changed = students.filter(
    (s) => JSON.stringify(row(s.id)) !== JSON.stringify(stored[s.id]),
  );
  const invalid = students.some((s) =>
    GRADE_PARTS.some((p) => !isValid(row(s.id)[p])),
  );

  function setCell(studentId: string, part: GradePart, value: string) {
    setDrafts((prev) => {
      const current = prev[key] ?? stored;
      return {
        ...prev,
        [key]: {
          ...current,
          [studentId]: { ...row(studentId), [part]: value },
        },
      };
    });
  }

  async function save() {
    if (invalid) {
      toast.error("Ведомость не сохранена", {
        description: "Оценка — целое число от 0 до 100",
      });
      return;
    }
    setSaving(true);
    try {
      await api.saveGrades(
        subjectId,
        changed.map((s): Grade => ({
          studentId: s.id,
          subjectId,
          year: term.year,
          semester: term.semester,
          rk1: toValue(row(s.id).rk1),
          rk2: toValue(row(s.id).rk2),
          exam: toValue(row(s.id).exam),
        })),
      );
      setDrafts((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
      toast.success("Ведомость сохранена", {
        description: `${semesterLabel(term)} · ${group} · ${subjectName(db, subjectId)} · студентов: ${changed.length}`,
      });
    } catch (e) {
      toast.error("Ведомость не сохранена", {
        description: (e as Error).message,
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-blk-border px-6 py-4">
        <div className="flex items-center gap-3">
          <BookCheck className="size-5 text-blk-accent" />
          <h2 className="text-lg font-medium">Ведомость</h2>
          {terms.length === 1 && (
            <span className="text-sm text-blk-muted">
              {semesterLabel(term)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {terms.length > 1 && (
            <select
              aria-label="Семестр"
              value={termKey(term)}
              onChange={(e) => setPickedTerm(e.target.value)}
              className={selectClass}
            >
              {terms.map((t, i) => (
                <option key={termKey(t)} value={termKey(t)}>
                  {semesterLabel(t)}
                  {i > 0 && ` · открыт до ${formatShortDate(graceLastDay())}`}
                </option>
              ))}
            </select>
          )}
          <select
            aria-label="Группа и дисциплина"
            value={pair}
            onChange={(e) => setPicked(e.target.value)}
            className={selectClass}
          >
            {pairs.map((p) => {
              const [g, s] = p.split("|");
              return (
                <option key={p} value={p}>
                  {g} · {subjectName(db, s)}
                </option>
              );
            })}
          </select>
        </div>
      </div>

      <p className="px-6 pt-4 text-xs text-blk-muted">
        Под клеткой — средний балл студента за занятия, задания и тесты за
        период колонки (РК1: {periodText(term).rk1}; РК2: {periodText(term).rk2}
        ; экзамен: {periodText(term).exam}); у РК1 и РК2 — ещё балл за задания
        модулей с этой контрольной точкой; у каждой колонки — результат тестов с
        типом РК1, РК2, «Экзамен» или «Сессия». «Подставить» только заполняет
        поле — оценку решаете и сохраняете вы. {finalFormulaLabel()}.
        {terms.length > 1 &&
          ` Прошлый семестр открыт для правок по ${formatShortDate(graceLastDay())} включительно — дальше через администратора.`}
      </p>

      <div className="overflow-x-auto px-3 py-3">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead>
            <tr className="text-xs text-blk-muted">
              <th className="px-3 py-2 font-medium">Студент</th>
              {GRADE_PARTS.map((p) => (
                <th key={p} className="px-2 py-2 text-center font-medium">
                  {GRADE_PART_LABEL[p]}
                </th>
              ))}
              <th className="px-3 py-2 text-center font-medium">Итог</th>
            </tr>
          </thead>
          <tbody>
            {students.map((s) => {
              const r = row(s.id);
              const items = studentScoreItems(db, s.id, subjectId, term);
              const final = GRADE_PARTS.every((p) => isValid(r[p]))
                ? gradeFinal({
                    rk1: toValue(r.rk1),
                    rk2: toValue(r.rk2),
                    exam: toValue(r.exam),
                  })
                : null;
              return (
                <tr
                  key={s.id}
                  className="border-t border-blk-border/60 align-top hover:bg-[#17171b]"
                >
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-3">
                      <Avatar seed={s.id} name={s.name} />
                      <span className="truncate font-medium">{s.name}</span>
                    </div>
                  </td>
                  {GRADE_PARTS.map((p) => {
                    const hint = averageScore(items, gradePeriod(p, term));
                    const checkpoint = CHECKPOINT_OF[p];
                    const tasks =
                      checkpoint && now
                        ? checkpointScore(
                            db,
                            s.id,
                            group,
                            subjectId,
                            checkpoint,
                            now,
                          )
                        : null;
                    const quiz = testKindScore(
                      db,
                      s.id,
                      group,
                      subjectId,
                      p,
                      term,
                    );
                    const value = r[p];
                    const bad = !isValid(value);
                    return (
                      <td key={p} className="px-2 py-2.5 text-center">
                        <input
                          inputMode="numeric"
                          aria-label={`${GRADE_PART_LABEL[p]}: ${s.name}`}
                          aria-invalid={bad}
                          value={value}
                          placeholder="—"
                          onChange={(e) =>
                            setCell(
                              s.id,
                              p,
                              e.target.value.replace(/[^\d]/g, "").slice(0, 3),
                            )
                          }
                          className={`w-16 rounded-lg border bg-[#17171b] px-2 py-1.5 text-center tabular-nums outline-none transition-colors placeholder:text-blk-muted focus:border-blk-accent/60 ${
                            bad
                              ? "border-[#ff5c8a]/60 text-[#ff8fae]"
                              : "border-blk-border"
                          }`}
                        />
                        {quiz && (
                          <div
                            className="mt-1 text-[10px] leading-tight text-[#c9c9cf]"
                            title={`Результат теста с типом ${GRADE_PART_LABEL[p]}: ${quiz.tests
                              .map((t) => `«${t.title}» — ${t.score}`)
                              .join(
                                ", ",
                              )}${quiz.tests.length > 1 ? " (среднее)" : ""}`}
                          >
                            {quiz.tests.length > 1
                              ? `тесты (${quiz.tests.length}): ${quiz.score}`
                              : `тест: ${quiz.score}`}
                            {String(quiz.score) !== value && (
                              <button
                                type="button"
                                aria-label={`Подставить результат теста ${GRADE_PART_LABEL[p]}: ${s.name}`}
                                onClick={() =>
                                  setCell(s.id, p, String(quiz.score))
                                }
                                className="block w-full text-blk-accent hover:underline"
                              >
                                Подставить
                              </button>
                            )}
                          </div>
                        )}
                        {tasks && (
                          <div
                            className="mt-1 text-[10px] leading-tight text-[#c9c9cf]"
                            title={`Задания модулей ${checkpoint}: оценено или срок прошёл — ${tasks.counted} из ${tasks.total}; не сданное после срока — 0`}
                          >
                            задания {checkpoint}: {tasks.score}
                            {String(tasks.score) !== value && (
                              <button
                                type="button"
                                aria-label={`Подставить балл за задания ${checkpoint}: ${s.name}`}
                                onClick={() =>
                                  setCell(s.id, p, String(tasks.score))
                                }
                                className="block w-full text-blk-accent hover:underline"
                              >
                                Подставить
                              </button>
                            )}
                          </div>
                        )}
                        <div
                          className="mt-1 text-[10px] leading-tight text-blk-muted"
                          title={
                            hint === null
                              ? `За период ${GRADE_PART_LABEL[p]} баллов за занятия, задания и тесты нет`
                              : `Средний балл за занятия, задания и тесты за этот период: ${hint}`
                          }
                        >
                          {hint === null ? (
                            "нет баллов"
                          ) : (
                            <>
                              ср. за период: {hint}
                              {String(hint) !== value && (
                                <button
                                  type="button"
                                  onClick={() => setCell(s.id, p, String(hint))}
                                  className="block w-full text-blk-accent hover:underline"
                                >
                                  Подставить
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2.5 text-center">
                    {final === null ? (
                      <span className="text-xs text-blk-muted">—</span>
                    ) : (
                      <span className="font-semibold tabular-nums">
                        {final}{" "}
                        <span className="text-blk-accent">
                          {letter(final).letter}
                        </span>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-blk-border px-6 py-4">
        <span className="text-xs text-blk-muted">
          {changed.length
            ? `Несохранённые изменения: ${changed.length} студент(ов)`
            : "Пустая клетка — оценка ещё не выставлена"}
        </span>
        <button
          type="button"
          onClick={() => void save()}
          disabled={!changed.length || saving}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none`}
        >
          <Save className="size-4" />
          Сохранить ведомость
        </button>
      </div>
    </section>
  );
}
