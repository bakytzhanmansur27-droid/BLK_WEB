/** html-атрибут: облегчённый режим стекла (app/glass.css). */
export const GLASS_LITE_ATTR = "data-glass-lite";

/**
 * Условие облегчённого режима (JS-выражение), разбор — docs/glass-redesign.md:
 * системное уменьшение движения или прозрачности либо слабое устройство
 * Chromium: память ≤ 4 ГБ или сенсорный экран и ядер ≤ 4.
 *
 * hardwareConcurrency смотрим только рядом с deviceMemory, то есть в Chromium.
 * Safari deviceMemory не отдаёт, а число ядер занижает (2–4 на новых iPhone):
 * по нему любой iPhone выглядел бы слабым.
 */
const GLASS_LITE =
  'matchMedia("(prefers-reduced-motion: reduce)").matches||matchMedia("(prefers-reduced-transparency: reduce)").matches||(function(n){var m=n.deviceMemory;return m>0&&(m<=4||(n.hardwareConcurrency>0&&n.hardwareConcurrency<=4&&matchMedia("(pointer: coarse)").matches))})(navigator)';

/**
 * До первой отрисовки (в <head>): атрибут облегчённого режима. Переключателя
 * у пользователя нет. Вне кабинетов студента атрибут ни на что не влияет.
 */
export function glassBootScript() {
  const attr = JSON.stringify(GLASS_LITE_ATTR);
  return `try{if(${GLASS_LITE})document.documentElement.setAttribute(${attr},"")}catch(e){}`;
}
