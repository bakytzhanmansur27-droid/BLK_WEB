"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { useDataApi } from "@/lib/data/provider";
import type { SubmissionView } from "./assignments-data";
import type { ReviewResult } from "./review-modal";

/**
 * Сохранить проверку работы (принять с оценкой или вернуть на доработку) и
 * показать тост. true — сохранено. Общий для «Задания & Файлы» и мобилки.
 */
export function useReviewSubmission() {
  const api = useDataApi();
  return useCallback(
    async (s: SubmissionView, result: ReviewResult) => {
      try {
        await api.reviewSubmission(s.id, result);
      } catch (e) {
        toastDataError(e, "Проверка не сохранена");
        return false;
      }
      if (result.decision === "accept") {
        toast.success(`Работа проверена · ${result.grade}/${s.maxScore}`, {
          description: `${s.student} · ${s.assignment}`,
        });
      } else {
        toast("Работа возвращена на доработку", {
          description: `${s.student} получит комментарий: «${result.comment}»`,
        });
      }
      return true;
    },
    [api],
  );
}
