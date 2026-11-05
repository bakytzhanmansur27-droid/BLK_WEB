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
import { APP_BACKGROUND, INTRO_GO_ATTR, INTRO_PLAY_ATTR } from "@/lib/pwa";
import { tr } from "@/lib/i18n";

const LETTERS = [..."Blvck"];
/** Кроссфейд заставки и приложения (мс) — то же, что --blk-intro-leave. */
const LEAVE_MS = 300;
/**
 * Данные пришли, а сборка ещё идёт — доиграть остаток за столько (мс):
 * анимации те же, только быстрее; готовый кабинет заставка не держит.
 */
const FINALE_MS = 300;
/** …но не быстрее, чем в столько раз (иначе вместо финала — мелькание). */
const MAX_FINALE_RATE = 8;
/** Без «.App» в анимациях (старый браузер) — уйти через столько (мс). */
const FALLBACK_PLAYED_MS = 2000;
/** Даже если анимации стоят (rAF не пришёл) — не держать дольше (мс). */
const MAX_PLAY_MS = 6000;

/**
 * Стили заставки — инлайн в разметке, а не в globals.css: надпись не зависит
 * от внешнего CSS и JS-бандла. Тайминги (мс от первого кадра): буквы
 * «Blvck» — 150 + i·125 (из размытия с подъёмом); блик — 700 + i·70;
 * точка падает с отскоком — 1050 (удар ≈1430, вспышка свечения); «App» —
 * 1300…1900 (данные готовы раньше — остаток доигрывается за FINALE_MS).
 * Анимации стоят на паузе до html[data-blk-intro-go] — его
 * ставит introBootScript() после первого кадра, иначе на iOS часть
 * анимации проигрывается ещё под системной заставкой.
 */
