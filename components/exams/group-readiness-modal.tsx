"use client";

import { EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { useDatabase } from "@/lib/data/provider";
import { groupRoster } from "@/lib/data/selectors";
import { examsApi, isSchemaPending } from "@/lib/exams/client";
import { examDayTitle, type Exam } from "@/lib/exams/exams";
import { groupReadiness, type GroupReadiness } from "@/lib/exams/readiness";
import { tr } from "@/lib/i18n";
import { topicTitle } from "@/lib/exams/readiness";

type State =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: GroupReadiness; pool: number };

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-blk-border bg-(--blk-surface) p-3">
      <span className="text-sm text-blk-muted">{label}</span>
      <span className="text-xl font-semibold tabular-nums">{value}</span>
    </div>
  );
}

/**
 * Готовность группы к экзамену (вид преподавателя и админа): сколько
 * тренировались, средний балл режима «Экзамен», средняя готовность, слабые
 * темы, кто не начинал. Без рейтинга, студентам не показывается.
 */
export function GroupReadinessModal({
  exam,
  onClose,
}: {
  exam: Exam;
  onClose: () => void;
}) {
  const db = useDatabase();
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    const roster = groupRoster(db, exam.group).map((s) => ({ id: s.id, name: s.name }));
    Promise.all([examsApi.pool(db, exam), examsApi.attempts(db, [exam.id])])
      .then(([pool, attempts]) => {
        if (!alive) return;
        setState({
          status: "ready",
          data: groupReadiness(pool, attempts, roster),
          pool: pool.topics.reduce((n, t) => n + t.questions.length, 0),
        });
      })
      .catch((e) => {
        if (alive)
          setState({
            status: "error",
            message: isSchemaPending(e)
              ? (e as Error).message
              : tr("common.exams.prep_load_error"),
          });
      });
    return () => {
      alive = false;
    };
    // db — снимок на момент открытия окна
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exam.id]);

  return (
    <Modal title={tr("common.exams.group_title", { subject: exam.subject })} onClose={onClose} size="lg">
      <div className="flex flex-col gap-4 px-6 py-5">
        <p className="text-sm text-blk-muted">
          {exam.group} · {examDayTitle(exam.date)}, {exam.startsAt}
        </p>
        {state.status === "loading" ? (
          <p aria-busy className="text-sm text-blk-muted">{tr("common.exams.loading")}</p>
        ) : state.status === "error" ? (
          <p className="text-sm text-blk-muted">{state.message}</p>
        ) : (
          <>
            {!state.pool && (
              <p className="text-sm text-amber-200">{tr("common.exams.group_no_pool")}</p>
            )}
            <div className="grid gap-2 sm:grid-cols-3" data-group-readiness>
              <Stat
                label={tr("common.exams.group_trained")}
                value={`${state.data.trained} / ${state.data.students}`}
              />
              <Stat
                label={tr("common.exams.group_avg_score")}
                value={state.data.avgExamScore === null ? "—" : String(state.data.avgExamScore)}
              />
              <Stat
                label={tr("common.exams.group_avg_readiness")}
                value={state.data.avgReadiness === null ? "—" : `${state.data.avgReadiness}%`}
              />
            </div>
            <section className="flex flex-col gap-1.5">
              <h3 className="text-sm font-medium text-[#c9c9cf]">{tr("common.exams.weak_topics")}</h3>
              {state.data.weak.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {state.data.weak.map((w) => (
                    <li key={w.title} className="flex justify-between gap-3">
                      <span className="min-w-0 [overflow-wrap:anywhere]">{topicTitle(w.title)}</span>
                      <span className="shrink-0 text-amber-300">
                        {tr("common.exams.group_weak_students", { n: w.students })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-blk-muted">{tr("common.exams.no_data")}</p>
              )}
            </section>
            <section className="flex flex-col gap-1.5">
              <h3 className="text-sm font-medium text-[#c9c9cf]">
                {tr("common.exams.group_not_started", { n: state.data.notStarted.length })}
              </h3>
              {state.data.notStarted.length > 0 && (
                <ul className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                  {state.data.notStarted.map((name) => (
                    <li key={name} className="[overflow-wrap:anywhere]">{name}</li>
                  ))}
                </ul>
              )}
            </section>
            <p className="flex items-center gap-2 text-sm text-blk-muted">
              <EyeOff aria-hidden className="size-4 shrink-0" />
              {tr("common.exams.group_private")}
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
