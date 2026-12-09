"use client";

import { Award, CircleAlert, LogOut, QrCode } from "lucide-react";
import { useCallback, useState } from "react";
import { Glass } from "@/components/glass/glass";
import { useOnline } from "@/components/student-mobile/use-online";
import { Avatar } from "@/components/ui/avatar";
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

const RING_R = 33;
const RING_C = 2 * Math.PI * RING_R;

/** gpa = null — оценок ещё нет: пустое кольцо и «—», а не 0.00. */
function GpaRing({ gpa }: { gpa: number | null }) {
  const pct = (gpa ?? 0) / maxGpa();
  return (
    <div
      className="relative size-[76px] shrink-0"
      role="img"
      aria-label={
        gpa === null
          ? `GPA ${valueLabel(GPA_PENDING())}`
          : tr("student.student_header.gpa_iz", { toFixed: gpa.toFixed(2), toFixed2: maxGpa().toFixed(2) })
      }
    >
      <svg viewBox="0 0 76 76" className="size-full -rotate-90" aria-hidden>
        <circle
          cx="38"
          cy="38"
          r={RING_R}
          fill="none"
          strokeWidth="5"
          className="stroke-(--blk-track)"
        />
        {gpa !== null && (
          <circle
            cx="38"
            cy="38"
            r={RING_R}
            fill="none"
            strokeWidth="5"
            strokeLinecap="round"
            strokeDasharray={RING_C}
            strokeDashoffset={RING_C * (1 - pct)}
            className="stroke-(--g-neon)"
          />
        )}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-xl leading-none font-bold">
          {gpa === null ? "—" : gpa.toFixed(2)}
        </span>
        <span className="mt-[3px] text-[10px] text-blk-muted">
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
  const online = useOnline();

  return (
    <header className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
      {/* z-20: панель колокольчика — над вкладками */}
      <Glass className="z-20 flex min-h-[104px] items-center gap-[18px] rounded-[1.75rem] px-6 py-4">
        {/*
          Размытие — только на подложке под текстом: backdrop-filter у самой
          карточки делал имя и группу мутными (WebKit рисует текст в слое
          с фильтром).
        */}
        <span
          aria-hidden
          className="g-blur pointer-events-none absolute inset-0 -z-10 rounded-[inherit]"
        />
        <Avatar seed={student.id} name={student.name} size="web" glass />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[22px] font-semibold tracking-[-0.015em]">
            {student.name}
          </h1>
          {/* «SE-2402 · 1 курс · Программная инженерия» — без пустых «·» */}
          <p className="mt-1 flex items-center gap-2.5 text-sm text-blk-muted">
            <span className="min-w-0 truncate">{groupLine}</span>
            <span
              className={`flex shrink-0 items-center gap-1.5 ${online ? "text-(--g-online)" : "text-amber-300"}`}
            >
              <span className="g-online-dot" />
              {valueLabel(
                online
                  ? tr("common.blink_entry.onlayn")
                  : tr("common.blink_entry.ne_v_seti"),
              )}
            </span>
          </p>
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
          className="g-surface flex size-11 items-center justify-center rounded-full text-[#cfd1dc] transition-colors hover:text-[#ff8a94] disabled:cursor-wait disabled:opacity-80"
        >
          <LogOut className="size-[19px]" />
        </button>
      </Glass>

      <Glass
        neon
        className="flex min-h-[104px] items-center gap-[18px] rounded-[1.75rem] px-[22px] py-3 lg:w-[340px]"
      >
        <GpaRing gpa={gpa} />
        <div className="min-w-0">
          <div className="text-xs text-blk-muted">{tr("student.student_header.gpa_za_semestr")}</div>
          {gpa === null ? (
            <div className="mt-1 max-w-44 text-xs text-[#c9c9cf]">
              {tr("student.student_header.poyavitsya_posle_pervoy_itogovoy_ocenki")}
            </div>
          ) : (
            standing && (
              <div
                className={`mt-1 flex items-center gap-1.5 text-base font-semibold ${
                  standing.tone === "debt" ? "text-[#ff8a94]" : "text-(--g-online)"
                }`}
              >
                {standing.tone === "debt" ? (
                  <CircleAlert className="size-4" />
                ) : (
                  <Award className="size-4" />
                )}
                {valueLabel(standing.label)}
              </div>
            )
          )}
          <div className="mt-0.5 text-xs text-blk-muted">
            {semesterLabel(term)}
          </div>
        </div>
      </Glass>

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
        <div className="w-full lg:w-[300px]">
          <IdCard fill />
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