const INTRO_CSS = `
.blk-intro{
  --a:var(--color-blk-accent,#e2a8b8);
  --d:var(--blk-accent-deep,#9c7c88);
  --hl:color-mix(in srgb,var(--a) 22%,#fff);
  --blk-intro-leave:${LEAVE_MS}ms;
  position:fixed;inset:0;z-index:100;display:none;
  align-items:center;justify-content:center;
  background:${APP_BACKGROUND};
  transition:opacity var(--blk-intro-leave) cubic-bezier(.4,0,.2,1);
}
html[${INTRO_PLAY_ATTR}] .blk-intro{display:flex}
html[${INTRO_PLAY_ATTR}] .blk-intro ~ *{opacity:0}
html[${INTRO_PLAY_ATTR}] .blk-intro[data-state=leave] ~ *{
  opacity:1;transition:opacity var(--blk-intro-leave) cubic-bezier(.4,0,.2,1);
}
.blk-intro[data-state=leave]{opacity:0;pointer-events:none}
html:not([${INTRO_GO_ATTR}]) .blk-intro *,
html:not([${INTRO_GO_ATTR}]) .blk-intro *::after{animation-play-state:paused}

.blk-intro-word{
  display:flex;align-items:baseline;
  font-family:var(--font-geist-sans),system-ui,-apple-system,sans-serif;
  font-size:clamp(48px,15vw,64px);font-weight:700;line-height:1;letter-spacing:-.035em;
  transition:transform calc(var(--blk-intro-leave) + 60ms) cubic-bezier(.2,.7,.2,1);
}
.blk-intro[data-state=leave] .blk-intro-word{transform:scale(1.05)}

.blk-intro-letter{
  display:inline-block;padding:.08em 0;color:transparent;
  background-image:
    linear-gradient(100deg,transparent 40%,rgba(255,255,255,.92) 50%,transparent 60%),
    linear-gradient(176deg,var(--hl) 0%,var(--hl) 14%,var(--a) 42%,var(--d) 72%,var(--d) 84%,color-mix(in srgb,var(--a) 60%,var(--d)) 100%);
  background-size:400% 100%,100% 100%;
  background-position:100% 0,0 0;
  background-repeat:no-repeat;
  -webkit-background-clip:text;background-clip:text;
  animation:
    blk-intro-letter 560ms cubic-bezier(.16,1,.3,1) calc(150ms + var(--i) * 125ms) both,
    blk-intro-sheen 700ms cubic-bezier(.4,0,.2,1) calc(700ms + var(--i) * 70ms) both;
}
.blk-intro[data-state=wait] .blk-intro-letter{
  animation:
    blk-intro-letter 560ms cubic-bezier(.16,1,.3,1) both,
    blk-intro-sheen-loop 2200ms ease-in-out calc(var(--i) * 70ms) infinite;
}

.blk-intro-dot{
  position:relative;display:inline-block;flex:none;
  width:.22em;height:.22em;margin-left:.06em;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,var(--hl),var(--a) 55%,var(--d));
  box-shadow:0 0 .2em color-mix(in srgb,var(--a) 60%,transparent);
  transform-origin:50% 100%;
  animation:blk-intro-drop 720ms 1050ms both;
}
.blk-intro-dot::after{
  content:"";position:absolute;inset:-.45em;border-radius:50%;
  background:radial-gradient(circle,color-mix(in srgb,var(--a) 70%,transparent),transparent 65%);
  opacity:0;
  animation:blk-intro-flash 900ms ease-out 1390ms both;
}
.blk-intro[data-state=wait] .blk-intro-dot::after{
  animation:blk-intro-breathe 1600ms ease-in-out infinite;
}

.blk-intro-app{
  display:inline-block;margin-left:.1em;
  font-size:.5em;font-weight:600;letter-spacing:.01em;
  color:color-mix(in srgb,var(--a) 45%,#a8a8b0);
  animation:blk-intro-app 600ms cubic-bezier(.16,1,.3,1) 1300ms both;
}

@keyframes blk-intro-letter{
  from{opacity:0;transform:translateY(.22em);filter:blur(10px)}
  to{opacity:1;transform:none;filter:none}
}
@keyframes blk-intro-sheen{
  from{background-position:100% 0,0 0}
  to{background-position:0% 0,0 0}
}
@keyframes blk-intro-sheen-loop{
  0%{background-position:100% 0,0 0}
  45%,100%{background-position:0% 0,0 0}
}
@keyframes blk-intro-drop{
  0%{opacity:0;transform:translateY(-1.1em);animation-timing-function:cubic-bezier(.55,0,1,.45)}
  12%{opacity:1}
  52%{transform:translateY(0) scale(1.15,.8);animation-timing-function:cubic-bezier(0,.55,.45,1)}
  70%{transform:translateY(-.16em) scale(.96,1.05);animation-timing-function:cubic-bezier(.55,0,1,.45)}
  84%{transform:translateY(0) scale(1.05,.95);animation-timing-function:ease-out}
  100%{opacity:1;transform:none}
}
@keyframes blk-intro-flash{
  0%{opacity:0;transform:scale(.5)}
  30%{opacity:1;transform:scale(1.35)}
  100%{opacity:.5;transform:scale(1)}
}
@keyframes blk-intro-breathe{
  0%,100%{opacity:.5;transform:scale(1)}
  50%{opacity:.95;transform:scale(1.25)}
}
@keyframes blk-intro-app{
  from{opacity:0;transform:translateX(-.25em);filter:blur(6px)}
  to{opacity:1;transform:none;filter:none}
}
@keyframes blk-intro-fade{from{opacity:0}to{opacity:1}}

@media (prefers-reduced-motion:reduce){
  .blk-intro{--blk-intro-leave:300ms}
  .blk-intro .blk-intro-letter,
  .blk-intro[data-state=wait] .blk-intro-letter,
  .blk-intro .blk-intro-dot,
  .blk-intro .blk-intro-app{animation:blk-intro-fade 400ms ease-out 80ms both}
  .blk-intro .blk-intro-dot::after,
  .blk-intro[data-state=wait] .blk-intro-dot::after{animation:none;opacity:.5}
  .blk-intro[data-state=leave] .blk-intro-word{transform:none}
}
`;

const noopSubscribe = () => () => {};
const shouldPlay = () => document.documentElement.hasAttribute(INTRO_PLAY_ATTR);

