import type { MetadataRoute } from "next";
import { STUDENT_MOBILE_HOME, TEACHER_MOBILE_HOME } from "@/lib/supabase/home";

/** Фон приложения = фон системной заставки (Android) и стартовых картинок iOS. */
export const APP_BACKGROUND = "#0a0a0c";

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
    name: "BLK.",
    short_name: "BLK.",
    description,
    lang: "ru",
    start_url: start,
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    theme_color: APP_BACKGROUND,
    background_color: APP_BACKGROUND,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      // Заставка Android 12+ берёт maskable: логотип на ровном фоне APP_BACKGROUND,
      // в безопасной зоне — без квадрата вокруг
      {
        src: "/icons/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-maskable-512.png",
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

/** Ключ sessionStorage: заставка «Blvck.App» уже была в этой сессии. */
export const INTRO_SEEN_KEY = "blk:intro-seen";

/**
 * До первой отрисовки (в <head>): играть ли заставку мобилки. Только первая
 * загрузка документа за сессию и только если это сам кабинет — открыли
 * /login (холодный старт без входа), отметку /m/attend или перезагрузили —
 * уже не играем. Решение — html[data-blk-intro="play"], без него
 * заставка скрыта CSS (globals.css): не мелькает при переходах.
 */
export function introBootScript() {
  const homes = JSON.stringify([STUDENT_MOBILE_HOME, TEACHER_MOBILE_HOME]);
  const key = JSON.stringify(INTRO_SEEN_KEY);
  return `try{var s=sessionStorage;if(!s.getItem(${key})){s.setItem(${key},"1");if(${homes}.indexOf(location.pathname)>=0)document.documentElement.setAttribute("data-blk-intro","play")}}catch(e){}`;
}
