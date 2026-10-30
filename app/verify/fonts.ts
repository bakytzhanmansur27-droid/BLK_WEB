import { Montserrat } from "next/font/google";

// Кириллица страницы проверки — с cyrillic-ext: казахские буквы в ФИО и
// названиях учреждений. Латиница — Poppins лендинга (landingLatin).
export const verifyCyrillic = Montserrat({
  variable: "--font-landing-cyrillic",
  subsets: ["cyrillic", "cyrillic-ext"],
  preload: false,
});
