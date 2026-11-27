import { isOverdue, type Assignment } from "@/components/student/data";
import { tr } from "@/lib/i18n";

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
      ? tr("common.course_pending.min", { max: Math.max(1, Math.round(abs / 60_000)) })
      : abs < 86_400_000
        ? tr("common.course_pending.ch", { round: Math.round(abs / 3_600_000) })
        : tr("common.course_pending.dn", { floor: Math.floor(abs / 86_400_000) });
  return ms >= 0 ? tr("common.student_pending.ostalos", { value }) : tr("common.course_pending.prosrocheno_na", { value });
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
