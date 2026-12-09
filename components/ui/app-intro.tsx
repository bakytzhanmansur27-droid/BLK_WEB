"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { BlkMark } from "@/components/brand/BlkMark";
import { useDataStatus } from "@/lib/data/provider";
import {
  APP_BACKGROUND,
  INTRO_GO_ATTR,
  INTRO_OUT_ATTR,
  INTRO_PLAY_ATTR,
} from "@/lib/pwa";
import { tr } from "@/lib/i18n";
import { BRAND } from "@/lib/data/institution";

/** Уход: масштаб 1 → 0.96 и затухание (мс) — то же, что --leave. */
const LEAVE_MS = 250;
/** Каскад кабинета: задержка шага и длительность элемента, всего до 400 мс. */
const CASCADE_STEP_MS = 50;
const CASCADE_ITEM_MS = 200;
const CASCADE_MS = 4 * CASCADE_STEP_MS + CASCADE_ITEM_MS;
/** Основная анимация заканчивается здесь: раньше кабинет не показываем. */
const PLAYED_MS = 1250;
/** prefers-reduced-motion: статичное слово с фоном. */
const STATIC_MS = 300;
/** Анимации стоят (rAF не пришёл) — не держать дольше (мс). */
const MAX_PLAY_MS = 3000;
/** Полоса: длинная анимация, готовые данные дожимают её за столько (мс). */
const FILL_MS = 5000;
const FILL_FINISH_MS = 200;

/**
 * Стили — инлайн в разметке первого ответа: заставка не ждёт внешний CSS и
 * JS-бандл. Тайминги (мс от первого кадра): фон 0–350, слово 100–750 (из
 * размытия в резкость), точка 750–1150, блик по слову и «App» — до 1250.
 * Единственный неон на экране — точка. Анимации стоят на паузе до
 * html[data-blk-intro-go]: его ставит introBootScript() после первого кадра,
 * иначе на iOS часть анимации проигрывается под системной заставкой.
 * Облегчённый режим (html[data-glass-lite]) — без размытия и блика.
 */
