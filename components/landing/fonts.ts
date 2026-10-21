import { Poppins } from "next/font/google";

// Poppins — латиница и цифры; кириллицы (и казахских букв) в нём нет — их
// рисует Montserrat (браузер выбирает шрифт по unicode-range подмножества).
// Montserrat объявлен в самих страницах (app/page.tsx — cyrillic,
// app/kk/page.tsx — ещё cyrillic-ext с казахскими буквами): next/font
// предзагружает шрифты по маршруту, и русская страница не тянет лишний файл.
export const landingLatin = Poppins({
  variable: "--font-landing-latin",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  // Без предзагрузки: три файла отнимали канал у CSS на медленном 4G
  // (Lighthouse: FCP/LCP +0,3 с). Латиница — короткие вставки и логотип,
  // до загрузки — подогнанный по метрикам fallback.
  preload: false,
});
