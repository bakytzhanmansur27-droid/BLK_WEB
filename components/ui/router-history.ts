/**
 * Состояние роутера Next в записях истории, которые пишем сами (экраны
 * мобилки, Blink). На popstate Next перезагружает страницу, если у записи
 * есть state, но нет его отметки __NA; запись без state (null) он пропускает.
 * Такая запись появляется после перехода по якорю (ссылка с #, push с
 * #schedule): её state — null, и записать в неё наши ключи без __NA —
 * перезагрузка на следующем «Назад» / «Вперёд». Поэтому отметку роутера
 * запоминаем с записи, где она есть, и подставляем в записи без неё —
 * у кабинета один маршрут, дерево роутера то же.
 */
const NA = "__NA";
const TREE = "__PRIVATE_NEXTJS_INTERNALS_TREE";

type State = Record<string, unknown>;

let known: State | null = null;

/** Запомнить состояние роутера текущей записи, если оно там есть. */
export function rememberRouterState() {
  if (typeof window === "undefined") return;
  const current = window.history.state as State | null;
  if (current?.[NA]) known = { [NA]: current[NA], [TREE]: current[TREE] };
}

/**
 * Состояние для pushState / replaceState: текущее + next, с отметкой роутера.
 * Без известной отметки — как есть (Next сам допишет её из текущей записи).
 */
export function routerState(next: State): State {
  rememberRouterState();
  const base = { ...((window.history.state as State | null) ?? {}), ...next };
  if (base[NA] || !known) return base;
  return { ...known, ...base };
}
