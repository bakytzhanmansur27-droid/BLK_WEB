"use client";

import { useCallback } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import { useDataApi } from "@/lib/data/provider";
import type { SubmissionView } from "./assignments-data";
import type { ReviewResult } from "./review-modal";
import { tr } from "@/lib/i18n";

/**
 * Сохранить проверку работы (принять с оценкой или вернуть на доработку) и
 * показать тост. true — сохранено. Общий для «Модулей» и мобилки.
 */
export function useReviewSubmission() {
  const api = useDataApi();
  return useCallback(
    async (s: SubmissionView, result: ReviewResult) => {
      try {
        await api.reviewSubmission(s.id, result);
      } catch (e) {
        toastDataError(e, tr("teacher.use_review.proverka_ne_sohranena"));
        return false;
      }
      if (result.decision === "accept") {
        toast.success(tr("teacher.use_review.rabota_proverena", { grade: result.grade, maxScore: s.maxScore }), {
          description: `${s.student} · ${s.assignment}`,
        });
      } else {
        toast(tr("teacher.use_review.rabota_vozvraschena_na_dorabotku"), {
          description: tr("teacher.use_review.poluchit_kommentariy", { student: s.student, comment: result.comment }),
        });
      }
      return true;
    },
    [api],
  );
}