/**
 * Заставка «Blvck.App» мобилки при холодном старте (раз за сессию). Играть
 * или нет, решает introBootScript() (lib/pwa.ts) до первой отрисовки; без
 * его решения заставка скрыта и после гидратации убирается из DOM.
 * Анимации — CSS; JS только выбирает момент ухода: сборка доиграла
 * (окончание анимации «App») и данные загружены. Данных ещё нет — надпись
 * «дышит». Уход — кроссфейд с приложением (оно — соседние элементы).
 */
export function MobileIntro() {
  const play = useSyncExternalStore(noopSubscribe, shouldPlay, () => true);
  const [done, setDone] = useState(false);
  const finish = useCallback(() => {
    const html = document.documentElement;
    html.removeAttribute(INTRO_PLAY_ATTR);
    html.removeAttribute(INTRO_GO_ATTR);
    setDone(true);
  }, []);
  if (done) return null;
  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: INTRO_CSS }} />
      {play && <IntroOverlay onDone={finish} />}
    </>
  );
}

function IntroOverlay({ onDone }: { onDone: () => void }) {
  const ready = useDataStatus().state !== "loading";
  const [played, setPlayed] = useState(false);
  const [settled, setSettled] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const appRef = useRef<HTMLSpanElement>(null);
  const leaving = played && settled;

  // Сборка доиграла: ждём конца анимации «App» (с учётом паузы до первого
  // кадра), а не таймер от гидратации — она может прийти и позже
  useEffect(() => {
    // Гидратация — страница уже на экране: запустить, если rAF не успел
    document.documentElement.setAttribute(INTRO_GO_ATTR, "");
    let alive = true;
    const markPlayed = () => alive && setPlayed(true);
    const anim = appRef.current?.getAnimations?.()[0];
    const fallback = window.setTimeout(
      markPlayed,
      anim ? MAX_PLAY_MS : FALLBACK_PLAYED_MS,
    );
    anim?.finished.then(markPlayed, markPlayed);
    return () => {
      alive = false;
      window.clearTimeout(fallback);
    };
  }, []);

  // Данные пришли: дать приложению смонтироваться и отрисоваться под
  // заставкой (два кадра + запас), чтобы кроссфейд не дёргался
  useEffect(() => {
    if (!ready) return;
    let t = 0;
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        t = window.setTimeout(() => setSettled(true), 120);
      }),
    );
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
  }, [ready]);

  // Кабинет готов, а сборка ещё идёт — ускорить все анимации заставки так,
  // чтобы «App» доиграла за FINALE_MS; её finished → played → уход
  useEffect(() => {
    if (!settled || played) return;
    const app = appRef.current?.getAnimations?.()[0];
    const end = Number(app?.effect?.getComputedTiming().endTime);
    const now = Number(app?.currentTime);
    if (!app || !Number.isFinite(end) || !Number.isFinite(now)) return;
    const remaining = end - now;
    if (remaining <= FINALE_MS) return;
    const rate = Math.min(MAX_FINALE_RATE, remaining / FINALE_MS);
    for (const a of overlayRef.current?.getAnimations({ subtree: true }) ?? [])
      a.updatePlaybackRate(rate);
  }, [settled, played]);

  useEffect(() => {
    if (!leaving) return;
    const t = window.setTimeout(onDone, LEAVE_MS + 60);
    return () => window.clearTimeout(t);
  }, [leaving, onDone]);

  return (
    <div
      ref={overlayRef}
      role="status"
      aria-label={tr("common.mobile_intro.blvck_app_zagruzka")}
      className="blk-intro"
      data-state={leaving ? "leave" : played ? "wait" : "in"}
    >
      <p aria-hidden className="blk-intro-word">
        {LETTERS.map((ch, i) => (
          <span
            key={i}
            className="blk-intro-letter"
            style={{ "--i": i } as CSSProperties}
          >
            {ch}
          </span>
        ))}
        <span className="blk-intro-dot" />
        <span ref={appRef} className="blk-intro-app">
          App
        </span>
      </p>
    </div>
  );
}
