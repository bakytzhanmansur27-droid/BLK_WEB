import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies, headers } from "next/headers";
import { AppStatusProvider } from "@/components/app-status";
import { InstitutionSync } from "@/components/institution-sync";
import { I18nScope } from "@/components/i18n-scope";
import { Toaster } from "@/components/toaster";
import { BackForwardGuard } from "@/components/ui/back-forward-guard";
import { I18nGuard } from "@/components/ui/i18n-guard";
import { accentBootScript } from "@/lib/data/institution";
import { glassBootScript } from "@/lib/glass";
import { LocalDataProvider } from "@/lib/data/local-provider";
import { SupabaseDataProvider } from "@/lib/data/supabase-provider";
import { SENTRY_DSN } from "@/lib/sentry/options";
import { SentryUser } from "@/components/sentry-user";
import { PerfLoader } from "@/components/perf-loader";
import { NONCE_HEADER } from "@/lib/security/csp";
import {
  isSupabaseConfigured,
  SITE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_URL,
} from "@/lib/supabase/env";
import { snapshotPrefetchScript } from "@/lib/data/snapshot-prefetch";
import { LOCALE_COOKIE, readLocale } from "@/lib/i18n/config";
import { dictionaryUrl } from "@/lib/i18n/catalog";
import {
  isLandingPath,
  LANG_HEADER,
  PATH_HEADER,
  sectionRole,
} from "@/lib/supabase/home";
import {
  APP_BACKGROUND,
  APP_ICONS,
  introBootScript,
  IOS_STARTUP_IMAGES,
  PWA_NAME,
} from "@/lib/pwa";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

// Моноширинный — только ID и коды: без предзагрузки (≈45 КБ на первом
// экране медленного 4G), подтянется, когда понадобится
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "cyrillic"],
  preload: false,
});

/**
 * Одна реализация данных на сборку: браузер грузит только её модуль (в
 * режиме Supabase — без демо-seed и localStorage-хранилища).
 */
const DataProvider = isSupabaseConfigured
  ? SupabaseDataProvider
  : LocalDataProvider;

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // Индексируется только лендинг (свои metadata у app/page.tsx и app/kk);
  // кабинетам — noindex, плюс X-Robots-Tag в proxy.ts
  robots: { index: false, follow: false },
  title: {
    default: "Blvck.App",
    template: "%s · Blvck.App",
  },
  description: "Blvck.App Platform",
  // Имя ярлыка при установке («На экран Домой», Android): без точки — iOS
  // и лаунчеры обрезают и путают «.App». Один раз здесь: кабинеты не
  // переопределяют (manifest — PWA_NAME в lib/pwa.ts)
  applicationName: PWA_NAME,
  // Иконки — APP_ICONS (scripts/make-icons.mjs); /favicon.ico — app/favicon.ico
  icons: {
    icon: [
      { url: APP_ICONS.png32, sizes: "32x32", type: "image/png" },
      { url: APP_ICONS.any192, sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: APP_ICONS.apple180, sizes: "180x180", type: "image/png" }],
  },
  // Ярлык на экране «Домой» (iOS): без адресной строки, контент под статус-баром
  appleWebApp: {
    capable: true,
    title: PWA_NAME,
    statusBarStyle: "black-translucent",
    // Стартовый экран — ровный фон приложения, дальше заставка AppIntro
    startupImage: IOS_STARTUP_IMAGES,
  },
  other: { "apple-mobile-web-app-capable": "yes" },
};

/** Блокирующий словарь страницы: только нужное первому экрану. */
const firstBundle = (pathname: string) =>
  pathname === "/login" ? "login" : (sectionRole(pathname) ?? "base");

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // nonce CSP этого запроса (proxy.ts): без него boot-скрипты не выполнятся
  const requestHeaders = await headers();
  const nonce = requestHeaders.get(NONCE_HEADER) ?? undefined;
  const pathname = requestHeaders.get(PATH_HEADER) ?? "";
  // Язык лендинга — его адрес (proxy.ts), остальных страниц — выбор пользователя
  const landing = isLandingPath(pathname);
  const lang = landing
    ? readLocale(requestHeaders.get(LANG_HEADER))
    : readLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return (
    <html
      lang={lang}
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // Акцент учреждения ставит скрипт ниже (style на <html>) до гидратации
      suppressHydrationWarning
    >
      <head>
        {/* Словарь: только язык и роль страницы, раньше кода приложения.
            У лендинга свои тексты (components/landing/content.ts) */}
        {!landing && (
          // eslint-disable-next-line @next/next/no-sync-scripts -- раньше кода приложения
          <script
            nonce={nonce}
            src={dictionaryUrl(lang, firstBundle(pathname))}
          />
        )}
        {/* Фон с первого кадра — как у системной заставки, без белой вспышки */}
        <style
          dangerouslySetInnerHTML={{
            __html: `html,body{background:${APP_BACKGROUND}}`,
          }}
        />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: accentBootScript() }}
        />
        {/* Стекло: облегчённый режим с первого кадра */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: glassBootScript() }}
        />
        {/* Заставка: решение до первой отрисовки (AppIntro) */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: introBootScript() }}
        />
        {/* Кабинет: снимок данных — сразу, параллельно с загрузкой JS */}
        {isSupabaseConfigured && SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && (
          <script
            nonce={nonce}
            dangerouslySetInnerHTML={{
              __html: snapshotPrefetchScript(
                SUPABASE_URL,
                SUPABASE_PUBLISHABLE_KEY,
              ),
            }}
          />
        )}
      </head>
      <body className="min-h-full flex flex-col">
        <I18nScope locale={lang}>
        <DataProvider>
          {/* Раньше children: настройки учреждения нужны им при рендере */}
          <InstitutionSync />
          {/* Sentry: id и роль вошедшего (только при DSN) */}
          {SENTRY_DSN && <SentryUser />}
          {/* Панель замеров входа — только при #perf в адресе входа */}
          <PerfLoader />
          {/* Режим обслуживания, предупреждение о работах, флаг разработчика */}
          <AppStatusProvider enabled={isSupabaseConfigured}>
            {children}
          </AppStatusProvider>
        </DataProvider>
        <Toaster />
        <BackForwardGuard />
        {/* Словарь страницы — от этого кода, иначе перезагрузка */}
        <I18nGuard />
        </I18nScope>
      </body>
    </html>
  );
}