const INTRO_CSS = `
.blk-intro{
  --a:var(--color-blk-accent,${BRAND.accent});
  --leave:${LEAVE_MS}ms;
  --ease:cubic-bezier(.2,.8,.2,1);
  position:fixed;inset:0;z-index:100;display:none;
  align-items:center;justify-content:center;
  background:${APP_BACKGROUND};
  transition:opacity var(--leave) ease-out;
}
html[${INTRO_PLAY_ATTR}] .blk-intro{display:flex}
.blk-intro[data-state=leave]{opacity:0;pointer-events:none}
html:not([${INTRO_GO_ATTR}]) .blk-intro,
html:not([${INTRO_GO_ATTR}]) .blk-intro *,
html:not([${INTRO_GO_ATTR}]) .blk-intro::before{animation-play-state:paused}

.blk-intro::before{
  content:"";position:absolute;inset:0;pointer-events:none;
  background:
    radial-gradient(250px 250px at 10% 18%,color-mix(in srgb,var(--a) 20%,transparent),transparent 72%),
    radial-gradient(250px 250px at 92% 54%,rgba(120,140,220,.22),transparent 72%),
    radial-gradient(230px 230px at 15% 76%,color-mix(in srgb,var(--a) 13%,transparent),transparent 72%),
    radial-gradient(220px 200px at 72% 96%,rgba(170,175,210,.16),transparent 72%);
  animation:blk-intro-fade 350ms ease-out both;
}
@media (min-width:768px){
  .blk-intro::before{
    background:
      radial-gradient(520px 440px at 10% 14%,color-mix(in srgb,var(--a) 17%,transparent),transparent 72%),
      radial-gradient(520px 460px at 90% 50%,rgba(120,140,220,.22),transparent 72%),
      radial-gradient(560px 360px at 33% 96%,color-mix(in srgb,var(--a) 12%,transparent),transparent 72%),
      radial-gradient(440px 280px at 70% 98%,rgba(170,175,210,.16),transparent 72%);
  }
}

.blk-intro-box{
  position:relative;display:flex;flex-direction:column;align-items:center;gap:clamp(20px,3vw,28px);
  transition:transform var(--leave) var(--ease);
}
.blk-intro[data-state=leave] .blk-intro-box{transform:scale(.96)}

.blk-intro-lockup{display:flex;align-items:center;gap:clamp(10px,2.5vw,14px)}
.blk-intro-mark{
  height:clamp(56px,15vw,72px);width:auto;
  animation:blk-intro-mark 650ms var(--ease) 100ms both;
}
.blk-intro-word{
  display:flex;align-items:baseline;margin:0;
  font-family:var(--font-geist-sans),system-ui,-apple-system,sans-serif;
  font-size:clamp(56px,16vw,96px);font-weight:700;line-height:1;letter-spacing:-.035em;
}
.blk-intro-name{
  display:inline-block;padding:.06em 0;color:transparent;
  background-image:linear-gradient(100deg,#dfe0e6 0 40%,#fff 50%,#dfe0e6 60%);
  background-size:320% 100%;background-position:100% 0;background-repeat:no-repeat;
  -webkit-background-clip:text;background-clip:text;
  animation:
    blk-intro-sharp 650ms ease-out 100ms both,
    blk-intro-sweep 650ms ease-in-out 600ms both;
}
.blk-intro-dot{
  flex:none;width:.2em;height:.2em;margin-left:.07em;border-radius:50%;
  background:var(--a);
  box-shadow:0 0 .16em color-mix(in srgb,var(--a) 70%,transparent);
  animation:blk-intro-dot 400ms var(--ease) 750ms both;
}
.blk-intro-app{
  margin-left:.09em;font-size:.5em;font-weight:600;letter-spacing:.01em;
  color:rgba(236,238,245,.66);
  animation:blk-intro-sharp 400ms ease-out 850ms both;
}

.blk-intro-bar{
  position:relative;overflow:hidden;
  width:clamp(140px,36vw,220px);height:6px;border-radius:3px;
  border:1px solid rgba(255,255,255,.14);
  background:rgba(255,255,255,.06);
  box-shadow:inset .5px .5px .5px rgba(255,255,255,.4);
  animation:blk-intro-fade 300ms ease-out 200ms both;
}
.blk-intro-bar>i{
  position:absolute;inset:0;border-radius:inherit;background:var(--a);
  transform-origin:0 50%;
  animation:blk-intro-fill ${FILL_MS}ms cubic-bezier(.1,.7,.2,1) 200ms both;
}

@keyframes blk-intro-fade{from{opacity:0}to{opacity:1}}
@keyframes blk-intro-mark{from{opacity:0;transform:scale(.92)}to{opacity:1;transform:none}}
@keyframes blk-intro-sharp{
  from{opacity:0;filter:blur(8px)}
  to{opacity:1;filter:none}
}
@keyframes blk-intro-sweep{from{background-position:100% 0}to{background-position:0 0}}
@keyframes blk-intro-dot{
  0%{opacity:0;transform:scale(.7)}
  55%{opacity:1;transform:scale(1.08);box-shadow:0 0 .34em color-mix(in srgb,var(--a) 85%,transparent)}
  100%{opacity:1;transform:none}
}
@keyframes blk-intro-fill{from{transform:scaleX(0)}to{transform:scaleX(1)}}

html[data-glass-lite] .blk-intro-name{
  color:#eef0f5;background:none;
  animation:blk-intro-fade 650ms ease-out 100ms both;
}
html[data-glass-lite] .blk-intro-app{animation-name:blk-intro-fade}

@keyframes blk-intro-cascade{
  from{opacity:0;transform:translateY(8px)}
  to{opacity:1;transform:none}
}
html[${INTRO_OUT_ATTR}=web] main>*,
html[${INTRO_OUT_ATTR}=mobile] main:not([data-nav-pane])>[data-screen]:not([hidden])>*>*,
html[${INTRO_OUT_ATTR}=mobile] main[data-nav-pane]>[data-screen]:not([hidden]) [data-screen-content]>*>*,
html[${INTRO_OUT_ATTR}=mobile] .g-island{
  animation:blk-intro-cascade ${CASCADE_ITEM_MS}ms cubic-bezier(.2,.8,.2,1) both;
}
html[${INTRO_OUT_ATTR}] main>:nth-child(2),
html[${INTRO_OUT_ATTR}] main:not([data-nav-pane])>[data-screen]:not([hidden])>*>:nth-child(2),
html[${INTRO_OUT_ATTR}] main[data-nav-pane]>[data-screen]:not([hidden]) [data-screen-content]>*>:nth-child(2){animation-delay:${CASCADE_STEP_MS}ms}
html[${INTRO_OUT_ATTR}] main>:nth-child(3),
html[${INTRO_OUT_ATTR}] main:not([data-nav-pane])>[data-screen]:not([hidden])>*>:nth-child(3),
html[${INTRO_OUT_ATTR}] main[data-nav-pane]>[data-screen]:not([hidden]) [data-screen-content]>*>:nth-child(3){animation-delay:${CASCADE_STEP_MS * 2}ms}
html[${INTRO_OUT_ATTR}] main>:nth-child(4),
html[${INTRO_OUT_ATTR}] main:not([data-nav-pane])>[data-screen]:not([hidden])>*>:nth-child(4),
html[${INTRO_OUT_ATTR}] main[data-nav-pane]>[data-screen]:not([hidden]) [data-screen-content]>*>:nth-child(4){animation-delay:${CASCADE_STEP_MS * 3}ms}
html[${INTRO_OUT_ATTR}] main>:nth-child(n+5),
html[${INTRO_OUT_ATTR}] main:not([data-nav-pane])>[data-screen]:not([hidden])>*>:nth-child(n+5),
html[${INTRO_OUT_ATTR}] main[data-nav-pane]>[data-screen]:not([hidden]) [data-screen-content]>*>:nth-child(n+5),
html[${INTRO_OUT_ATTR}=mobile] .g-island{animation-delay:${CASCADE_STEP_MS * 4}ms}

@media (prefers-reduced-motion:reduce){
  .blk-intro{--leave:0ms}
  .blk-intro::before,
  .blk-intro-mark,
  .blk-intro-name,
  .blk-intro-dot,
  .blk-intro-app,
  html[data-glass-lite] .blk-intro-name,
  html[data-glass-lite] .blk-intro-app{animation:none}
  .blk-intro-bar{display:none}
}
`;

