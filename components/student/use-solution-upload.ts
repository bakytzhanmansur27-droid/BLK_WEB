import { useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { fileExtension } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  ACCEPTED_SOLUTIONS,
  MAX_SOLUTION_MB,
  studentAssignments,
  useStudentId,
  type Assignment,
  type UploadState,
} from "./data";

/**
 * Задания студента и сдача решения: проверка файла → загрузка в Storage
 * с прогрессом («Загрузка») → «На проверке». Статусы берутся из базы.
 */
export function useAssignments() {
  const db = useDatabase();
  const api = useDataApi();
  const studentId = useStudentId();
  const [uploads, setUploads] = useState<UploadState>({});

  async function submit(a: Assignment, file: File) {
    if (uploads[a.id]) return;
    if (!ACCEPTED_SOLUTIONS.includes(fileExtension(file.name))) {
      toast.error("Неподдерживаемый формат", {
        description: `Допустимы: ${ACCEPTED_SOLUTIONS.join(", ")}`,
      });
      return;
    }
    if (file.size > MAX_SOLUTION_MB * 1024 * 1024) {
      toast.error("Файл слишком большой", {
        description: `Максимум ${MAX_SOLUTION_MB} МБ`,
      });
      return;
    }

    setUploads((prev) => ({
      ...prev,
      [a.id]: { file: file.name, progress: 0 },
    }));
    try {
      await api.submitSolution(a.id, file, (progress) =>
        setUploads((prev) =>
          prev[a.id] ? { ...prev, [a.id]: { ...prev[a.id], progress } } : prev,
        ),
      );
      toast.success("Решение отправлено на проверку", {
        description: `${a.title} · ${file.name}`,
      });
    } catch (e) {
      toastDataError(e, "Решение не отправлено");
    } finally {
      setUploads((prev) => {
        const next = { ...prev };
        delete next[a.id];
        return next;
      });
    }
  }

  return {
    assignments: studentAssignments(db, studentId, uploads),
    submit,
  };
}

export type SubmitSolution = (a: Assignment, file: File) => void;
