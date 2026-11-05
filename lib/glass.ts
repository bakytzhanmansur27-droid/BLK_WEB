/** html-атрибут: облегчённый режим стекла (app/glass.css). */
export const GLASS_LITE_ATTR = "data-glass-lite";

/**
 * Условие облегчённого режима (JS-выражение): уменьшение движения или
 * прозрачности в системе, память ≤ 4 ГБ, сенсорный экран и ядер ≤ 4. На ПК
 * мало ядер — не повод: видеокарте хватает, а у Safari deviceMemory нет вовсе.
 */
const GLASS_LITE =
  'matchMedia("(prefers-reduced-motion: reduce)").matches||matchMedia("(prefers-reduced-transparency: reduce)").matches||(function(n){return (n.deviceMemory>0&&n.deviceMemory<=4)||(n.hardwareConcurrency>0&&n.hardwareConcurrency<=4&&matchMedia("(pointer: coarse)").matches)})(navigator)';

/**
 * До первой отрисовки (в <head>): атрибут облегчённого режима. Переключателя
 * у пользователя нет. Вне кабинетов студента атрибут ни на что не влияет.
 */
export function glassBootScript() {
  const attr = JSON.stringify(GLASS_LITE_ATTR);
  return `try{if(${GLASS_LITE})document.documentElement.setAttribute(${attr},"")}catch(e){}`;
}
