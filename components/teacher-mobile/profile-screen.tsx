"use client";

import {
  BookCheck,
  Brain,
  Camera,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Layers,
  LogOut,
  Monitor,
  Settings,
  UserRoundCheck,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import {
  TeacherPhotoEditor,
  useTeacherPhoto,
} from "@/components/teacher/teacher-photo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { useSignOut } from "@/components/ui/use-sign-out";
import { useCurrentTeacher, useTeacherGroups } from "@/components/teacher/data";
import { ROLE_HOME } from "@/lib/supabase/home";
import { useDatabase } from "@/lib/data/provider";
import { curatedGroups } from "@/lib/curator/data";
import { tr, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

/** Что есть только в полной версии — ссылки на вкладки (/teacher#…). */
const FULL_ONLY: { tab: string; label: string; icon: LucideIcon }[] = lazyList(() => ([
  { tab: "gradebook", label: tr("teacher.profile_screen.vedomost_rk_i_ekzamen"), icon: BookCheck },
  { tab: "assignments", label: tr("teacher.profile_screen.moduli_zadaniya_fayly_video"), icon: Layers },
  { tab: "tests", label: tr("teacher.profile_screen.testy"), icon: ClipboardList },
]));

export function ProfileScreen({
  onSettings,
  onMemory,
}: {
  onSettings: () => void;
  /** «Память Blink» */
  onMemory: () => void;
}) {
  const { signOut, pending: signingOut } = useSignOut();
  const { id, teacher } = useCurrentTeacher();
  const groups = useTeacherGroups();
  const curated = curatedGroups(useDatabase(), id);
  // Куратору — ещё «Моя группа» (/teacher#curator)
  const fullOnly = curated.length
    ? [
        ...FULL_ONLY,
        {
          tab: "curator",
          label: tr("teacher.curator.mobile_link", { groups: curated.map((g) => g.id).join(", ") }),
          icon: UserRoundCheck,
        },
      ]
    : FULL_ONLY;
  const name = teacher?.name ?? "Преподаватель";
  const { path: photo } = useTeacherPhoto();
  const [photoOpen, setPhotoOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      {photoOpen && (
        <Modal title={tr("common.avatar_cropper.foto_profilya")} onClose={() => setPhotoOpen(false)}>
          <div className="px-6 py-5">
            <TeacherPhotoEditor id={id} name={name} />
            <p className="mt-4 text-center text-sm text-blk-muted">
              {tr("teacher.profile_screen.ostalnye_dannye_profilya_menyaet_adminis")}
            </p>
          </div>
        </Modal>
      )}
      <section className="flex items-center gap-4 rounded-2xl bg-blk-card p-4">
        <button
          type="button"
          onClick={() => setPhotoOpen(true)}
          aria-label={tr("teacher.profile_screen.izmenit_foto_profilya")}
          className="relative shrink-0 rounded-full"
        >
          <Avatar seed={id} name={name} size="lg" photo={photo} />
          <span className="absolute -right-0.5 -bottom-0.5 grid size-7 place-items-center rounded-full border border-blk-border bg-blk-card text-blk-accent">
            <Camera className="size-3.5" />
          </span>
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-base leading-snug font-semibold">{name}</div>
          {teacher && (
            <div className="mt-0.5 text-sm text-blk-muted">
              {[valueLabel(teacher.position), teacher.department]
                .filter(Boolean)
                .join(" · ")}
            </div>
          )}
          <InstitutionBadge size="sm" className="mt-2" />
        </div>
      </section>

      <section>
        <h2 className="px-1 text-sm font-medium text-blk-muted">
          {tr("teacher.profile_screen.moi_gruppy_i_predmety")}
        </h2>
        <ul className="mt-2 flex flex-col gap-2">
          {groups.map((g) => (
            <li key={g.id} className="rounded-2xl bg-blk-card px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold">{g.id}</span>
                <span className="text-sm text-blk-muted tabular-nums">
                  {tr("teacher.profile_screen.kurs_stud", { course: g.course, count: g.students.length })}
                </span>
              </div>
              <div className="mt-0.5 text-sm text-[#c9c9cf]">{g.subject}</div>
              <div className="mt-2 flex items-center gap-2 text-sm text-blk-muted">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-(--blk-track)">
                  <div
                    className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
                    style={{ width: `${g.attendance}%` }}
                  />
                </div>
                <span className="tabular-nums">
                  {tr("teacher.profile_screen.poseschaemost", { attendance: g.attendance })}
                </span>
              </div>
            </li>
          ))}
          {groups.length === 0 && (
            <li className="rounded-2xl bg-blk-card px-4 py-6 text-center text-sm text-blk-muted">
              {tr("teacher.profile_screen.v_raspisanii_poka_net_vashih")}
            </li>
          )}
        </ul>
      </section>

      <section>
        <h2 className="px-1 text-sm font-medium text-blk-muted">
          {tr("teacher.profile_screen.v_polnoy_versii")}
        </h2>
        <div className="mt-2 divide-y divide-blk-border rounded-2xl bg-blk-card">
          {fullOnly.map(({ tab, label, icon: Icon }) => (
            <Link
              key={tab}
              href={`${ROLE_HOME.teacher}#${tab}`}
              className="flex items-center gap-3 px-4 py-3.5 text-sm"
            >
              <Icon className="size-4 text-blk-accent" />
              <span className="flex-1">{label}</span>
              <ExternalLink className="size-4 text-blk-muted" />
            </Link>
          ))}
        </div>
      </section>

      <div className="divide-y divide-blk-border rounded-2xl bg-blk-card">
        <button
          type="button"
          data-open="memory"
          onClick={onMemory}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Brain className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("common.blink_memory.title")}</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        <button
          type="button"
          onClick={onSettings}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Settings className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("teacher.profile_screen.nastroyki")}</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        <Link
          href={ROLE_HOME.teacher}
          className="flex items-center gap-3 px-4 py-3.5 text-sm"
        >
          <Monitor className="size-4 text-blk-accent" />
          <span className="flex-1">{tr("teacher.profile_screen.otkryt_polnuyu_versiyu")}</span>
          <ExternalLink className="size-4 text-blk-muted" />
        </Link>
      </div>

      {teacher?.email && (
        <p data-selectable className="px-1 text-center text-sm text-blk-muted">
          {teacher.email}
        </p>
      )}

      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm text-[#ff8a94] disabled:opacity-80"
      >
        {tr("common.maintenance_screen.vyyti")}
        <LogOut className="size-4" />
      </button>
    </div>
  );
}
