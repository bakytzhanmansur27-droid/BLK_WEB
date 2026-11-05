"use client";

import { useEffect } from "react";
import { reportError } from "@/lib/sentry/bridge";
import { format, locale, translation } from "@/lib/i18n";

/**
 * Экран «Что-то пошло не так» вместо белой страницы Next при падении
 * рендера (app/error.tsx, app/global-error.tsx). Стили — инлайн: у
 * global-error нет globals.css. Ошибка уходит в Sentry (если подключён);
 * текст ошибки пользователю не показываем — там бывают данные.
 */
export function ErrorScreen({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    reportError(error);
  }, [error]);

  return (
    <main
      role="alert"
      style={{
        minHeight: "100dvh",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "24px 16px",
        background: "#0a0a0c",
        color: "#f3f3f5",
        fontFamily:
          "var(--font-geist-sans), system-ui, -apple-system, sans-serif",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 400,
          padding: 24,
          borderRadius: 16,
          border: "1px solid #222226",
          background: "#131316",
          textAlign: "center",
        }}
      >
        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
          {(translation("common.error_screen.chto_to_poshlo_ne_tak") ?? "Что-то пошло не так")}
        </h1>
        <p
          data-selectable
          style={{ margin: "8px 0 20px", fontSize: 14, color: "#8a8a93" }}
        >
          {format(
            translation("common.error_screen.my_uzhe_znaem_ob_oshibke") ??
              "Мы уже знаем об ошибке. Попробуйте ещё раз — введённые данные на других экранах не потеряются.{value}",
            {
              value: error.digest
                ? format(
                    translation("common.error_screen.kod") ?? " Код: {digest}",
                    { digest: error.digest },
                    locale(),
                  )
                : "",
            },
            locale(),
          )}
        </p>
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              padding: "10px 16px",
              borderRadius: 12,
              border: 0,
              background: "var(--color-blk-accent, #e2a8b8)",
              color: "#1a1014",
              fontSize: 14,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {(translation("common.error_screen.poprobovat_snova") ?? "Попробовать снова")}
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              padding: "10px 16px",
              borderRadius: 12,
              border: "1px solid #222226",
              background: "transparent",
              color: "#f3f3f5",
              fontSize: 14,
              cursor: "pointer",
            }}
          >
            {(translation("common.error_screen.perezagruzit") ?? "Перезагрузить")}
          </button>
        </div>
      </div>
    </main>
  );
}
