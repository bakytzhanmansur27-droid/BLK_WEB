/**
 * Единая балльно-рейтинговая шкала (кредитная технология РК).
 * Используется и в кабинете студента (GPA), и в отчетах преподавателя.
 */
export const GRADE_SCALE = [
  { letter: "A", min: 95, points: 4.0 },
  { letter: "A-", min: 90, points: 3.67 },
  { letter: "B+", min: 85, points: 3.33 },
  { letter: "B", min: 80, points: 3.0 },
  { letter: "B-", min: 75, points: 2.67 },
  { letter: "C+", min: 70, points: 2.33 },
  { letter: "C", min: 65, points: 2.0 },
  { letter: "C-", min: 60, points: 1.67 },
  { letter: "D+", min: 55, points: 1.33 },
  { letter: "D", min: 50, points: 1.0 },
  { letter: "F", min: 0, points: 0 },
] as const;

/** Минимальный итог для зачета дисциплины. */
export const PASS_SCORE = 50;
/** Итог «хорошо и отлично» — для показателя качества знаний. */
export const QUALITY_SCORE = 75;

export function letter(score: number): { letter: string; points: number } {
  const row = GRADE_SCALE.find((r) => score >= r.min) ?? GRADE_SCALE.at(-1)!;
  return { letter: row.letter, points: row.points };
}

/** Итог = 30% РК1 + 30% РК2 + 40% экзамен. */
export function finalScore(g: { rk1: number; rk2: number; exam: number }) {
  return Math.round(g.rk1 * 0.3 + g.rk2 * 0.3 + g.exam * 0.4);
}

/** Семестр ведомости (grades.semester) — как в демо-данных. */
export const CURRENT_SEMESTER = 1;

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

export const GRADE_PART_LABEL: Record<GradePart, string> = {
  rk1: "РК1",
  rk2: "РК2",
  exam: "Экзамен",
};

/**
 * Период, за который подсказывается средний балл (недели семестра от
 * SEMESTER_START): РК1 — 1–7, РК2 — 8–15, экзамен — весь семестр.
 */
export const GRADE_PERIOD_WEEKS: Record<GradePart, [number, number]> = {
  rk1: [1, 7],
  rk2: [8, 15],
  exam: [1, 15],
};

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
 * «Есть задолженности» — итог ниже PASS_SCORE после экзамена;
 * «Отличник» — все итоги ≥ 90 (A-/A); «Хорошист» — все ≥ 75 (не ниже B-).
 * Оценок нет или средние результаты — бейджа нет (null).
 */
export function academicStanding(
  rows: { final: number; exam: number }[],
): Standing | null {
  if (!rows.length) return null;
  if (rows.some((r) => r.exam > 0 && r.final < PASS_SCORE))
    return { label: "Есть задолженности", tone: "debt" };
  if (rows.every((r) => r.final >= EXCELLENT_SCORE))
    return { label: "Отличник", tone: "excellent" };
  if (rows.every((r) => r.final >= QUALITY_SCORE))
    return { label: "Хорошист", tone: "good" };
  return null;
}

/** Проценты посещаемости округляются вниз — показатель не завышается. */
export function attendancePercent(attended: number, total: number) {
  return total ? Math.floor((attended / total) * 100) : 0;
}
