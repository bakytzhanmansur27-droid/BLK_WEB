"use client";

import { Download, FileUp, Pencil, Plus, Search, Users, X } from "lucide-react";
import { useDeferredValue, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { downloadTuitionTemplate } from "@/components/import/templates";
import { secondaryButtonClass, selectClass } from "@/components/ui/modal";
import { Pagination } from "@/components/ui/pagination";
import {
  almatyToday,
  compareGroupCodes,
  dayText,
  moneyText,
  parseTuitionTable,
  tuitionSummary,
  type Student,
  type TuitionRawRow,
} from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { readSpreadsheet, SpreadsheetError } from "@/lib/xlsx";
import { ApplyGroupModal } from "./apply-group-modal";
import { PlanModal } from "./plan-modal";
import { TuitionImportModal } from "./tuition-import-modal";
import type { PaymentsAdminData } from "./use-payments-admin";
import { PaymentProgress } from "./ui";

const PAGE_SIZE = 15;

type Show = "all" | "noplan" | "debt";

/**
 * «Планы»: студенты на платной основе (и все, у кого есть план на год) —
 * сумма, оплачено, остаток, ближайший платёж; «Задать» / «Изменить»,
 * «Применить к группе», шаблон и импорт из Excel.
 */
export function PlansPanel({
  year,
  data,
  onChanged,
  onOpenStudent,
}: {
  year: number;
  data: PaymentsAdminData;
  onChanged: () => void;
  /** Карточка оплаты студента (история чеков) */
  onOpenStudent?: (studentId: string) => void;
}) {
  const db = useDatabase();
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [show, setShow] = useState<Show>("all");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Student | null>(null);
  const [applying, setApplying] = useState(false);
  const [importing, setImporting] = useState<{
    fileName: string;
    rows: TuitionRawRow[];
  } | null>(null);
  const today = almatyToday();

  const plansByStudent = useMemo(
    () =>
      new Map(
        data.plans
          .filter((p) => p.academicYear === year)
          .map((p) => [p.studentId, p]),
      ),
    [data.plans, year],
  );

  const rows = useMemo(
    () =>
      db.students
        .filter(
          (s) =>
            (s.funding === "Платное" && !s.archivedAt) ||
            plansByStudent.has(s.id),
        )
        .map((s) => {
          const plan = plansByStudent.get(s.id) ?? null;
          return {
            student: s,
            plan,
            summary: plan
              ? tuitionSummary(
                  plan,
                  data.payments.filter((p) => p.planId === plan.id),
                  today,
                )
              : null,
          };
        })
        .sort(
          (a, b) =>
            compareGroupCodes(a.student.group, b.student.group) ||
            a.student.name.localeCompare(b.student.name, "ru"),
        ),
    [db.students, plansByStudent, data.payments, today],
  );

  const groups = [...new Set(rows.map((r) => r.student.group))].sort(
    compareGroupCodes,
  );
  // Фильтр — по отложенному значению: ввод не ждёт пересчёта таблицы
  const q = useDeferredValue(query).trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (group === "all" || r.student.group === group) &&
      (show === "all" ||
        (show === "noplan" && !r.plan) ||
        (show === "debt" && !!r.summary && r.summary.remaining > 0)) &&
      (!q ||
        r.student.name.toLowerCase().includes(q) ||
        r.student.id.toLowerCase().includes(q)),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const start = (currentPage - 1) * PAGE_SIZE;
  const pageRows = filtered.slice(start, start + PAGE_SIZE);
  const withoutPlan = rows.filter(
    (r) => !r.plan && r.student.funding === "Платное",
  ).length;
  const hasFilters = q !== "" || group !== "all" || show !== "all";

  async function onFile(file: File) {
    try {
      const parsed = parseTuitionTable(await readSpreadsheet(file));
      if (!parsed.ok) return toast.error(parsed.error);
      setImporting({ fileName: file.name, rows: parsed.rows });
    } catch (e) {
      toast.error(
        e instanceof SpreadsheetError ? e.message : "Не удалось прочитать файл",
      );
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-blk-border bg-blk-card p-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-2.5 transition-colors focus-within:border-blk-accent/60">
          <Search className="size-4 text-blk-muted" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="ФИО или ID студента"
            aria-label="Поиск студента"
            className="w-full bg-transparent text-sm text-blk-text outline-none placeholder:text-blk-muted"
          />
        </label>
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setPage(1);
          }}
          aria-label="Группа"
          className={`${selectClass} min-w-[130px]`}
        >
          <option value="all">Все группы</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <select
          value={show}
          onChange={(e) => {
            setShow(e.target.value as Show);
            setPage(1);
          }}
          aria-label="Показать"
          className={`${selectClass} min-w-[150px]`}
        >
          <option value="all">Все</option>
          <option value="noplan">Без плана</option>
          <option value="debt">С остатком</option>
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setGroup("all");
              setShow("all");
              setPage(1);
            }}
            className="flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm text-blk-muted transition-colors hover:text-blk-text"
          >
            <X className="size-4" />
            Сбросить
          </button>
        )}
        <div className="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          <button
            type="button"
            onClick={() => setApplying(true)}
            className={secondaryButtonClass}
          >
            <Users className="size-4 text-blk-accent" />
            Применить к группе
          </button>
          <button
            type="button"
            onClick={() => downloadTuitionTemplate(db, year)}
            className={secondaryButtonClass}
          >
            <Download className="size-4 text-blk-accent" />
            Шаблон
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className={secondaryButtonClass}
          >
            <FileUp className="size-4 text-blk-accent" />
            Импорт из Excel
          </button>
        </div>
      </section>
      <input
        ref={fileRef}
        type="file"
        accept=".xlsx,.csv"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onFile(file);
        }}
      />

      {withoutPlan > 0 && (
        <p className="rounded-2xl border border-amber-300/25 bg-amber-300/5 px-4 py-3 text-sm text-amber-300">
          Без плана на этот год: {withoutPlan}{" "}
          {withoutPlan === 1 ? "студент" : "студентов"} на платной основе — они
          видят «План оплаты ещё не задан».
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3.5 pr-4 pl-5 font-medium">Студент</th>
                <th className="py-3.5 pr-4 font-medium">Группа</th>
                <th className="py-3.5 pr-4 font-medium">К оплате</th>
                <th className="py-3.5 pr-4 font-medium">Оплачено</th>
                <th className="py-3.5 pr-4 font-medium">Остаток</th>
                <th className="py-3.5 pr-4 font-medium">Ближайший платёж</th>
                <th className="py-3.5 pr-5 text-right font-medium">План</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map(({ student: s, plan, summary }) => (
                <tr
                  key={s.id}
                  className="border-b border-blk-border/70 align-top transition-colors last:border-0 hover:bg-[#17171b]"
                >
                  <td className="py-3 pr-4 pl-5">
                    {onOpenStudent ? (
                      <button
                        type="button"
                        onClick={() => onOpenStudent(s.id)}
                        className="text-left font-medium hover:text-blk-accent"
                      >
                        {s.name}
                      </button>
                    ) : (
                      <div className="font-medium">{s.name}</div>
                    )}
                    <div className="text-xs text-blk-muted">
                      {s.id}
                      {s.funding !== "Платное" &&
                        ` · ${s.funding ?? "основа не указана"}`}
                    </div>
                  </td>
                  <td className="py-3 pr-4 text-[#e4e4e9]">{s.group}</td>
                  {summary && plan ? (
                    <>
                      <td className="py-3 pr-4 tabular-nums">
                        {moneyText(summary.due)}
                        {summary.discount > 0 && (
                          <div className="text-xs text-blk-muted">
                            скидка {moneyText(summary.discount)}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-emerald-300 tabular-nums">
                        {moneyText(summary.paid)}
                      </td>
                      <td className="py-3 pr-4">
                        <div
                          className={`tabular-nums ${summary.overdueAmount ? "text-[#ff8fae]" : summary.remaining ? "" : "text-emerald-300"}`}
                        >
                          {moneyText(summary.remaining)}
                        </div>
                        <PaymentProgress
                          value={summary.progress}
                          className="mt-1.5 w-28"
                        />
                      </td>
                      <td className="py-3 pr-4 tabular-nums">
                        {summary.next ? (
                          <span
                            className={
                              summary.next.status === "overdue"
                                ? "text-[#ff8fae]"
                                : ""
                            }
                          >
                            {dayText(summary.next.dueDate)} ·{" "}
                            {moneyText(summary.next.left)}
                          </span>
                        ) : (
                          <span className="text-blk-muted">
                            {plan.schedule.length
                              ? "всё оплачено"
                              : "без графика"}
                          </span>
                        )}
                      </td>
                    </>
                  ) : (
                    <td colSpan={4} className="py-3 pr-4 text-blk-muted">
                      План на этот год не задан
                    </td>
                  )}
                  <td className="py-3 pr-5 text-right">
                    <button
                      type="button"
                      onClick={() => setEditing(s)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                        plan
                          ? "text-blk-muted hover:bg-[#1f1f24] hover:text-blk-accent"
                          : "text-blk-accent hover:bg-blk-accent/10"
                      }`}
                      aria-label={`${plan ? "Изменить" : "Задать"} план: ${s.name}`}
                    >
                      {plan ? (
                        <Pencil className="size-4" />
                      ) : (
                        <Plus className="size-4" />
                      )}
                      {plan ? "Изменить" : "Задать"}
                    </button>
                  </td>
                </tr>
              ))}
              {pageRows.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="py-14 text-center text-sm text-blk-muted"
                  >
                    {rows.length
                      ? "Никого не найдено"
                      : "Студентов на платной основе нет — основа обучения задаётся в карточке студента"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={currentPage}
          totalPages={totalPages}
          rangeStart={start + 1}
          rangeEnd={start + pageRows.length}
          total={filtered.length}
          onPageChange={setPage}
        />
      </section>

      {editing && (
        <PlanModal
          student={editing}
          year={year}
          plan={plansByStudent.get(editing.id) ?? null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      )}
      {applying && (
        <ApplyGroupModal
          year={year}
          group={group === "all" ? null : group}
          plans={data.plans}
          onClose={() => setApplying(false)}
          onSaved={() => {
            setApplying(false);
            onChanged();
          }}
        />
      )}
      {importing && (
        <TuitionImportModal
          fileName={importing.fileName}
          rows={importing.rows}
          plans={data.plans}
          onClose={() => setImporting(null)}
          onDone={onChanged}
        />
      )}
    </div>
  );
}
