import { Montserrat, Poppins } from "next/font/google";

// Кириллица страницы проверки — с cyrillic-ext: казахские буквы в ФИО и
// названиях учреждений. Латиница — Poppins.
export const verifyCyrillic = Montserrat({
  variable: "--font-landing-cyrillic",
  subsets: ["cyrillic", "cyrillic-ext"],
  preload: false,
});

export const verifyLatin = Poppins({
  variable: "--font-landing-latin",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  preload: false,
});
