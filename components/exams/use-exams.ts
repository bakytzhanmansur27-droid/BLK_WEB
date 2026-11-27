"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useDatabase } from "@/lib/data/provider";
import { examsApi, isSchemaPending } from "@/lib/exams/client";
import type { Exam } from "@/lib/exams/exams";
import { tr } from "@/lib/i18n";

export type ExamsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; exams: Exam[] };

/**
 * Экзамены, видимые пользователю: в Supabase — что отдал RLS, в демо — все,
 * а visible() сужает до своей группы / своих групп. reload() — после записи.
 */
export function useExams(visible?: (exam: Exam) => boolean) {
  const db = useDatabase();
  const dbRef = useRef(db);
  useEffect(() => {
    dbRef.current = db;
  });
  const [state, setState] = useState<ExamsState>({ status: "loading" });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    examsApi
      .list(dbRef.current)
      .then((exams) => {
        if (alive) setState({ status: "ready", exams });
      })
      .catch((e) => {
        if (!alive) return;
        setState({
          status: "error",
          message: isSchemaPending(e)
            ? (e as Error).message
            : tr("common.exams.load_error"),
        });
      });
    return () => {
      alive = false;
    };
  }, [version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const exams =
    state.status === "ready"
      ? visible
        ? state.exams.filter(visible)
        : state.exams
      : [];
  return { state, exams, reload };
}