const noopSubscribe = () => () => {};
const shouldPlay = () => document.documentElement.hasAttribute(INTRO_PLAY_ATTR);

/**
 * Заставка «Blvck.App» всех кабинетов при холодном старте (раз за сессию).
 * Играть или нет, решает introBootScript() (lib/pwa.ts) до первой отрисовки;
 * без его решения заставка скрыта и после гидратации убирается из DOM.
 * Анимации — CSS; JS выбирает момент ухода: основная анимация доиграла и
 * данные загружены. Данных ещё нет — полоса ждёт. Уход — масштаб и затухание,
 * под ними кабинет проявляется каскадом.
 */
export function AppIntro() {
  const play = useSyncExternalStore(noopSubscribe, shouldPlay, () => true);
  const [done, setDone] = useState(false);
  const finish = useCallback(() => {
    const html = document.documentElement;
    html.removeAttribute(INTRO_PLAY_ATTR);
    html.removeAttribute(INTRO_GO_ATTR);
    html.removeAttribute(INTRO_OUT_ATTR);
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
  const appRef = useRef<HTMLSpanElement>(null);
  const fillRef = useRef<HTMLElement>(null);
  const leaving = played && settled;

  // Основная анимация доиграла: ждём конца «App» (с учётом паузы до первого
  // кадра), а не таймер от гидратации — она может прийти и позже
  useEffect(() => {
    // Гидратация — страница уже на экране: запустить, если rAF не успел
    document.documentElement.setAttribute(INTRO_GO_ATTR, "");
    let alive = true;
    const markPlayed = () => alive && setPlayed(true);
    const anim = appRef.current?.getAnimations?.()[0];
    const fallback = window.setTimeout(
      markPlayed,
      anim
        ? MAX_PLAY_MS
        : matchMedia("(prefers-reduced-motion: reduce)").matches
          ? STATIC_MS
          : PLAYED_MS,
    );
    anim?.finished.then(markPlayed, markPlayed);
    return () => {
      alive = false;
      window.clearTimeout(fallback);
    };
  }, []);

  // Данные пришли: дать кабинету смонтироваться и отрисоваться под заставкой
  // (два кадра), полосу — дожать до конца
  useEffect(() => {
    if (!ready) return;
    const fill = fillRef.current?.getAnimations?.()[0];
    const left = FILL_MS - Number(fill?.currentTime ?? FILL_MS);
    if (left > FILL_FINISH_MS) fill?.updatePlaybackRate(left / FILL_FINISH_MS);
    let inner = 0;
    const raf = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setSettled(true));
    });
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(inner);
    };
  }, [ready]);

  useEffect(() => {
    if (!leaving) return;
    const html = document.documentElement;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduced)
      html.setAttribute(
        INTRO_OUT_ATTR,
        document.querySelector("[data-blk-mobile]") ? "mobile" : "web",
      );
    const t = window.setTimeout(onDone, reduced ? 0 : CASCADE_MS + 40);
    return () => window.clearTimeout(t);
  }, [leaving, onDone]);

  return (
    <div
      role="status"
      aria-label={tr("common.mobile_intro.blvck_app_zagruzka")}
      className="blk-intro"
      data-state={leaving ? "leave" : "in"}
    >
      <div aria-hidden className="blk-intro-box">
        {/* Знак слева от слова; lazy — пока заставка скрыта (display:none,
            не играет), картинка не скачивается */}
        <div className="blk-intro-lockup">
          <BlkMark size={72} eager={false} className="blk-intro-mark" />
          <p className="blk-intro-word">
            <span className="blk-intro-name">Blvck</span>
            <span className="blk-intro-dot" />
            <span ref={appRef} className="blk-intro-app">
              App
            </span>
          </p>
        </div>
        <div className="blk-intro-bar">
          <i ref={fillRef} />
        </div>
      </div>
    </div>
  );
}
