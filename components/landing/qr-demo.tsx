import { Check, Clock3, QrCode, ScanLine } from "lucide-react";
import type { LandingText } from "./content";
import s from "./landing.module.css";

/**
 * Мини-демо «QR-посещаемость»: студент сканирует QR — в журнале
 * преподавателя у него появляется «Присутствует», счётчик 17 → 18.
 * Всё — CSS-анимация одного цикла (общая длительность у всех элементов,
 * поэтому они синхронны); играет, только пока демо на экране
 * (data-playing ставит LandingFx).
 */

// Узор QR — детерминированный (одинаков на сервере и в браузере)
const QR_SIZE = 25;
const QR_CELLS = (() => {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const finder = (x: number, y: number) =>
    [
      [0, 0],
      [QR_SIZE - 7, 0],
      [0, QR_SIZE - 7],
    ].some(
      ([fx, fy]) => x >= fx - 1 && x <= fx + 7 && y >= fy - 1 && y <= fy + 7,
    );
  const runs: string[] = [];
  for (let y = 0; y < QR_SIZE; y++) {
    let x = 0;
    while (x < QR_SIZE) {
      if (!finder(x, y) && rnd() > 0.52) {
        let w = 1;
        while (x + w < QR_SIZE && !finder(x + w, y) && rnd() > 0.45) w++;
        runs.push(`M${x} ${y}h${w}v1h-${w}z`);
        x += w;
      }
      x++;
    }
  }
  return runs.join("");
})();

function Finder({ x, y }: { x: number; y: number }) {
  return (
    <g>
      <rect
        x={x + 0.5}
        y={y + 0.5}
        width="6"
        height="6"
        rx="1.4"
        fill="none"
        stroke="currentColor"
      />
      <rect
        x={x + 2}
        y={y + 2}
        width="3"
        height="3"
        rx="0.7"
        fill="currentColor"
      />
    </g>
  );
}

function QrArt({ className }: { className?: string }) {
  return (
    <svg
      viewBox={`-1 -1 ${QR_SIZE + 2} ${QR_SIZE + 2}`}
      className={className}
      aria-hidden
    >
      <path d={QR_CELLS} fill="currentColor" />
      <Finder x={0} y={0} />
      <Finder x={QR_SIZE - 7} y={0} />
      <Finder x={0} y={QR_SIZE - 7} />
    </svg>
  );
}

const ROSTER = [
  {
    name: "Айгерим Нурланова",
    initials: "АН",
    state: "present",
    time: "09:48",
  },
  { name: "Алихан Жумабеков", initials: "АЖ", state: "live", time: "09:51" },
  { name: "Мадина Ермекова", initials: "МЕ", state: "present", time: "09:49" },
  { name: "Тимур Ахметов", initials: "ТА", state: "late", time: "10:07" },
  { name: "Дана Касымова", initials: "ДК", state: "present", time: "09:50" },
] as const;

export function QrDemo({ t }: { t: LandingText["attendance"]["demo"] }) {
  return (
    <div className={s.qrStage} data-play role="img" aria-label={t.label}>
      {/* Журнал преподавателя */}
      <div className={`${s.glass} ${s.journal}`}>
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 pt-5 pb-4">
          <div className="min-w-0">
            <p className="text-[13px] text-[#8a8a93]">{t.journal}</p>
            <p className="mt-1 text-[17px] font-semibold text-[#f3f3f5]">
              {t.subject}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[12px] text-[#c9c9cf]">
            <span className={s.liveDot} />
            Live
          </div>
        </div>
        <ul className="px-2 py-2">
          {ROSTER.map((r) => (
            <li
              key={r.name}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 ${r.state === "live" ? s.rowLive : ""}`}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#1f1f24] text-[11px] font-semibold text-[#c9c9cf]">
                {r.initials}
              </span>
              <span className="min-w-0 flex-1 truncate text-[14px] text-[#e4e4e8]">
                {r.name}
              </span>
              {r.state === "live" ? (
                <span className={s.pillSwap}>
                  <span className={`${s.pill} ${s.pillWait}`}>{t.waiting}</span>
                  <span className={`${s.pill} ${s.pillOk} ${s.pillIn}`}>
                    <Check className="size-3.5" strokeWidth={3} />
                    {r.time}
                  </span>
                </span>
              ) : r.state === "late" ? (
                <span className={`${s.pill} ${s.pillLate}`}>
                  <Clock3 className="size-3.5" />
                  {r.time}
                </span>
              ) : (
                <span className={`${s.pill} ${s.pillOk}`}>
                  <Check className="size-3.5" strokeWidth={3} />
                  {r.time}
                </span>
              )}
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-5 py-3.5 text-[13px] text-[#8a8a93]">
          <span className="flex items-center gap-1.5 whitespace-nowrap">
            <QrCode className="size-4" /> {t.qr}
          </span>
          <span className="whitespace-nowrap tabular-nums">
            {t.counted[0]}
            <span className={s.countSwap}>
              <span className={s.countOld}>17</span>
              <span className={s.countNew}>18</span>
            </span>
            {t.counted[1]}
          </span>
        </div>
      </div>

      {/* Телефон студента */}
      <div className={s.phone}>
        <div className={s.phoneScreen}>
          <div className={s.island} />
          <p className="mt-12 px-3 text-center text-[13px] text-[#8a8a93]">
            {t.aim}
          </p>
          <div className={s.viewfinder}>
            <QrArt className={s.qrArt} />
            <span className={s.scanLine} />
            <span className={`${s.corner} ${s.cTl}`} />
            <span className={`${s.corner} ${s.cTr}`} />
            <span className={`${s.corner} ${s.cBl}`} />
            <span className={`${s.corner} ${s.cBr}`} />
          </div>
          <div className="mt-6 flex items-center justify-center gap-2 text-[13px] text-[#c9c9cf]">
            <ScanLine className="size-4 text-[#e2a8b8]" /> {t.scanning}
          </div>
          <div className={s.success}>
            <span className={s.successRing}>
              <Check className="size-7" strokeWidth={3} />
            </span>
            <p className="mt-4 text-[17px] font-semibold text-[#f3f3f5]">
              {t.done}
            </p>
            <p className="mt-1 text-[13px] text-[#8a8a93]">{t.doneNote}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
