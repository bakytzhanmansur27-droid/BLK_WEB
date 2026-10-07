"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import { useDataStatus } from "@/lib/data/provider";

const WORD = "Blvck.App";
const DOT = WORD.indexOf(".");
/** Пауза после последней буквы, перед растворением (мс). */
const PAUSE_MS = 520;
const PAUSE_REDUCED_MS = 400;
/** Растворение — то же, что transition в globals.css (.blk-intro). */
const LEAVE_MS = 380;

const noopSubscribe = () => () => {};
const shouldPlay = () =>
  document.documentElement.getAttribute("data-blk-intro") === "play";

/**
 * Заставка «Blvck.App» мобилки при холодном старте. Играть или нет, решает
 * introBootScript() (lib/pwa.ts) до первой отрисовки; без его решения
 * заставка скрыта CSS и после гидратации убирается из DOM. Анимации — CSS
 * (globals.css, .blk-intro*), тут только момент ухода: доиграла и данные
 * загружены; данных ещё нет — надпись держится, точка пульсирует.
 */
export function MobileIntro() {
  const play = useSyncExternalStore(noopSubscribe, shouldPlay, () => true);
  const [done, setDone] = useState(false);
  const finish = useCallback(() => {
    document.documentElement.removeAttribute("data-blk-intro");
    setDone(true);
  }, []);
  if (!play || done) return null;
  return <IntroOverlay onDone={finish} />;
}

function IntroOverlay({ onDone }: { onDone: () => void }) {
  const ready = useDataStatus().state !== "loading";
  const [played, setPlayed] = useState(false);
  const lastRef = useRef<HTMLSpanElement>(null);
  const leaving = played && ready;

  // Буквы анимирует CSS с начала разбора страницы, гидратация может прийти
  // позже — паузу отсчитываем от конца анимации последней буквы
  useEffect(() => {
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const pause = reduced ? PAUSE_REDUCED_MS : PAUSE_MS;
    let wait = 900 + pause;
    const timing = lastRef.current
      ?.getAnimations?.()[0]
      ?.effect?.getComputedTiming();
    if (timing && typeof timing.endTime === "number") {
      wait =
        Math.max(0, timing.endTime - Number(timing.localTime ?? 0)) + pause;
    }
    const t = window.setTimeout(() => setPlayed(true), wait);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(onDone, LEAVE_MS + 40);
    return () => window.clearTimeout(t);
  }, [leaving, onDone]);

  return (
    <div
      role="status"
      aria-label="Blvck.App — загрузка"
      data-state={leaving ? "leave" : played ? "wait" : "in"}
      className="blk-intro fixed inset-0 z-[100] items-center justify-center bg-[#0a0a0c]"
    >
      <p
        aria-hidden
        className="blk-intro-word text-[44px] leading-none font-bold tracking-tight text-[#fbeef2]"
      >
        {[...WORD].map((ch, i) => (
          <span
            key={i}
            ref={i === WORD.length - 1 ? lastRef : undefined}
            className={
              i === DOT
                ? "blk-intro-letter blk-intro-dot text-blk-accent"
                : "blk-intro-letter"
            }
            style={{ "--i": i } as CSSProperties}
          >
            {ch}
          </span>
        ))}
      </p>
    </div>
  );
}
