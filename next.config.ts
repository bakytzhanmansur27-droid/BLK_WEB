import { withSentryConfig } from "@sentry/nextjs/config";
import type { NextConfig } from "next";
import { catalogVersion } from "./lib/i18n/catalog";
import pkg from "./package.json";

/**
 * Заголовки безопасности на весь сайт. Content-Security-Policy страниц —
 * в proxy.ts (nonce на запрос, lib/security/csp.ts).
 */
const SECURITY_HEADERS = [
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    // Камера — QR-сканер студента; Wake Lock — экран QR преподавателя.
    // Микрофон не нужен: голосовой режим Blink до запуска выключен.
    key: "Permissions-Policy",
    value: [
      "camera=(self)",
      "screen-wake-lock=(self)",
      "microphone=()",
      "geolocation=()",
      "payment=()",
      "usb=()",
      "serial=()",
      "bluetooth=()",
      "hid=()",
      "midi=()",
      "magnetometer=()",
      "gyroscope=()",
      "accelerometer=()",
      "display-capture=()",
      "browsing-topics=()",
    ].join(", "),
  },
];

const nextConfig: NextConfig = {
  // Версия в «Настройки → О приложении»
  // Версия словарей, с которой собран код: страницу со словарём другой
  // версии перезагружает I18nGuard (lib/i18n/catalog.ts)
  env: {
    NEXT_PUBLIC_APP_VERSION: pkg.version,
    NEXT_PUBLIC_I18N_VERSION: catalogVersion(),
  },
  poweredByHeader: false,
  // Шрифт PDF справок читается с диска (lib/certificates/server.ts)
  outputFileTracingIncludes: {
    "/api/certificates": ["./lib/certificates/fonts/**"],
    "/api/admin/certificates/preview": ["./lib/certificates/fonts/**"],
  },
  async redirects() {
    // Черновой адрес лендинга — теперь он на «/»
    return [{ source: "/welcome", destination: "/", permanent: true }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      {
        // Словари: в имени файла — версия словарей сборки. В разработке
        // версия не меняется при правке словаря — там без кеша
        source: "/i18n/:file",
        headers: [
          {
            key: "Cache-Control",
            value:
              process.env.NODE_ENV === "production"
                ? "public, max-age=31536000, immutable"
                : "no-store",
          },
        ],
      },
      {
        // Service worker push-уведомлений: браузер всегда берёт свежую версию
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'",
          },
        ],
      },
    ];
  },
};

/**
 * Sentry — только при NEXT_PUBLIC_SENTRY_DSN: без него конфиг не меняется и
 * SDK в сборку не попадает. Source maps уходят в Sentry только с
 * SENTRY_AUTH_TOKEN (только сборка, никогда не NEXT_PUBLIC_) и после загрузки
 * удаляются из .next — браузеру не отдаются; без токена не создаются.
 */
const sentryToken = process.env.SENTRY_AUTH_TOKEN?.trim();
export default process.env.NEXT_PUBLIC_SENTRY_DSN?.trim()
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: sentryToken,
      silent: !process.env.CI,
      telemetry: false,
      widenClientFileUpload: true,
      sourcemaps: {
        disable: !sentryToken,
        deleteSourcemapsAfterUpload: true,
      },
    })
  : nextConfig;
