"use client";

import { BookCheck, ChevronDown, Info, Save } from "lucide-react";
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

/** Подсказка под клеткой ведомости. */
type Hint = {
  key: string;
  /** «тест», «задания РК1», «ср. за период» */
  label: string;
  value: number;
  /** Подробности — во всплывающей подсказке */
  title: string;
};

/**
 * Подсказки клетки по приоритету: тест этого типа → задания модулей →
 * средний за период. Нет значения или 0 — не показываем.
 */
function cellHints(
  part: GradePart,
  quiz: { score: number; tests: { title: string; score: number }[] } | null,
  tasks: { score: number; counted: number; total: number } | null,
  average: number | null,
): Hint[] {
  const checkpoint = CHECKPOINT_OF[part];
  const hints: (Hint | null)[] = [
    quiz && {
      key: "test",
      label: quiz.tests.length > 1 ? `тесты (${quiz.tests.length})` : "тест",
      value: quiz.score,
      title: `Результат теста с типом ${GRADE_PART_LABEL[part]}: ${quiz.tests
        .map((t) => `«${t.title}» — ${t.score}`)
        .join(", ")}${quiz.tests.length > 1 ? " (среднее)" : ""}`,
    },
    tasks && {
      key: "tasks",
      label: `задания ${checkpoint}`,
      value: tasks.score,
      title: `Задания модулей ${checkpoint}: оценено или срок прошёл — ${tasks.counted} из ${tasks.total}; не сданное после срока — 0`,
    },
    average !== null
      ? {
          key: "average",
          label: "ср. за период",
          value: average,
          title: `Средний балл за занятия, задания и тесты за период ${GRADE_PART_LABEL[part]}`,
        }
      : null,
  ];
  return hints.filter((h): h is Hint => !!h && h.value > 0);
}

/** Одна строка-подсказка; остальные — в списке по ChevronDown. */
function CellHints({
  hints,
  value,
  student,
  open,
  onToggle,
  onPick,
}: {
  hints: Hint[];
  value: string;
  student: string;
  open: boolean;
  onToggle: () => void;
  onPick: (value: number) => void;
}) {
  if (!hints.length) return null;
  const [main, ...rest] = hints;
  const pick = (h: Hint) =>
    String(h.value) !== value && (
      <button
        type="button"
        aria-label={`Подставить ${h.label} ${h.value}: ${student}`}
        onClick={() => onPick(h.value)}
        className="block w-full text-blk-accent hover:underline"
      >
        Подставить
      </button>
    );
  return (
    <div className="mt-1 text-[10px] leading-tight text-[#c9c9cf]">
      <div className="flex items-center justify-center gap-0.5">
        <span title={main.title}>
          {main.label}: {main.value}
        </span>
        {rest.length > 0 && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={`Другие подсказки (${rest.length}): ${student}`}
            title="Другие подсказки"
            onClick={onToggle}
            className="rounded text-blk-muted transition-colors hover:text-blk-accent"
          >
            <ChevronDown
              className={`size-3 transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>
        )}
      </div>
      {pick(main)}
      {open && rest.length > 0 && (
        <ul className="mx-auto mt-1 w-max rounded-lg border border-blk-border bg-[#17171b] px-2 py-1 text-blk-muted">
          {rest.map((h) => (
            <li key={h.key} className="py-0.5" title={h.title}>
              {h.label}: {h.value}
              {pick(h)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Последний день, когда ещё открыт прошлый семестр (= grade_term_open() в базе). */
const graceLastDay = () =>
  isoDate(addDays(parseIsoDate(semesterStart()), GRADE_GRACE_DAYS - 1));

/**
 * Ведомость преподавателя: РК1, РК2 и экзамен по своей дисциплине у группы
 * за текущий семестр; первые GRADE_GRACE_DAYS дней нового семестра — ещё и
 * за прошлый (экзамены сессии). Под клеткой — одна подсказка с «Подставить»
 * (поле заполняется, решение и сохранение — за преподавателем) по приоритету:
 * тест этого типа (testKindScore: РК1, РК2, экзамен и сессия → «Экзамен») →
 * задания модулей с контрольной точкой (checkpointScore, у РК1 / РК2) →
 * средний балл за занятия, задания и тесты за период колонки. Остальные —
 * в списке по ChevronDown (cellHints / CellHints).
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
  /** Открытый список остальных подсказок: «студент|колонка» */
  const [openHints, setOpenHints] = useState<string | null>(null);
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

      <p className="flex items-center gap-1.5 px-6 pt-4 text-xs text-blk-muted">
        <span className="truncate">
          Под клеткой — подсказка; «Подставить» только заполняет поле, оценку
          решаете вы. {finalFormulaLabel()}.
        </span>
        <span
          tabIndex={0}
          role="img"
          aria-label="Как считаются подсказки"
          title={`Подсказка по приоритету: результат теста этого типа (РК1, РК2; «Экзамен» и «Сессия» — в колонку «Экзамен») → задания модулей с контрольной точкой (РК1, РК2) → средний балл за занятия, задания и тесты за период колонки (РК1: ${periodText(term).rk1}; РК2: ${periodText(term).rk2}; экзамен: ${periodText(term).exam}). Остальные — по стрелке рядом. Подсказки с нулём не показываются.${terms.length > 1 ? ` Прошлый семестр открыт для правок по ${formatShortDate(graceLastDay())} включительно — дальше через администратора.` : ""}`}
          className="shrink-0 cursor-help text-blk-muted outline-none hover:text-blk-accent focus-visible:text-blk-accent"
        >
          <Info className="size-3.5" />
        </span>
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
                        <CellHints
                          hints={cellHints(p, quiz, tasks, hint)}
                          value={value}
                          student={s.name}
                          open={openHints === `${s.id}|${p}`}
                          onToggle={() =>
                            setOpenHints((cur) =>
                              cur === `${s.id}|${p}` ? null : `${s.id}|${p}`,
                            )
                          }
                          onPick={(v) => setCell(s.id, p, String(v))}
                        />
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
