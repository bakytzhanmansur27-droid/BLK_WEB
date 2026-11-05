"use client";

import { Award, CircleAlert, LogOut, QrCode } from "lucide-react";
import { useCallback, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { BlkLogo } from "@/components/ui/blk-logo";
import { NotificationBell } from "@/components/notifications-center/notification-bell";
import { fundingText, maxGpa, semesterLabel, type InboxItem } from "@/lib/data";
import { useSignOut } from "@/components/ui/use-sign-out";
import { Modal } from "@/components/ui/modal";
import { FEATURES } from "@/lib/features";
import { useCurrentStudent } from "./data";
import { IdCard } from "./id-card";
import { GPA_PENDING } from "./subject-progress";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** gpa = null — оценок ещё нет: пустое кольцо и «—», а не 0.00. */
function GpaRing({ gpa }: { gpa: number | null }) {
  const pct = ((gpa ?? 0) / maxGpa()) * 100;
  return (
    <div
      className="relative flex size-[92px] shrink-0 items-center justify-center rounded-full"
      style={{
        background: `conic-gradient(var(--color-blk-accent) ${pct}%, var(--blk-track) ${pct}% 100%)`,
      }}
      role="img"
      aria-label={
        gpa === null
          ? `GPA ${valueLabel(GPA_PENDING())}`
          : tr("student.student_header.gpa_iz", { toFixed: gpa.toFixed(2), toFixed2: maxGpa().toFixed(2) })
      }
    >
      <div className="flex size-[78px] flex-col items-center justify-center rounded-full bg-blk-card">
        <span className="text-2xl leading-none font-bold tracking-tight">
          {gpa === null ? "—" : gpa.toFixed(2)}
        </span>
        <span className="mt-1 text-[10px] text-blk-muted">
          {tr("student.student_header.iz", { toFixed: maxGpa().toFixed(2) })}
        </span>
      </div>
    </div>
  );
}

export function StudentHeader({
  onNotification,
  onSettings,
}: {
  /** Клик по уведомлению — открыть раздел кабинета */
  onNotification: (item: InboxItem) => void;
  /** Открыть вкладку «Настройки» */
  onSettings: () => void;
}) {
  const { student, groupLine, gpa, standing, term } = useCurrentStudent();
  const [idOpen, setIdOpen] = useState(false);
  const { signOut, pending: signingOut } = useSignOut();
  const closeId = useCallback(() => setIdOpen(false), []);

  return (
    <header className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="flex items-center gap-4 rounded-2xl border border-blk-border bg-blk-card p-5">
        <BlkLogo className="pr-2 text-3xl max-sm:hidden" />
        <Avatar seed={student.id} name={student.name} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">
            {student.name}
          </h1>
          {/* «SE-2402 · 1 курс · Программная инженерия» — без пустых «·» */}
          <p className="mt-1 truncate text-sm text-[#c9c9cf]">{groupLine}</p>
          <p className="mt-0.5 truncate text-xs text-blk-muted">
            {tr("student.screens.osnova_obucheniya")}{" "}
            <span className={student.funding ? "text-[#c9c9cf]" : ""}>
              {fundingText(student.funding)}
            </span>
          </p>
        </div>
        <NotificationBell
          role="student"
          onOpen={onNotification}
          onSettings={onSettings}
        />
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          aria-label={tr("common.maintenance_screen.vyyti")}
          title={tr("common.maintenance_screen.vyyti")}
          className="rounded-xl border border-blk-border p-2.5 text-blk-muted transition-colors hover:border-[#ff5c8a]/40 hover:text-[#ff8fae] disabled:cursor-wait disabled:opacity-80"
        >
          <LogOut className="size-4" />
        </button>
      </div>

      <div className="flex items-center gap-4 rounded-2xl border border-blk-border bg-blk-card p-4 pr-6">
        <GpaRing gpa={gpa} />
        <div>
          <div className="text-xs text-blk-muted">{tr("student.student_header.gpa_za_semestr")}</div>
          {gpa === null ? (
            <div className="mt-1 max-w-44 text-xs text-[#c9c9cf]">
              {tr("student.student_header.poyavitsya_posle_pervoy_itogovoy_ocenki")}
            </div>
          ) : (
            standing && (
              <div
                className={`mt-1 flex items-center gap-1.5 text-sm font-medium ${
                  standing.tone === "debt" ? "text-[#ff8fae]" : ""
                }`}
              >
                {standing.tone === "debt" ? (
                  <CircleAlert className="size-4" />
                ) : (
                  <Award
                    className={`size-4 ${standing.tone === "excellent" ? "text-blk-accent" : "text-emerald-300"}`}
                  />
                )}
                {valueLabel(standing.label)}
              </div>
            )
          )}
          <div className="mt-0.5 text-xs text-blk-muted">
            {semesterLabel(term)}
          </div>
        </div>
      </div>

      {/* Пропуск с QR для турникета — до пилота скрыт (FEATURES.studentIdQr):
          остаётся карточка с ФИО и номером */}
      {FEATURES.studentIdQr ? (
        <button
          type="button"
          onClick={() => setIdOpen(true)}
          aria-label={tr("student.student_header.otkryt_cifrovoy_propusk")}
          className="group w-full rounded-2xl text-left transition-transform hover:-translate-y-0.5 lg:w-[290px]"
        >
          <IdCard />
          <span className="mt-1.5 flex items-center justify-center gap-1 text-[11px] text-blk-muted transition-colors group-hover:text-blk-accent">
            <QrCode className="size-3" />
            {tr("student.student_header.nazhmite_chtoby_pokazat_na_turnikete")}
          </span>
        </button>
      ) : (
        <div className="w-full self-center lg:w-[290px]">
          <IdCard />
        </div>
      )}

      {idOpen && (
        <Modal title={tr("student.student_header.cifrovoy_propusk")} onClose={closeId}>
          <div className="px-6 py-6">
            <IdCard large />
            <p className="mt-4 text-center text-xs text-blk-muted">
              {tr("student.student_header.podnesite_ekran_k_skaneru_turniketa")}
            </p>
          </div>
        </Modal>
      )}
    </header>
  );
}
