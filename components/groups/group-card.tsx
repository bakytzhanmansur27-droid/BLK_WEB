"use client";

import { Crown, Pencil } from "lucide-react";
import { useState } from "react";
import { Avatar } from "@/components/ui/avatar";
import { Modal, secondaryButtonClass } from "@/components/ui/modal";
import {
  DAYS,
  groupCurriculum,
  groupLessons,
  shortName,
  slots,
  specialtyLabel,
  subjectName,
  type GroupView,
  type StudentStatus,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { GroupJournal } from "./group-journal";
import { tr, lazyList } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

type Tab = "students" | "schedule" | "plan" | "journal";

const tabs: { id: Tab; label: string }[] = lazyList(() => ([
  { id: "students", label: tr("admin.students_view.studenty") },
  { id: "schedule", label: tr("admin.templates.raspisanie") },
  { id: "plan", label: tr("admin.templates.uchebnyy_plan") },
  { id: "journal", label: tr("admin.group_card.zhurnal") },
]));

const statusStyles: Record<StudentStatus, string> = {
  Активен: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  Академ: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  Отчислен: "border-[#ff5c8a]/20 bg-[#ff5c8a]/10 text-[#ff8fae]",
};

/** Карточка группы: студенты, расписание на неделю, учебный план. */
export function GroupCard({
  group,
  onEdit,
  onClose,
}: {
  group: GroupView;
  onEdit: () => void;
  onClose: () => void;
}) {
  const db = useDatabase();
  const [tab, setTab] = useState<Tab>("students");

  const students = db.students
    .filter((s) => s.group === group.id && !s.archivedAt)
    .sort((a, b) => a.name.localeCompare(b.name, "ru"));
  const lessons = groupLessons(db, group.id);
  const plan = groupCurriculum(db, group.id);
  const semesters = [...new Set(plan.map((c) => c.semester))];

  const counts: Record<Tab, number> = {
    students: students.length,
    schedule: lessons.length,
    plan: plan.length,
    journal: new Set(
      db.attendance
        .filter((r) => lessons.some((l) => l.id === r.lessonId))
        .map((r) => `${r.date}|${r.lessonId}`),
    ).size,
  };

  return (
    <Modal title={tr("admin.group_card.gruppa", { id: group.id })} size="lg" onClose={onClose}>
      <div className="flex flex-wrap items-start justify-between gap-4 px-6 pt-5">
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-blk-accent/10 px-2.5 py-1 font-medium text-blk-accent">
            {tr("admin.import_modal.kurs", { course: group.course })}
          </span>
          <span className="rounded-full border border-blk-border px-2.5 py-1 text-[#c9c9cf]">
            {group.specialty
              ? specialtyLabel(group.specialty)
              : tr("admin.group_card.specialnost_ne_ukazana")}
          </span>
          <span className="rounded-full border border-blk-border px-2.5 py-1 text-[#c9c9cf]">
            {tr("admin.group_card.kurator")}{" "}
            {group.curator ? shortName(group.curator.name) : tr("common.admin_curriculum_import.ne_naznachen")}
          </span>
          <span className="rounded-full border border-blk-border px-2.5 py-1 text-[#c9c9cf]">
            {tr("admin.group_card.poseschaemost", { value: group.attendance === null ? "—" : `${group.attendance}%` })}
          </span>
        </div>
        <button type="button" onClick={onEdit} className={secondaryButtonClass}>
          <Pencil className="size-4" />
          {tr("admin.group_card.redaktirovat")}
        </button>
      </div>

      <div
        role="tablist"
        className="mx-6 mt-5 flex gap-1 rounded-xl border border-blk-border bg-[#17171b] p-1"
      >
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`flex flex-1 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors ${
              tab === t.id
                ? "bg-[#1f1f24] text-blk-text"
                : "text-blk-muted hover:text-blk-text"
            }`}
          >
            {t.label}
            <span className="text-xs text-blk-muted tabular-nums">
              {counts[t.id]}
            </span>
          </button>
        ))}
      </div>

      <div className="px-6 py-5">
        {tab === "journal" && <GroupJournal groupId={group.id} />}
        {tab === "students" && (
          <ul className="flex flex-col gap-2">
            {students.map((s) => (
              <li
                key={s.id}
                className="flex items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5"
              >
                <Avatar seed={s.id} name={s.name} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 truncate text-sm font-medium">
                    {s.name}
                    {group.headman?.id === s.id && (
                      <span className="flex items-center gap-1 rounded-full bg-amber-400/10 px-2 py-0.5 text-[11px] font-medium text-amber-300">
                        <Crown className="size-3" />
                        {tr("admin.group_card.starosta")}
                      </span>
                    )}
                  </div>
                  <div
                    data-selectable
                    className="truncate text-xs text-blk-muted"
                  >
                    {s.id} · {s.email}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusStyles[s.status]}`}
                >
                  <span className="size-1.5 rounded-full bg-current" />
                  {valueLabel(s.status)}
                </span>
              </li>
            ))}
            {students.length === 0 && (
              <Empty text={tr("admin.group_card.v_gruppe_poka_net_studentov")} />
            )}
          </ul>
        )}

        {tab === "schedule" && (
          <div className="flex flex-col gap-4">
            {DAYS.map((d, day) => {
              const dayLessons = lessons.filter((l) => l.day === day);
              if (!dayLessons.length) return null;
              return (
                <section key={d.short}>
                  <h3 className="mb-2 text-xs font-medium text-blk-muted">
                    {d.full}
                  </h3>
                  <ul className="flex flex-col gap-2">
                    {dayLessons.map((l) => (
                      <li
                        key={l.id}
                        className="flex items-center gap-4 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm"
                      >
                        <span className="w-24 shrink-0 text-xs text-blk-muted tabular-nums">
                          {slots()[l.slot].start}–{slots()[l.slot].end}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">
                            {l.subject}
                          </div>
                          <div className="truncate text-xs text-blk-muted">
                            {valueLabel(l.type)} · {l.teacher}
                          </div>
                        </div>
                        <span className="shrink-0 rounded-full bg-[#1f1f24] px-2.5 py-0.5 text-xs text-[#c9c9cf]">
                          {l.room}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
            {lessons.length === 0 && (
              <Empty text={tr("admin.group_card.v_raspisanii_u_gruppy_poka")} />
            )}
          </div>
        )}

        {tab === "plan" && (
          <div className="flex flex-col gap-4">
            {semesters.map((sem) => {
              const items = plan.filter((c) => c.semester === sem);
              return (
                <section key={sem}>
                  <h3 className="mb-2 flex items-center justify-between text-xs font-medium text-blk-muted">
                    {tr("admin.group_card.semestr", { sem })}
                    <span className="tabular-nums">
                      {tr("admin.group_card.ch_kr", { reduce: items.reduce((a, c) => a + c.hours, 0), reduce2: items.reduce((a, c) => a + c.credits, 0) })}
                    </span>
                  </h3>
                  <ul className="flex flex-col gap-2">
                    {items.map((c) => {
                      const teacher = db.teachers.find(
                        (t) => t.id === c.teacherId,
                      );
                      return (
                        <li
                          key={c.id}
                          className="flex items-center gap-4 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 text-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">
                              {subjectName(db, c.subjectId)}
                            </div>
                            <div className="truncate text-xs text-blk-muted">
                              {teacher
                                ? shortName(teacher.name)
                                : tr("admin.group_card.prepodavatel_ne_naznachen")}
                            </div>
                          </div>
                          <span className="shrink-0 text-xs text-[#c9c9cf] tabular-nums">
                            {tr("admin.group_card.ch_kr_2", { hours: c.hours, credits: c.credits })}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
            {plan.length === 0 && (
              <Empty text={tr("admin.group_card.uchebnyy_plan_gruppy_poka_pust")} />
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-dashed border-blk-border px-4 py-10 text-center text-sm text-blk-muted">
      {text}
    </div>
  );
}
