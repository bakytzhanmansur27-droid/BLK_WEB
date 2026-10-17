"use client";

import { ErrorScreen } from "@/components/errors/error-screen";

/** Ошибка корневого layout: свой документ (globals.css здесь нет). */
export default function GlobalError(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="ru" style={{ colorScheme: "dark", background: "#0a0a0c" }}>
      <body style={{ margin: 0 }}>
        <title>Ошибка — Blvck.App</title>
        <ErrorScreen {...props} />
      </body>
    </html>
  );
}
