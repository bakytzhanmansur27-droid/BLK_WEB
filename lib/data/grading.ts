import { institution, weightedFinal } from "./institution";
import { tr, lazyMap } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/**
 * Шкала букв из настроек учреждения (по умолчанию — казахстанская A…F).
 * Используется и в кабинете студента (GPA), и в отчетах преподавателя.
 */
export const gradeScale = () => institution().scale;

/** Минимальный итог для зачета — нижняя граница первой буквы с GPA > 0 (D = 50). */
export function passScore() {
  const passing = gradeScale().filter((r) => r.points > 0);
  return passing.at(-1)?.min ?? 50;
}
/** Итог «хорошо и отлично» — для показателя качества знаний (настройки учреждения). */
export const qualityScore = () => institution().qualityScore;

/** Посещаемость ниже этого % — группа риска (настройки учреждения; 0 — не учитывать). */
export const attendanceMin = () => institution().attendanceMin;

export function letter(score: number): { letter: string; points: number } {
  const scale = gradeScale();
  const row = scale.find((r) => score >= r.min) ?? scale.at(-1)!;
  return { letter: row.letter, points: row.points };
}

/**
 * Итог по долям из настроек учреждения (по умолчанию 30/30/40) — как
 * public.grade_final() в базе. Формула «рейтинг допуска» хранится с равными
 * долями РК1 и РК2, поэтому считается так же.
 */
export function finalScore(g: { rk1: number; rk2: number; exam: number }) {
  return weightedFinal(g, institution().weights);
}

/** Подпись формулы итога для экранов. */
export function finalFormulaLabel() {
  const { weights: w, formula } = institution();
  const pct = (v: number) => `${String(v).replace(".", ",")}%`;
  return formula === "admission"
    ? tr("errors.grading.itog_reytinga_dopuska_rk1_rk2", { pct: pct(w.rk1 + w.rk2), pct2: pct(w.exam) })
    : tr("errors.grading.itog_rk1_rk2_ekzamen", { pct: pct(w.rk1), pct2: pct(w.rk2), pct3: pct(w.exam) });
}

/**
 * Текущий средний — простое среднее текущих баллов (занятия, задания,
 * тесты), округлённое; null — баллов нет (не 0).
 */
export function currentAverage(items: { score: number }[]): number | null {
  return items.length
    ? Math.round(items.reduce((a, i) => a + i.score, 0) / items.length)
    : null;
}

/** Итог — только когда выставлены РК1, РК2 и экзамен; иначе null. */
export function gradeFinal(g: {
  rk1: number | null;
  rk2: number | null;
  exam: number | null;
}): number | null {
  return g.rk1 === null || g.rk2 === null || g.exam === null
    ? null
    : finalScore({ rk1: g.rk1, rk2: g.rk2, exam: g.exam });
}

/** Колонки ведомости. */
export const GRADE_PARTS = ["rk1", "rk2", "exam"] as const;
export type GradePart = (typeof GRADE_PARTS)[number];

export const GRADE_PART_LABEL: Record<GradePart, string> = lazyMap(() => ({
  rk1: valueLabel("РК1"),
  rk2: valueLabel("РК2"),
  exam: valueLabel("Экзамен"),
}));

/**
 * Период, за который подсказывается средний балл (недели от начала текущего
 * семестра, недели РК — из настроек): РК1 — 1…неделя РК1, РК2 — следующая…
 * неделя РК2, экзамен — весь период (по умолчанию 1–7, 8–15, 1–15).
 */
export function gradePeriodWeeks(): Record<GradePart, [number, number]> {
  const { rk1Week, rk2Week } = institution();
  return { rk1: [1, rk1Week], rk2: [rk1Week + 1, rk2Week], exam: [1, rk2Week] };
}

type GradeParts = Record<GradePart, number | null>;

/**
 * Минимальный балл, который нужно получить на каждой невыставленной части,
 * чтобы итог дал букву не ниже points. Перебор 0–100 через finalScore и
 * letter — формулы не дублируются. null — недостижимо даже со 100;
 * 0 — уже гарантировано.
 */
export function minScoreForLetter(g: GradeParts, points: number) {
  for (let x = 0; x <= 100; x++) {
    const final = finalScore({
      rk1: g.rk1 ?? x,
      rk2: g.rk2 ?? x,
      exam: g.exam ?? x,
    });
    if (letter(final).points >= points) return x;
  }
  return null;
}

export type GradeInsight = {
  /** Невыставленные части — на них нужен балл */
  missing: GradePart[];
  /** Лучшая буква шкалы (A) и нужный для неё балл; null — недостижима */
  top: { letter: string; need: number | null };
  /** Лучшая достижимая буква, когда top недостижима */
  best: { letter: string; need: number } | null;
};

/**
 * Подсказка «что нужно для буквы»: для A — минимум на оставшихся частях;
 * если A недостижима — лучшая достижимая буква. null — итог уже выставлен.
 */
export function gradeInsight(g: GradeParts): GradeInsight | null {
  const missing = GRADE_PARTS.filter((p) => g[p] === null);
  if (!missing.length) return null;
  const [first, ...rest] = gradeScale();
  const need = minScoreForLetter(g, first.points);
  let best: GradeInsight["best"] = null;
  // Только буквы с GPA > 0: «лучшая достижимая F» — не подсказка
  if (need === null)
    for (const row of rest.filter((r) => r.points > 0)) {
      const n = minScoreForLetter(g, row.points);
      if (n !== null) {
        best = { letter: row.letter, need: n };
        break;
      }
    }
  return { missing, top: { letter: first.letter, need }, best };
}

/** GPA — средний балл буквенных оценок, взвешенный по кредитам. */
export function computeGpa(rows: { credits: number; final: number }[]) {
  const credits = rows.reduce((a, r) => a + r.credits, 0);
  const points = rows.reduce(
    (a, r) => a + letter(r.final).points * r.credits,
    0,
  );
  return credits ? points / credits : 0;
}

/** Итог «отлично» (A-/A) — для статуса «Отличник». */
export const EXCELLENT_SCORE = 90;

export type Standing = {
  label: "Отличник" | "Хорошист" | "Есть задолженности";
  tone: "excellent" | "good" | "debt";
};

/**
 * Статус успеваемости для бейджа — по дисциплинам с оценками:
 * «Есть задолженности» — итог ниже passScore() после экзамена;
 * «Отличник» — все итоги ≥ 90 (A-/A); «Хорошист» — все ≥ qualityScore() (по умолчанию 75, B-).
 * Оценок нет или средние результаты — бейджа нет (null).
 */
export function academicStanding(
  rows: { final: number; exam: number }[],
): Standing | null {
  if (!rows.length) return null;
  if (rows.some((r) => r.exam > 0 && r.final < passScore()))
    return { label: "Есть задолженности", tone: "debt" };
  if (rows.every((r) => r.final >= EXCELLENT_SCORE))
    return { label: "Отличник", tone: "excellent" };
  if (rows.every((r) => r.final >= qualityScore()))
    return { label: "Хорошист", tone: "good" };
  return null;
}

/** Проценты посещаемости округляются вниз — показатель не завышается. */
export function attendancePercent(attended: number, total: number) {
  return total ? Math.floor((attended / total) * 100) : 0;
}

/** Максимальный GPA — у верхней буквы шкалы (по умолчанию 4.00). */
export const maxGpa = () => gradeScale()[0]?.points ?? 4;
