import { useState } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  fileExtension,
  SUBMISSION_ANSWER_MAX,
  type SolutionInput,
} from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import {
  ACCEPTED_SOLUTIONS,
  MAX_SOLUTION_MB,
  studentAssignments,
  useStudentId,
  type Assignment,
  type UploadState,
} from "./data";
import { tr } from "@/lib/i18n";

/**
 * Задания студента и сдача решения (файл и/или текст): проверка файла →
 * загрузка в Storage с прогрессом («Загрузка») → «На проверке». Статусы
 * берутся из базы. true — сдано.
 */
export function useAssignments() {
  const db = useDatabase();
  const api = useDataApi();
  const studentId = useStudentId();
  const [uploads, setUploads] = useState<UploadState>({});

  async function submit(a: Assignment, input: SolutionInput) {
    if (uploads[a.id]) return false;
    const { file, answer } = input;
    if (file instanceof File) {
      if (!ACCEPTED_SOLUTIONS.includes(fileExtension(file.name))) {
        toast.error(tr("student.use_solution_upload.nepodderzhivaemyy_format"), {
          description: tr("student.use_solution_upload.dopustimy", { join: ACCEPTED_SOLUTIONS.join(", ") }),
        });
        return false;
      }
      if (file.size > MAX_SOLUTION_MB * 1024 * 1024) {
        toast.error(tr("student.use_solution_upload.fayl_slishkom_bolshoy"), {
          description: tr("student.use_solution_upload.maksimum_mb", { MAX_SOLUTION_MB }),
        });
        return false;
      }
    }
    if ([...answer].length > SUBMISSION_ANSWER_MAX) {
      toast.error(tr("student.use_solution_upload.otvet_ne_dlinnee_simvolov", { SUBMISSION_ANSWER_MAX }));
      return false;
    }
    if (file === null && !answer.trim()) {
      toast.error(tr("student.use_solution_upload.prikrepite_fayl_ili_napishite_otvet"));
      return false;
    }

    const label = file instanceof File ? file.name : tr("common.course_use_solution_upload.otvet");
    setUploads((prev) => ({ ...prev, [a.id]: { file: label, progress: 0 } }));
    try {
      await api.submitSolution(a.id, input, (progress) =>
        setUploads((prev) =>
          prev[a.id] ? { ...prev, [a.id]: { ...prev[a.id], progress } } : prev,
        ),
      );
      toast.success(tr("student.use_solution_upload.reshenie_otpravleno_na_proverku"), {
        description: `${a.title}${file instanceof File ? ` · ${file.name}` : ""}`,
      });
      return true;
    } catch (e) {
      toastDataError(e, tr("student.use_solution_upload.reshenie_ne_otpravleno"));
      return false;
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

export type SubmitSolution = (
  a: Assignment,
  input: SolutionInput,
) => Promise<boolean>;
