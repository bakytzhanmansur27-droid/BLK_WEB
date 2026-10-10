import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppStatusProvider } from "@/components/app-status";
import { InstitutionSync } from "@/components/institution-sync";
import { Toaster } from "@/components/toaster";
import { BackForwardGuard } from "@/components/ui/back-forward-guard";
import { accentBootScript } from "@/lib/data/institution";
import { DataProvider } from "@/lib/data/provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { APP_BACKGROUND, introBootScript, IOS_STARTUP_IMAGES } from "@/lib/pwa";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: {
    default: "Blvck.App",
    template: "%s · Blvck.App",
  },
  description: "Blvck.App Platform",
  // Ярлык на экране «Домой» (iOS): без адресной строки, контент под статус-баром
  appleWebApp: {
    capable: true,
    title: "BLK.",
    statusBarStyle: "black-translucent",
    // Стартовый экран — ровный фон приложения, дальше заставка MobileIntro
    startupImage: IOS_STARTUP_IMAGES,
  },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ru"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // Акцент учреждения ставит скрипт ниже (style на <html>) до гидратации
      suppressHydrationWarning
    >
      <head>
        {/* Фон с первого кадра — как у системной заставки, без белой вспышки */}
        <style
          dangerouslySetInnerHTML={{
            __html: `html,body{background:${APP_BACKGROUND}}`,
          }}
        />
        <script dangerouslySetInnerHTML={{ __html: accentBootScript() }} />
        {/* Заставка мобилки: решение до первой отрисовки (MobileIntro) */}
        <script dangerouslySetInnerHTML={{ __html: introBootScript() }} />
      </head>
      <body className="min-h-full flex flex-col">
        <DataProvider source={isSupabaseConfigured ? "supabase" : "local"}>
          {/* Раньше children: настройки учреждения нужны им при рендере */}
          <InstitutionSync />
          {/* Режим обслуживания, предупреждение о работах, флаг разработчика */}
          <AppStatusProvider enabled={isSupabaseConfigured}>
            {children}
          </AppStatusProvider>
        </DataProvider>
        <Toaster />
        <BackForwardGuard />
      </body>
    </html>
  );
}
