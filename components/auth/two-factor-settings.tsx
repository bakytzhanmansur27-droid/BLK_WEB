"use client";

import { LoaderCircle, ShieldCheck, ShieldOff } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { TotpEnroll } from "@/components/auth/totp";
import { Modal, secondaryButtonClass } from "@/components/ui/modal";
import { disableTotp, verifiedTotp, type TotpFactor } from "@/lib/auth/mfa";
import { formatShortDate } from "@/lib/data";
import { isSupabaseConfigured } from "@/lib/supabase/env";

/**
 * «Двухфакторная защита» в настройках: статус, подключить, отключить.
 * required — 2FA обязательна (админ): отключить нельзя. Потерянный телефон —
 * сброс у разработчика (/dev). Строка — для списков настроек (мобилка,
 * колокольчик, /settings).
 */
export function TwoFactorRow({
  required = false,
  className = "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm",
}: {
  required?: boolean;
  className?: string;
}) {
  const [factor, setFactor] = useState<TotpFactor | null | undefined>(
    undefined,
  );
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return setFactor(null);
    try {
      setFactor(await verifiedTotp());
    } catch {
      setFactor(null);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <>
      <button
        type="button"
        onClick={() =>
          isSupabaseConfigured
            ? setOpen(true)
            : toast("Двухфакторная защита работает с Supabase", {
                description: "В демо-режиме вход без пароля и кода",
              })
        }
        className={className}
      >
        <span className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-blk-accent" />
          Двухфакторная защита
        </span>
        <span
          className={
            factor ? "text-sm text-emerald-300" : "text-sm text-blk-muted"
          }
        >
          {factor === undefined ? "…" : factor ? "включена" : "выключена"}
        </span>
      </button>
      {open && (
        <TwoFactorModal
          factor={factor ?? null}
          required={required}
          onChanged={() => void load()}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * Тот же диалог отдельно — когда кнопка в панели, которая закрывается
 * (колокольчик): диалог рендерится вне панели и сам читает статус.
 */
export function TwoFactorDialog({
  required = false,
  onClose,
}: {
  required?: boolean;
  onClose: () => void;
}) {
  const [factor, setFactor] = useState<TotpFactor | null | undefined>(
    undefined,
  );
  useEffect(() => {
    let active = true;
    verifiedTotp()
      .then((f) => active && setFactor(f))
      .catch(() => active && setFactor(null));
    return () => {
      active = false;
    };
  }, []);
  if (factor === undefined)
    return (
      <Modal title="Двухфакторная защита" onClose={onClose}>
        <div className="flex justify-center py-6">
          <LoaderCircle className="size-5 animate-spin text-blk-accent" />
        </div>
      </Modal>
    );
  return (
    <TwoFactorModal
      factor={factor}
      required={required}
      onChanged={() => undefined}
      onClose={onClose}
    />
  );
}

function TwoFactorModal({
  factor,
  required,
  onChanged,
  onClose,
}: {
  factor: TotpFactor | null;
  required: boolean;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);

  async function disable() {
    if (!factor || pending) return;
    setPending(true);
    try {
      await disableTotp(factor.id);
      toast.success("Двухфакторная защита выключена");
      onChanged();
      onClose();
    } catch (e) {
      toast.error("Не выключено", { description: (e as Error).message });
      setPending(false);
    }
  }

  return (
    <Modal title="Двухфакторная защита" onClose={onClose}>
      {factor ? (
        <div className="flex flex-col gap-4 text-sm">
          <p className="text-blk-muted">
            Включена с {formatShortDate(factor.createdAt)}. При входе после
            пароля нужен код из приложения-аутентификатора.
          </p>
          {required ? (
            <p className="text-blk-muted">
              Для этой учётной записи защита обязательна. Потеряли телефон —
              обратитесь к разработчику платформы: он сбросит 2FA, и при
              следующем входе её можно будет настроить заново.
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void disable()}
              disabled={pending}
              className={`${secondaryButtonClass} justify-center text-[#ff8fae]`}
            >
              {pending ? (
                <LoaderCircle className="size-4 animate-spin" />
              ) : (
                <ShieldOff className="size-4" />
              )}
              Выключить
            </button>
          )}
        </div>
      ) : (
        <TotpEnroll
          onEnrolled={() => {
            toast.success("Двухфакторная защита включена");
            onChanged();
            onClose();
          }}
        />
      )}
    </Modal>
  );
}
