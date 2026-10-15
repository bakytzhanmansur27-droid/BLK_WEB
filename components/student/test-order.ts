import type { TestOrder } from "@/lib/data/api";
import type { ActiveTest } from "./data";

/**
 * Тест в порядке студента: вопросы и варианты переставлены, toOriginal /
 * toDisplay — индекс варианта показа ↔ исходный. null — порядок не подходит
 * к тесту (нет, старая попытка) — показываем исходный.
 */
export function shuffled(test: ActiveTest, order: TestOrder | null) {
  if (!order || order.length !== test.questions.length) return null;
  const byId = new Map(test.questions.map((q) => [q.id, q]));
  const perms = new Map<string, number[]>();
  for (const { q, o } of order) {
    const question = byId.get(q);
    if (
      !question ||
      perms.has(q) ||
      !Array.isArray(o) ||
      o.length !== question.options.length ||
      [...o].sort((a, b) => a - b).some((v, i) => v !== i)
    )
      return null;
    perms.set(q, o);
  }
  return {
    test: {
      ...test,
      questions: order.map(({ q, o }) => {
        const question = byId.get(q)!;
        return { ...question, options: o.map((i) => question.options[i]) };
      }),
    },
    toOriginal: (q: string, shown: number) => perms.get(q)?.[shown] ?? shown,
    toDisplay: (q: string, original: number) => {
      const i = perms.get(q)?.indexOf(original) ?? -1;
      return i === -1 ? original : i;
    },
  };
}
