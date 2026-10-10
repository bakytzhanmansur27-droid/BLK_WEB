"use client";

import { Award, CircleAlert, LogOut, QrCode } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { useCallback, useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { BlkLogo } from "@/components/ui/blk-logo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { NotificationBell } from "@/components/notifications-center/notification-bell";
import { maxGpa, type InboxItem } from "@/lib/data";
import { useSignOut } from "@/components/ui/use-sign-out";
import { Modal } from "@/components/ui/modal";
import { STUDENT_CARD_VALID_UNTIL, useCurrentStudent } from "./data";
import { GPA_PENDING } from "./subject-progress";

/** gpa = null — оценок ещё нет: пустое кольцо и «—», а не 0.00. */
function GpaRing({ gpa }: { gpa: number | null }) {
  const pct = ((gpa ?? 0) / maxGpa()) * 100;
  return (
    <div
      className="relative flex size-[92px] shrink-0 items-center justify-center rounded-full"
      style={{
        background: `conic-gradient(var(--color-blk-accent) ${pct}%, #26262c ${pct}% 100%)`,
      }}
      role="img"
      aria-label={
        gpa === null
          ? `GPA ${GPA_PENDING}`
          : `GPA ${gpa.toFixed(2)} из ${maxGpa().toFixed(2)}`
      }
    >
      <div className="flex size-[78px] flex-col items-center justify-center rounded-full bg-blk-card">
        <span className="text-2xl leading-none font-bold tracking-tight">
          {gpa === null ? "—" : gpa.toFixed(2)}
        </span>
        <span className="mt-1 text-[10px] text-blk-muted">
          из {maxGpa().toFixed(2)}
        </span>
      </div>
    </div>
  );
}

export function IdCard({ large = false }: { large?: boolean }) {
  const { student } = useCurrentStudent();
  return (
    <div
      className={`relative isolate transform-gpu overflow-hidden rounded-2xl border border-zinc-800/60 bg-linear-to-br from-[#1c1c21] via-[#141417] to-[#0f0f12] ${
        large ? "p-6" : "p-3.5"
      }`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[radial-gradient(circle_at_top_right,color-mix(in_srgb,var(--color-blk-accent)_16%,transparent),transparent_55%)]"
      />
      {/* Шапка — на всю ширину билета, а не в колонке рядом с QR: там ей
          не хватает места и учреждение наезжает на «Student ID» */}
      <div
        className={`relative flex items-center justify-between gap-3 ${large ? "mb-4" : "mb-2"}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <BlkLogo className={`shrink-0 ${large ? "text-base" : "text-sm"}`} />
          <InstitutionBadge
            size="sm"
            short
            className="overflow-hidden border-l border-blk-border pl-2.5"
          />
        </div>
        {/* large — билет в мобилке: текст не меньше 14px */}
        <span
          className={`shrink-0 text-blk-muted uppercase ${large ? "text-sm" : "text-[10px] tracking-wider"}`}
        >
          Student ID
        </span>
      </div>
      <div className="relative flex items-center gap-3.5">
        <div className="min-w-0 flex-1">
          <div
            className={`font-medium ${large ? "line-clamp-2 text-lg leading-snug wrap-break-word" : "truncate text-sm"}`}
          >
            {student.name}
          </div>
          <div
            className={`font-mono text-blk-accent ${large ? "text-sm" : "text-[11px]"}`}
          >
            {student.id}
          </div>
          <div
            className={`mt-1 text-blk-muted ${large ? "text-sm" : "text-[10px]"}`}
          >
            Действителен до {STUDENT_CARD_VALID_UNTIL}
          </div>
        </div>
        <div className="rounded-lg bg-white p-1.5">
          <QRCodeSVG
            value={`BLK-ID:${student.id}:${student.group}`}
            size={large ? 168 : 60}
            bgColor="#ffffff"
            fgColor="#0a0a0c"
            level="M"
          />
        </div>
      </div>
    </div>
  );
}

export function StudentHeader({
  onNotification,
}: {
  /** Клик по уведомлению — открыть раздел кабинета */
  onNotification: (item: InboxItem) => void;
}) {
  const { student, program, gpa, standing } = useCurrentStudent();
  const [idOpen, setIdOpen] = useState(false);
  const { signOut, pending: signingOut } = useSignOut();
  const closeId = useCallback(() => setIdOpen(false), []);

  return (
    <header className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto_auto]">
      <div className="flex items-center gap-4 rounded-2xl border border-blk-border bg-blk-card p-5">
        <BlkLogo className="pr-2 text-3xl max-sm:hidden" />
        <Avatar seed={student.id} name={student.name} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-semibold tracking-tight sm:text-2xl">
            {student.name}
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-blk-accent/10 px-2 py-0.5 font-medium text-blk-accent">
              Группа {student.group}
            </span>
            <span className="rounded-full border border-blk-border px-2 py-0.5 text-[#c9c9cf]">
              {student.course} курс
            </span>
            <span className="text-blk-muted">{program}</span>
          </div>
        </div>
        <NotificationBell role="student" onOpen={onNotification} />
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          aria-label="Выйти"
          title="Выйти"
          className="rounded-xl border border-blk-border p-2.5 text-blk-muted transition-colors hover:border-[#ff5c8a]/40 hover:text-[#ff8fae] disabled:cursor-wait disabled:opacity-80"
        >
          <LogOut className="size-4" />
        </button>
      </div>

      <div className="flex items-center gap-4 rounded-2xl border border-blk-border bg-blk-card p-4 pr-6">
        <GpaRing gpa={gpa} />
        <div>
          <div className="text-xs text-blk-muted">Текущий GPA</div>
          {gpa === null ? (
            <div className="mt-1 max-w-44 text-xs text-[#c9c9cf]">
              Появится после первой итоговой оценки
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
                {standing.label}
              </div>
            )
          )}
          <div className="mt-0.5 text-xs text-blk-muted">1 семестр 2026</div>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setIdOpen(true)}
        aria-label="Открыть цифровой пропуск"
        className="group w-full rounded-2xl text-left transition-transform hover:-translate-y-0.5 lg:w-[290px]"
      >
        <IdCard />
        <span className="mt-1.5 flex items-center justify-center gap-1 text-[11px] text-blk-muted transition-colors group-hover:text-blk-accent">
          <QrCode className="size-3" />
          Нажмите, чтобы показать на турникете
        </span>
      </button>

      {idOpen && (
        <Modal title="Цифровой пропуск" onClose={closeId}>
          <div className="px-6 py-6">
            <IdCard large />
            <p className="mt-4 text-center text-xs text-blk-muted">
              Поднесите экран к сканеру турникета или библиотеки
            </p>
          </div>
        </Modal>
      )}
    </header>
  );
}
