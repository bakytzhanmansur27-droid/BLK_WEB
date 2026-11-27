"use client";

import { tr } from "@/lib/i18n";
import { ExamsManager } from "./exams-manager";

/** /exams — экзамены, зачёты и ИГА всех групп учреждения. */
export function ExamsAdminView() {
  return (
    <main className="flex min-w-0 flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-7">
      <header>
        <h1 className="text-[34px] leading-tight font-semibold tracking-tight">
          {tr("common.titles.exams")}
        </h1>
        <p className="mt-1 text-sm text-blk-muted">{tr("common.exams.admin_subtitle")}</p>
      </header>
      <div className="max-w-4xl">
        <ExamsManager teacherId={null} />
      </div>
    </main>
  );
}
