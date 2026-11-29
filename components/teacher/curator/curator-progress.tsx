"use client";

import { AlertTriangle, ChartColumn, ChevronRight } from "lucide-react";
import { useState } from "react";
import { EmptyState, Glass } from "@/components/glass/glass";
import { GlassTable, TableEmpty } from "@/components/glass/table";
import { curatorTable } from "./table-class";
import { StatusBadge } from "@/components/glass/status-badge";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import { attendanceMin, attendancePercent, letter, passScore, semesterLabel, activeTerm } from "@/lib/data";
import type { RiskReason, StudentProgress } from "@/lib/curator/data";
import { tr } from "@/lib/i18n";
import { StudentStatusBadge } from "./curator-students";

const score = (v: number | null) => (v === null ? "—" : String(Math.round(v * 10) / 10));

export function RiskBadges({ risk, hideNone = false }: { risk: RiskReason[]; hideNone?: boolean }) {
  if (!risk.length)
    return hideNone ? null : <StatusBadge tone="success">{tr("teacher.curator.risk_none")}</StatusBadge>;
  return (
    <span className="flex flex-wrap gap-1.5">
      {risk.map((r) => (
        <StatusBadge key={r} tone="danger" dot>
          {r === "grade" ? tr("teacher.curator.risk_grade") : tr("teacher.curator.risk_attendance")}
        </StatusBadge>
      ))}
    </span>
  );
}

/**
 * Успеваемость и посещаемость группы за текущий семестр (только чтение):
 * средний итог, текущий балл, посещаемость, зона риска; по нажатию —
 * дисциплины студента. Оценки и отметки ставят преподаватели дисциплин.
 */
