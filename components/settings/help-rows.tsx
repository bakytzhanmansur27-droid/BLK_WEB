"use client";

import { LifeBuoy, Mail } from "lucide-react";
import { TermsEntry } from "@/components/legal/terms-entry";
import { ReportProblemButton } from "@/components/support/report-problem";
import { APP_VERSION, SUPPORT_EMAIL } from "@/lib/data";
import { tr } from "@/lib/i18n";

/**
 * Версия, пользовательское соглашение, обращение в поддержку, письмо —
 * настройки мобилки, веб-кабинетов и админа. reportLabel —
 * подпись строки обращения: в мобилке это «Поддержка», то же окно, что в «Профиле».
 */
export function HelpRows({ reportLabel }: { reportLabel?: string } = {}) {
  return (
    <>
      <div className="flex items-center justify-between px-4 py-3 text-sm">
        <span className="text-blk-muted">
          {tr("common.student_settings_screen.versiya")}
        </span>
        <span className="tabular-nums">{APP_VERSION}</span>
      </div>
      <TermsEntry />
      <ReportProblemButton
        label={reportLabel}
        className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm"
      />
      <a
        href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(tr("common.student_settings_screen.blvck_app_vopros"))}`}
        className="flex items-center justify-between px-4 py-3 text-sm"
      >
        <span className="flex items-center gap-2">
          <LifeBuoy className="size-4 text-blk-accent" />
          {tr("common.student_settings_screen.svyazatsya_s_podderzhkoy")}
        </span>
        <Mail className="size-4 text-blk-muted" />
      </a>
    </>
  );
}
