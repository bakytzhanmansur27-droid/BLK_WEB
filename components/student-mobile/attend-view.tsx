"use client";

import { LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { QR_ERRORS, QR_ROTATE_SEC, type QrMarkResult } from "@/lib/data";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { useDataApi } from "@/lib/data/provider";
import { AttendError, AttendSuccess } from "./attend-result";
import { tr } from "@/lib/i18n";

type State =
  | { kind: "pending" }
  | { kind: "success"; result: QrMarkResult }
  | { kind: "error"; message: string };

/** Отметка по ссылке из QR: один запрос при открытии, ответ на экране. */
export function AttendView({
  token,
  claim,
}: {
  token: string;
  /** Пропуск из куки — если студенту пришлось войти */
  claim: string | null;
}) {
  const api = useDataApi();
  const [state, setState] = useState<State>(() =>
    token || claim
      ? { kind: "pending" }
      : { kind: "error", message: QR_ERRORS.notQr },
  );
  // Строгий режим монтирует эффект дважды — отметку отправляем один раз
  const sent = useRef(false);

  useEffect(() => {
    if ((!token && !claim) || sent.current) return;
    sent.current = true;
    api.markAttendanceByQr(token, claim).then(
      (result) => {
        navigator.vibrate?.(60);
        setState({ kind: "success", result });
      },
      (e: Error) => setState({ kind: "error", message: e.message }),
    );
  }, [api, token, claim]);

  return (
    <main className="g-transparent mx-auto flex min-h-dvh w-full max-w-[480px] flex-col bg-blk-bg px-4 pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] text-blk-text">
      <BlkLockup size={32} className="self-start gap-2.5">
        <BlkLogo className="text-2xl" />
      </BlkLockup>
      <div className="flex flex-1 flex-col items-center justify-center">
        {state.kind === "pending" ? (
          <div className="flex flex-col items-center gap-3 text-sm text-blk-muted">
            <LoaderCircle className="size-10 animate-spin text-blk-accent" />
            {tr("student.attend_view.otmechaem_poseschaemost")}
          </div>
        ) : state.kind === "success" ? (
          <AttendSuccess result={state.result} />
        ) : (
          <>
            <AttendError message={state.message} />
            {state.message === QR_ERRORS.expired && (
              <p className="mt-3 max-w-xs text-center text-sm text-blk-muted">
                {tr("student.attend_view.kod_na_ekrane_menyaetsya_kazhdye", { QR_ROTATE_SEC })}
              </p>
            )}
          </>
        )}
      </div>
      <Link
        href="/m/student"
        className="w-full rounded-2xl bg-blk-accent py-3.5 text-center text-sm font-semibold text-[#1a1014]"
      >
        {tr("student.attend_view.na_glavnuyu")}
      </Link>
    </main>
  );
}