export function ProgressPanel({ rows }: { rows: StudentProgress[] }) {
  const [onlyRisk, setOnlyRisk] = useState(false);
  const [open, setOpen] = useState<StudentProgress | null>(null);
  const shown = onlyRisk ? rows.filter((r) => r.risk.length) : rows;
  const riskCount = rows.filter((r) => r.risk.length).length;
  const min = attendanceMin();

  if (!rows.length)
    return <EmptyState icon={<ChartColumn className="size-6 text-blk-muted" />} text={tr("teacher.curator.no_students")} />;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-blk-muted">
          {semesterLabel(activeTerm())} ·{" "}
          {min > 0
            ? tr("teacher.curator.risk_rule", { pass: passScore(), min })
            : tr("teacher.curator.risk_rule_grade", { pass: passScore() })}
        </p>
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-[#c9c9cf]">
          <input
            type="checkbox"
            checked={onlyRisk}
            onChange={(e) => setOnlyRisk(e.target.checked)}
            className="size-4 accent-(--color-blk-accent)"
          />
          {tr("teacher.curator.only_risk", { n: riskCount })}
        </label>
      </div>

      <Glass className="overflow-hidden rounded-[var(--g-radius-card)]">
        <GlassTable className={curatorTable("min-w-[760px]")}>
          <thead>
            <tr>
              <th className="pl-5">{tr("teacher.curator.col_student")}</th>
              <th className="text-right">{tr("teacher.curator.col_final")}</th>
              <th className="text-right">{tr("teacher.curator.col_current")}</th>
              <th className="text-right">{tr("teacher.curator.col_attendance")}</th>
              <th className="text-right">{tr("teacher.curator.col_absent")}</th>
              <th>{tr("teacher.curator.col_risk")}</th>
              <th className="pr-5">
                <span className="sr-only">{tr("teacher.curator.open_student")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && <TableEmpty colSpan={7} text={tr("teacher.curator.no_risk")} />}
            {shown.map((r) => (
              <tr
                key={r.student.id}
                onClick={() => setOpen(r)}
                className="cursor-pointer hover:bg-(--blk-surface)"
              >
                <td className="pl-5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpen(r);
                    }}
                    className="flex items-center gap-3 text-left"
                  >
                    <Avatar seed={r.student.id} name={r.student.name} />
                    <span className="min-w-0">
                      <span className="block font-medium text-blk-text">{r.student.name}</span>
                      {r.student.status !== "Активен" && <StudentStatusBadge status={r.student.status} />}
                    </span>
                  </button>
                </td>
                <td className="text-right tabular-nums">{score(r.finalAvg)}</td>
                <td className="text-right tabular-nums">{score(r.currentAvg)}</td>
                <td
                  className={`text-right tabular-nums ${
                    r.risk.includes("attendance") ? "text-[#ff8fae]" : ""
                  }`}
                >
                  {r.attendance.total ? `${r.attendance.percent}%` : "—"}
                </td>
                <td className="text-right tabular-nums">{r.attendance.total ? r.attendance.absent : "—"}</td>
                <td>
                  <RiskBadges risk={r.risk} />
                </td>
                <td className="pr-5 text-right text-blk-muted">
                  <ChevronRight aria-hidden className="ml-auto size-4" />
                </td>
              </tr>
            ))}
          </tbody>
        </GlassTable>
      </Glass>

      {open && <StudentModal row={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

function StudentModal({ row, onClose }: { row: StudentProgress; onClose: () => void }) {
  const pass = passScore();
  const low = (v: number | null) => (v !== null && v < pass ? "text-[#ff8fae]" : "");
  const a = row.attendance;
  return (
    <Modal title={row.student.name} onClose={onClose} size="lg" sheet>
      <div className="flex flex-col gap-4 px-6 py-5">
        <div className="flex flex-wrap items-center gap-2">
          <StudentStatusBadge status={row.student.status} />
          <RiskBadges risk={row.risk} hideNone />
        </div>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Box label={tr("teacher.curator.col_attendance")} value={a.total ? `${a.percent}%` : "—"} />
          <Box label={tr("teacher.curator.marked")} value={String(a.total)} />
          <Box label={tr("teacher.curator.late")} value={String(a.late)} />
          <Box label={tr("teacher.curator.col_absent")} value={String(a.absent)} />
        </dl>
        {row.failing.length > 0 && (
          <p className="flex items-start gap-2 rounded-xl border border-[#ff5c8a]/30 bg-[#ff5c8a]/10 px-4 py-2.5 text-sm text-[#ffc2d3]">
            <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
            {tr("teacher.curator.failing", { list: row.failing.join(", ") })}
          </p>
        )}
        <div className="overflow-hidden rounded-2xl border border-blk-border">
          <GlassTable className={curatorTable("min-w-[560px]")}>
            <thead>
              <tr>
                <th className="pl-4">{tr("teacher.curator.col_subject")}</th>
                <th className="text-right">{tr("teacher.curator.rk1")}</th>
                <th className="text-right">{tr("teacher.curator.rk2")}</th>
                <th className="text-right">{tr("teacher.curator.exam")}</th>
                <th className="text-right">{tr("teacher.curator.col_final")}</th>
                <th className="pr-4 text-right">{tr("teacher.curator.col_attendance")}</th>
              </tr>
            </thead>
            <tbody>
              {row.results.length === 0 && <TableEmpty colSpan={6} text={tr("teacher.curator.no_subjects")} />}
              {row.results.map((r) => (
                <tr key={r.subjectId}>
                  <td className="pl-4">
                    <div className="font-medium text-blk-text">{r.subject}</div>
                    {r.teacher && <div className="text-xs text-blk-muted">{r.teacher}</div>}
                  </td>
                  <td className={`text-right tabular-nums ${low(r.rk1)}`}>{score(r.rk1)}</td>
                  <td className={`text-right tabular-nums ${low(r.rk2)}`}>{score(r.rk2)}</td>
                  <td className={`text-right tabular-nums ${low(r.exam)}`}>{score(r.exam)}</td>
                  <td className={`text-right tabular-nums ${low(r.final)}`}>
                    {r.final === null ? "—" : `${score(r.final)} · ${letter(r.final).letter}`}
                  </td>
                  <td className="pr-4 text-right tabular-nums">
                    {r.total ? `${attendancePercent(r.attended, r.total)}%` : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </GlassTable>
        </div>
      </div>
    </Modal>
  );
}

function Box({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-blk-border bg-(--blk-surface) p-3">
      <dt className="text-xs text-blk-muted">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
