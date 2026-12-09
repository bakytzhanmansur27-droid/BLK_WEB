"use client";

import { LoaderCircle, LogOut, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/avatar";
import { formatClock, formatShortDate } from "@/lib/data";
import { createClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { tr, lazyMap } from "@/lib/i18n";

/** Последние входы — столько строк. */
const LIMIT = 50;

const ROLE_LABEL: Record<string, string> = lazyMap(() => ({
  admin: tr("admin.login_journal.admin"),
  teacher: tr("common.role_gate.prepodavatel"),
  student: tr("common.role_gate.student"),
}));

type LoginEvent = {
  id: number;
  createdAt: string;
  device: string;
  name: string;
  role: string;
};

/**
 * Журнал входов учреждения (login_events, миграция 20261103120100_login_events):
 * кто, когда и с какого устройства вошёл по паролю. Видит только админ своего
 * учреждения (RLS). Ниже — выход этого аккаунта на всех других устройствах.
 */
export function LoginJournal() {
  const [events, setEvents] = useState<LoginEvent[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) return;
    setLoading(true);
    const { data, error: e } = await createClient()
      .from("login_events")
      .select("id, created_at, device, profiles(full_name, role)")
      .order("created_at", { ascending: false })
      .limit(LIMIT);
    setLoading(false);
    if (e) return setError(tr("admin.login_journal.zhurnal_ne_zagruzilsya_poprobuyte_esche"));
    setError(null);
    setEvents(
      (data ?? []).map((row) => {
        const raw = row.profiles as unknown;
        const profile = (Array.isArray(raw) ? raw[0] : raw) as {
          full_name?: string;
          role?: string;
        } | null;
        return {
          id: row.id as number,
          createdAt: row.created_at as string,
          device: row.device as string,
          name: profile?.full_name || "—",
          role: ROLE_LABEL[profile?.role ?? ""] ?? "",
        };
      }),
    );
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  async function signOutOthers() {
    if (signingOut) return;
    setSigningOut(true);
    const { error: e } = await createClient().auth.signOut({ scope: "others" });
    setSigningOut(false);
    if (e)
      toast.error(tr("admin.login_journal.ne_udalos_zavershit_sessii"), {
        description: tr("common.use_sign_out.proverte_soedinenie_i_poprobuyte_esche"),
      });
    else toast.success(tr("admin.login_journal.vy_vyshli_na_vseh_drugih"));
  }

  if (!isSupabaseConfigured)
    return (
      <p className="text-sm text-blk-muted">
        {tr("admin.login_journal.zhurnal_vhodov_vedetsya_s_podklyuchennym")}
      </p>
    );

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <div className="flex items-center gap-3 text-sm text-[#ff8a94]">
          {error}
          <button
            type="button"
            onClick={() => void load()}
            className="flex items-center gap-1 text-blk-muted hover:text-blk-text"
          >
            <RotateCcw className="size-4" />
            {tr("common.role_gate.povtorit")}
          </button>
        </div>
      ) : events === null ? (
        <div className="flex items-center gap-2 text-sm text-blk-muted">
          <LoaderCircle className="size-4 animate-spin text-blk-accent" />
          {tr("admin.journal_panel.zagruzhaem_zhurnal")}
        </div>
      ) : events.length === 0 ? (
        <p className="text-sm text-blk-muted">{tr("admin.login_journal.vhodov_poka_ne_bylo")}</p>
      ) : (
        <ul className="max-h-96 divide-y divide-blk-border overflow-y-auto">
          {events.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              <Avatar name={e.name} seed={e.name} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {e.name}
                  {e.role && (
                    <span className="ml-2 text-xs font-normal text-blk-muted">
                      {e.role}
                    </span>
                  )}
                </div>
                <div className="text-xs text-blk-muted">{e.device}</div>
              </div>
              <div className="shrink-0 text-right text-xs text-blk-muted tabular-nums">
                {formatShortDate(e.createdAt)}
                <br />
                {formatClock(e.createdAt)}
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="flex items-center gap-2 rounded-xl border border-blk-border px-4 py-2.5 text-sm text-[#c9c9cf] transition-colors hover:bg-(--blk-surface-2) disabled:opacity-60"
        >
          <RotateCcw className="size-4" />
          {tr("admin.login_journal.obnovit")}
        </button>
        <button
          type="button"
          onClick={() => void signOutOthers()}
          disabled={signingOut}
          className="flex items-center gap-2 rounded-xl border border-[#ff5c6c]/30 px-4 py-2.5 text-sm text-[#ff8a94] transition-colors hover:bg-[#ff5c6c]/10 disabled:opacity-60"
        >
          {signingOut ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <LogOut className="size-4" />
          )}
          {tr("admin.login_journal.vyyti_na_drugih_ustroystvah")}
        </button>
      </div>
    </div>
  );
}
