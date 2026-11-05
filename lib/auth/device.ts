import { tr } from "@/lib/i18n";

/**
 * Устройство для журнала входов: «Chrome · Windows», «Safari · iPhone».
 * Только браузер и система — версии, сборки и IP не храним.
 */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  if (!ua.trim()) return tr("auth.device.neizvestnoe_ustroystvo");

  const os = /iPhone|iPod/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua))
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Windows/.test(ua)
          ? "Windows"
          : /CrOS/.test(ua)
            ? "ChromeOS"
            : /Mac OS X|Macintosh/.test(ua)
              ? "macOS"
              : /Linux/.test(ua)
                ? "Linux"
                : null;

  const browser = /Edg(e|A|iOS)?\//.test(ua)
    ? "Edge"
    : /OPR\/|Opera/.test(ua)
      ? "Opera"
      : /YaBrowser/.test(ua)
        ? tr("auth.device.yandeks_brauzer")
        : /SamsungBrowser/.test(ua)
          ? "Samsung Internet"
          : /Firefox\/|FxiOS/.test(ua)
            ? "Firefox"
            : /Chrome\/|CriOS/.test(ua)
              ? "Chrome"
              : /Safari\//.test(ua)
                ? "Safari"
                : null;

  const label = [browser, os].filter(Boolean).join(" · ");
  return label || tr("auth.device.neizvestnoe_ustroystvo");
}
