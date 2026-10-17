import { isOverdue, type Assignment } from "@/components/student/data";

/**
 * Сроки заданий студента — отдельно от экрана «Учёба» (study-screen.tsx):
 * Главная и шапка мобилки считают их, пока код экрана ещё не загружен.
 */

/** «осталось 2 дн.», «осталось 5 ч», «просрочено на 3 дн.» */
export function timeLeft(deadlineAt: string, now: Date) {
  const ms = Date.parse(deadlineAt) - now.getTime();
  const abs = Math.abs(ms);
  const value =
    abs < 3_600_000
      ? `${Math.max(1, Math.round(abs / 60_000))} мин`
      : abs < 86_400_000
        ? `${Math.round(abs / 3_600_000)} ч`
        : `${Math.floor(abs / 86_400_000)} дн.`;
  return ms >= 0 ? `осталось ${value}` : `просрочено на ${value}`;
}

/** Несданные задания: сначала просроченные, затем по ближайшему сроку. */
export function pendingByUrgency(assignments: Assignment[], now: Date | null) {
  return assignments
    .filter((a) => a.status === "Не сдано" || a.status === "Загрузка")
    .sort((a, b) => {
      const lateA = isOverdue(a, now) ? 0 : 1;
      const lateB = isOverdue(b, now) ? 0 : 1;
      return (
        lateA - lateB || Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt)
      );
    });
}
