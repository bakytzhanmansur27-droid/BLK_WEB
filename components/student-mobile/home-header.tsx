"use client";

import { WifiOff } from "lucide-react";
import { Glass } from "@/components/glass/glass";
import { GPA_PENDING } from "@/components/student/subject-progress";
import { Avatar } from "@/components/ui/avatar";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Шапка Главной: фото → Профиль, полное имя, группа и связь, чип GPA → Оценки. */
export function HomeHeader({
  id,
  name,
  group,
  course,
  gpa,
  online,
  onProfile,
  onGrades,
}: {
  id: string;
  name: string;
  group: string;
  course: number;
  gpa: number | null;
  online: boolean;
  onProfile: () => void;
  onGrades: () => void;
}) {
  return (
    <div className="flex h-[54px] items-center gap-3 px-5">
      <button
        type="button"
        onClick={onProfile}
        aria-label={tr("student.mobile_app.profil")}
        className="g-pressable shrink-0 rounded-full"
      >
        <Avatar seed={id} name={name} size="md" glass />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <div className="truncate text-lg font-semibold tracking-[-0.01em]">
          {name}
        </div>
        <div className="flex items-center gap-2 text-[13px] text-blk-muted">
          <span className="min-w-0 truncate">
            {tr("student.mobile_app.gruppa_kurs", { group, course })}
          </span>
          <span
            className={`flex shrink-0 items-center gap-[5px] ${online ? "text-(--g-online)" : "text-amber-300"}`}
          >
            {online ? (
              <span className="g-online-dot" />
            ) : (
              <WifiOff className="size-3" />
            )}
            {valueLabel(
              online
                ? tr("common.blink_entry.onlayn")
                : tr("common.blink_entry.ne_v_seti"),
            )}
          </span>
        </div>
      </div>
      <Glass
        as="button"
        neon
        type="button"
        onClick={onGrades}
        aria-label={
          gpa === null
            ? `GPA ${valueLabel(GPA_PENDING())}`
            : `GPA ${gpa.toFixed(2)}`
        }
        className="g-neon-sm g-pressable flex h-[52px] w-[68px] shrink-0 flex-col items-center justify-center rounded-[var(--g-radius-tile)] text-(--g-accent-faint)"
      >
        <span className="text-lg leading-[1.1] font-bold tabular-nums">
          {gpa === null ? "—" : gpa.toFixed(2)}
        </span>
        <span className="text-[10px] tracking-[0.1em] text-(--g-accent-soft)">
          GPA
        </span>
      </Glass>
    </div>
  );
}
