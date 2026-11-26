import type { MetadataRoute } from "next";
import {
  ADMIN_SECTIONS,
  ROLE_HOME,
  STUDENT_MOBILE_HOME,
  TEACHER_MOBILE_HOME,
} from "@/lib/supabase/home";

/**
 * Имя приложения при установке: подпись ярлыка на экране «Домой» (iOS —
 * apple-mobile-web-app-title, Android — name / short_name манифеста) и
 * application-name. Без точки; в текстах бренд пишется «Blvck.App».
 */
export const PWA_NAME = "BlvckApp";

/** Фон приложения = фон системной заставки (Android) и стартовых картинок iOS. */
export const APP_BACKGROUND = "#0a0a0c";

/**
 * Иконка Blvck.App (стеклянная книга с «B»): файлы — scripts/make-icons.mjs из
 * design/icon-source-v4-1024.png. Суффикс -v3 — новый адрес мимо кеша браузеров, CDN
 * и ярлыков; следующая смена картинки — новый суффикс здесь и в скрипте.
 */
export const APP_ICONS = {
  any192: "/icons/icon-v3-192.png",
  any512: "/icons/icon-v3-512.png",
  maskable512: "/icons/icon-v3-maskable-512.png",
  apple180: "/icons/apple-touch-icon-v3.png",
  png32: "/icons/icon-v3-32.png",
} as const;

/**
 * PWA-манифест мобильного кабинета. У каждого кабинета свой id и start_url —
 * ярлык на экране «Домой» открывает именно его. scope "/" — вход (/login) и
 * отметка по QR (/m/attend) остаются внутри приложения.
 */
export function pwaManifest({
  start,
  description,
}: {
  start: string;
  description: string;
}): MetadataRoute.Manifest {
  return {
    id: start,
    name: PWA_NAME,
    short_name: PWA_NAME,
    description,
    lang: "ru",
    start_url: start,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    theme_color: APP_BACKGROUND,
    background_color: APP_BACKGROUND,
    icons: [
      { src: APP_ICONS.any192, sizes: "192x192", type: "image/png" },
      { src: APP_ICONS.any512, sizes: "512x512", type: "image/png" },
      // Маска Android (круг, скруглённый квадрат) и заставка Android 12+:
      // знак на 78% по центру — внутри безопасной зоны
      {
        src: APP_ICONS.maskable512,
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

export const TEACHER_MANIFEST_PATH = "/m/teacher/manifest.webmanifest";

/**
 * Стартовые картинки iOS (ровный APP_BACKGROUND): портретные экраны iPhone,
 * CSS-ширина × высота @ плотность. Без точного совпадения iOS картинку
 * не показывает. Файлы — scripts/pwa-images.mjs (тот же список).
 */
const IOS_SPLASH: [number, number, number][] = [
  [320, 568, 2],
  [375, 667, 2],
  [414, 736, 3],
  [375, 812, 3],
  [414, 896, 2],
  [414, 896, 3],
  [390, 844, 3],
  [428, 926, 3],
  [393, 852, 3],
  [430, 932, 3],
  [402, 874, 3],
  [420, 912, 3],
  [440, 956, 3],
];

export const IOS_STARTUP_IMAGES: { url: string; media: string }[] =
  IOS_SPLASH.map(([w, h, dpr]) => ({
    url: `/splash/splash-${w * dpr}x${h * dpr}.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
  }));

/**
 * Условие пропуска заставки (JS-выражение для introBootScript): экономия
 * трафика и 2G/3G. Меньше движения и слабое устройство заставку не отменяют:
 * статичное слово на 300 мс и вид без размытия (components/ui/app-intro.tsx).
 */
const INTRO_SKIP =
  '(function(n){var c=n.connection;return !!(c&&(c.saveData||/(^|-)[23]g$/.test(c.effectiveType||"")))})(navigator)';

/** Ключ sessionStorage: заставка «Blvck.App» уже была в этой сессии. */
export const INTRO_SEEN_KEY = "blk:intro-seen";

/** html-атрибут: заставку играем (решение introBootScript). */
export const INTRO_PLAY_ATTR = "data-blk-intro";
/** html-атрибут: первый кадр показан — анимации заставки идут. */
export const INTRO_GO_ATTR = "data-blk-intro-go";
/** html-атрибут: заставка уходит, кабинет проявляется каскадом (web / mobile). */
export const INTRO_OUT_ATTR = "data-blk-intro-out";

/**
 * До первой отрисовки (в <head>): играть ли заставку. Только первая загрузка
 * документа за сессию и только если это кабинет любой роли — открыли /login
 * (холодный старт без входа), отметку /m/attend или перезагрузили — уже не
 * играем. Решение — html[INTRO_PLAY_ATTR], без него заставка скрыта (стили в
 * components/ui/app-intro.tsx): не мелькает при переходах. Через два кадра —
 * INTRO_GO_ATTR: анимации стартуют, когда страница уже на экране, а не под
 * системной заставкой, и не ждут JS-бандла.
 *
 * Не играем и там, где она только задержит первый экран: Save-Data и
 * медленная сеть (2G/3G по Network Information API). Там кабинет показывается
 * сразу, как при повторном открытии за сессию.
 */
export function introBootScript() {
  const homes = JSON.stringify([
    STUDENT_MOBILE_HOME,
    TEACHER_MOBILE_HOME,
    ROLE_HOME.student,
    ROLE_HOME.teacher,
    ...ADMIN_SECTIONS,
  ]);
  const key = JSON.stringify(INTRO_SEEN_KEY);
  const play = JSON.stringify(INTRO_PLAY_ATTR);
  const go = JSON.stringify(INTRO_GO_ATTR);
  return `try{var s=sessionStorage,d=document.documentElement;if(!s.getItem(${key})){s.setItem(${key},"1");if(${homes}.indexOf(location.pathname)>=0&&!(${INTRO_SKIP})){d.setAttribute(${play},"");requestAnimationFrame(function(){requestAnimationFrame(function(){d.setAttribute(${go},"")})})}}}catch(e){}`;
}
