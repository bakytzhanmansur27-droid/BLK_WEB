"use client";

import { usePathname } from "next/navigation";
import {
  useDatabase,
  useDataStatus,
  useSessionIds,
} from "@/lib/data/provider";
import { tr } from "@/lib/i18n";
import { consentName } from "@/lib/legal/terms";
import { sectionRole } from "@/lib/supabase/home";

/**
 * ФИО вошедшего для строки согласия: у студента и преподавателя — из их
 * записи (как в шапках), иначе — из профиля (админ). Пока данные не
 * загружены или имени нет — пусто, строка идёт без имени.
 */
function useConsentName(): { name: string; ready: boolean } {
  const role = sectionRole(usePathname());
  const db = useDatabase();
  const ids = useSessionIds();
  const status = useDataStatus();
  const user = status.state === "ready" ? status.user : null;
  const name = consentName({
    role,
    student: ids.studentId
      ? db.students.find((s) => s.id === ids.studentId)?.name
      : undefined,
    teacher: ids.teacherId
      ? db.teachers.find((t) => t.id === ids.teacherId)?.name
      : undefined,
    profile: user?.name,
  });
  return { name, ready: status.state !== "loading" };
}

/**
 * Строка согласия: «Я, {ФИО}, ознакомился(-ась) с условиями…». Над кнопкой
 * «Принимаю» (TermsGate) и в окне соглашения в настройках (TermsEntry).
 * Длинное ФИО переносится, не обрезается.
 */
export function TermsConsent({ className = "" }: { className?: string }) {
  const { name, ready } = useConsentName();
  // Пока данные грузятся, ФИО ещё нет: место строки занято, но текст без
  // имени не мелькает перед текстом с именем
  return (
    <p
      data-terms-consent={ready ? "" : undefined}
      data-selectable
      aria-hidden={ready ? undefined : true}
      className={`text-sm leading-relaxed text-blk-text break-words ${ready ? "" : "invisible"} ${className}`}
    >
      {name
        ? tr("common.terms.consent", { name })
        : tr("common.terms.consent_no_name")}
    </p>
  );
}
