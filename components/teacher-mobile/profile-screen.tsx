"use client";

import {
  BookCheck,
  Camera,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Layers,
  LogOut,
  Monitor,
  Settings,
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

/** Что есть только в полной версии — ссылки на вкладки (/teacher#…). */
const FULL_ONLY: { tab: string; label: string; icon: LucideIcon }[] = [
  { tab: "gradebook", label: "Ведомость РК и экзамен", icon: BookCheck },
  { tab: "assignments", label: "Модули: задания, файлы, видео", icon: Layers },
  { tab: "tests", label: "Тесты", icon: ClipboardList },
];

export function ProfileScreen({ onSettings }: { onSettings: () => void }) {
  const { signOut, pending: signingOut } = useSignOut();
  const { id, teacher } = useCurrentTeacher();
  const groups = useTeacherGroups();
  const name = teacher?.name ?? "Преподаватель";
  const { path: photo } = useTeacherPhoto();
  const [photoOpen, setPhotoOpen] = useState(false);

  return (
    <div className="flex flex-col gap-4">
      {photoOpen && (
        <Modal title="Фото профиля" onClose={() => setPhotoOpen(false)}>
          <div className="px-6 py-5">
            <TeacherPhotoEditor id={id} name={name} />
            <p className="mt-4 text-center text-sm text-blk-muted">
              Остальные данные профиля меняет администратор
            </p>
          </div>
        </Modal>
      )}
      <section className="flex items-center gap-4 rounded-2xl bg-blk-card p-4">
        <button
          type="button"
          onClick={() => setPhotoOpen(true)}
          aria-label="Изменить фото профиля"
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
              {[teacher.position, teacher.department]
                .filter(Boolean)
                .join(" · ")}
            </div>
          )}
          <InstitutionBadge size="sm" className="mt-2" />
        </div>
      </section>

      <section>
        <h2 className="px-1 text-sm font-medium text-blk-muted">
          Мои группы и предметы
        </h2>
        <ul className="mt-2 flex flex-col gap-2">
          {groups.map((g) => (
            <li key={g.id} className="rounded-2xl bg-blk-card px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-base font-semibold">{g.id}</span>
                <span className="text-sm text-blk-muted tabular-nums">
                  {g.course} курс · {g.students.length} студ.
                </span>
              </div>
              <div className="mt-0.5 text-sm text-[#c9c9cf]">{g.subject}</div>
              <div className="mt-2 flex items-center gap-2 text-sm text-blk-muted">
                <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#26262c]">
                  <div
                    className="h-full rounded-full bg-linear-to-r from-(--blk-accent-deep) to-blk-accent"
                    style={{ width: `${g.attendance}%` }}
                  />
                </div>
                <span className="tabular-nums">
                  посещаемость {g.attendance}%
                </span>
              </div>
            </li>
          ))}
          {groups.length === 0 && (
            <li className="rounded-2xl bg-blk-card px-4 py-6 text-center text-sm text-blk-muted">
              В расписании пока нет ваших пар
            </li>
          )}
        </ul>
      </section>

      <section>
        <h2 className="px-1 text-sm font-medium text-blk-muted">
          В полной версии
        </h2>
        <div className="mt-2 divide-y divide-blk-border rounded-2xl bg-blk-card">
          {FULL_ONLY.map(({ tab, label, icon: Icon }) => (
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
          onClick={onSettings}
          className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-sm"
        >
          <Settings className="size-4 text-blk-accent" />
          <span className="flex-1">Настройки</span>
          <ChevronRight className="size-4 text-blk-muted" />
        </button>
        <Link
          href={ROLE_HOME.teacher}
          className="flex items-center gap-3 px-4 py-3.5 text-sm"
        >
          <Monitor className="size-4 text-blk-accent" />
          <span className="flex-1">Открыть полную версию</span>
          <ExternalLink className="size-4 text-blk-muted" />
        </Link>
      </div>

      {teacher?.email && (
        <p className="px-1 text-center text-sm text-blk-muted">
          {teacher.email}
        </p>
      )}

      <button
        type="button"
        onClick={signOut}
        disabled={signingOut}
        className="flex items-center justify-between rounded-2xl bg-blk-card px-4 py-3.5 text-sm text-[#ff8fae] disabled:opacity-80"
      >
        Выйти
        <LogOut className="size-4" />
      </button>
    </div>
  );
}
