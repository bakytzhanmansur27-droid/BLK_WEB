import type { MetadataRoute } from "next";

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
    theme_color: "#0a0a0c",
    background_color: "#0a0a0c",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}

export const TEACHER_MANIFEST_PATH = "/m/teacher/manifest.webmanifest";
