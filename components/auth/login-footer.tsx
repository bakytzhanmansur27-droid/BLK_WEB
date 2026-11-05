"use client";

import { LanguageRow } from "@/components/ui/language-switch";
import { tr } from "@/lib/i18n";

/** Низ экрана входа: выбор языка работает и до входа (кука). */
export function LoginFooter() {
  return (
    <footer className="relative flex flex-col items-center gap-2 px-6 py-6 text-center text-xs text-[#5c5c66]">
      <LanguageRow />
      <span>
        © 2026 Blvck.App · {tr("auth.login_footer.tagline")}
      </span>
    </footer>
  );
}
