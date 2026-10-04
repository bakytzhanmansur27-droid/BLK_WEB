import type { MetadataRoute } from "next";

/** PWA: мобильный кабинет студента на экране «Домой». */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/m/student",
    name: "BLK.",
    short_name: "BLK.",
    description: "Кабинет студента Blvck.App",
    lang: "ru",
    start_url: "/m/student",
    // scope "/" — вход (/login) и отметка по QR (/m/attend) остаются внутри приложения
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
