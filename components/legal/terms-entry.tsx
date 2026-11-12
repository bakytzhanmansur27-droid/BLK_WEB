"use client";

import { ChevronRight, FileText } from "lucide-react";
import { useState } from "react";
import { useAppStatus } from "@/components/app-status";
import { Modal } from "@/components/ui/modal";
import { formatShortDateYear } from "@/lib/data/calendar";
import { tr } from "@/lib/i18n";
import { TERMS_VERSION } from "@/lib/legal/terms";
import { TermsConsent } from "./terms-consent";
import { TermsDocument } from "./terms-document";

/**
 * Строка «Пользовательское соглашение» в настройках (все роли): открывает
 * тот же текст только для чтения — с датой и версией принятия, если они есть
 * (app_status; в демо и до миграции — только текущая версия).
 */
export function TermsEntry({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const status = useAppStatus();
  const acceptedAt = status?.terms_accepted_at;
  const acceptedVersion = status?.terms_version;

  return (
    <>
      <button
        type="button"
        data-terms-entry
        onClick={() => setOpen(true)}
        className={
          className ??
          "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm"
        }
      >
        <span className="flex min-w-0 items-center gap-2">
          <FileText aria-hidden className="size-4 shrink-0 text-blk-accent" />
          <span className="min-w-0">{tr("common.terms.title")}</span>
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-blk-muted" />
      </button>
      {open && (
        <Modal
          title={tr("common.terms.title")}
          onClose={() => setOpen(false)}
          size="lg"
          sheet
        >
          <div className="px-6 py-5">
            <TermsDocument />
            {/* Та же строка согласия, что над «Принимаю», — без кнопки */}
            <div className="mt-6 flex flex-col gap-1.5 border-t border-blk-border pt-4">
              <TermsConsent />
              <p className="text-sm text-blk-muted">
                {acceptedAt && acceptedVersion
                  ? tr("common.terms.accepted", {
                      date: formatShortDateYear(acceptedAt),
                      version: acceptedVersion,
                    })
                  : tr("common.terms.version", { version: TERMS_VERSION })}
              </p>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
