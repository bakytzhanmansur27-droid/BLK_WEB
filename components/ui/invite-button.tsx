"use client";

import { LoaderCircle, MailPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { inviteText, type ImportKind, type InviteResult } from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import { toastDataError } from "./data-error-toast";

/** Итог приглашения — тостом нужного цвета. */
export function toastInvite(result: InviteResult | undefined) {
  if (!result) return;
  const text = inviteText(result);
  if (result.status === "error")
    toast.warning("Запись сохранена, но письмо не ушло", { description: text });
  else if (result.status === "demo") toast(text);
  else toast.success(text);
}

/** Пригласить человека и показать итог; ошибка запроса — тостом. */
export function useInvite() {
  const api = useDataApi();
  return async (kind: ImportKind, id: string) => {
    try {
      const [result] = await api.invitePeople(kind, [id]);
      toastInvite(result);
    } catch (e) {
      toastDataError(e, "Приглашение не отправлено");
    }
  };
}

/** Блок в карточке: «Отправить приглашение повторно». */
export function ResendInvite({
  kind,
  id,
  email,
}: {
  kind: ImportKind;
  id: string;
  email: string;
}) {
  const invite = useInvite();
  const [pending, setPending] = useState(false);
  return (
    <div className="mx-6 mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blk-border bg-[#17171b] px-3.5 py-3 text-xs text-blk-muted">
      <span>
        Аккаунт: письмо со ссылкой для входа уходит на{" "}
        <span className="text-[#e4e4e9]">{email}</span>
      </span>
      <button
        type="button"
        disabled={pending}
        onClick={async () => {
          setPending(true);
          await invite(kind, id);
          setPending(false);
        }}
        className="flex items-center gap-1.5 rounded-lg border border-blk-border px-3 py-1.5 text-sm text-[#e4e4e9] transition-colors hover:border-blk-accent/40 hover:text-blk-text disabled:cursor-wait disabled:opacity-70"
      >
        {pending ? (
          <LoaderCircle className="size-4 animate-spin" />
        ) : (
          <MailPlus className="size-4 text-blk-accent" />
        )}
        Отправить приглашение повторно
      </button>
    </div>
  );
}
