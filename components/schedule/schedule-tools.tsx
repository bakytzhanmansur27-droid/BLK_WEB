"use client";

import { LoaderCircle, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  Field,
  fieldClass,
  Modal,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import { toastDataError } from "@/components/ui/data-error-toast";
import { clearGroupPayload, pairsLabel } from "@/lib/data";
import { useDataApi, useDatabase } from "@/lib/data/provider";
import { tr } from "@/lib/i18n";

/**
 * «Копировать расписание группы»: выбор группы, куда копировать. Дальше —
 * тот же предпросмотр, что у импорта (ScheduleImportModal): конфликты
 * (преподаватель и аудитория в то же время заняты исходной группой —
 * подтверждаются, если это поток), режим «Добавить» / «Заменить».
 */
export function CopyScheduleModal({
  from,
  onClose,
  onPick,
}: {
  from: string;
  onClose: () => void;
  onPick: (to: string) => void;
}) {
  const db = useDatabase();
  const others = db.groups.filter((g) => g.id !== from);
  const [to, setTo] = useState(others[0]?.id ?? "");
  const count = db.lessons.filter((l) => l.group === from).length;

  return (
    <Modal title={tr("admin.schedule_tools.kopirovat_raspisanie", { from })} onClose={onClose}>
      <div className="flex flex-col gap-4 px-6 pt-5">
        <p className="text-sm text-blk-muted">
          {tr("admin.schedule_tools.v_raspisanii_te_zhe_dni", { from, pairsLabel: pairsLabel(count) })}
        </p>
        <Field label={tr("admin.schedule_tools.kuda_kopirovat")}>
          <select
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={fieldClass}
          >
            {others.map((g) => (
              <option key={g.id}>{g.id}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-5 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          className={secondaryButtonClass}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          disabled={!to || count === 0}
          onClick={() => onPick(to)}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
        >
          {tr("admin.schedule_tools.dalshe")}
        </button>
      </div>
    </Modal>
  );
}

/** «Очистить расписание группы» — с подтверждением и числом отметок. */
export function ClearScheduleModal({
  group,
  onClose,
}: {
  group: string;
  onClose: () => void;
}) {
  const db = useDatabase();
  const api = useDataApi();
  const [saving, setSaving] = useState(false);
  const lessons = db.lessons.filter((l) => l.group === group);
  const ids = new Set(lessons.map((l) => l.id));
  const marked = new Set(
    db.attendance.filter((a) => ids.has(a.lessonId)).map((a) => a.lessonId),
  ).size;

  async function clear() {
    setSaving(true);
    try {
      const report = await api.importSchedule(clearGroupPayload(db, group));
      toast.success(tr("admin.schedule_tools.raspisanie_ochischeno", { group }), {
        description: tr("admin.schedule_tools.udaleno", { pairsLabel: pairsLabel(report.deleted) }),
      });
      onClose();
    } catch (e) {
      toastDataError(e, tr("admin.schedule_tools.raspisanie_ne_ochischeno"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={tr("admin.schedule_tools.ochistit_raspisanie", { group })}
      onClose={saving ? () => {} : onClose}
    >
      <div className="space-y-2 px-6 pt-5 text-sm">
        <p>
          {tr("admin.schedule_tools.budut_udaleny_vse_pary_gruppy", { group, pairsLabel: pairsLabel(lessons.length) })}
        </p>
        {marked > 0 && (
          <p className="text-[#ff8fae]">
            {tr("admin.schedule_tools.u_est_otmetki_poseschaemosti_oni", { pairsLabel: pairsLabel(marked) })}
          </p>
        )}
        <p className="text-blk-muted">
          {tr("admin.schedule_tools.sovet_pered_ochistkoy_vygruzite_raspisan")}
        </p>
      </div>
      <div className="mt-5 flex justify-end gap-3 border-t border-blk-border px-6 py-4">
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          {tr("common.modal.otmena")}
        </button>
        <button
          type="button"
          onClick={clear}
          disabled={saving || lessons.length === 0}
          className="flex items-center gap-2 rounded-xl bg-[#ff5c8a] px-4 py-2.5 text-sm font-medium text-(--blk-on-accent) transition-colors hover:bg-[#ff8fae] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {saving ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Trash2 className="size-4" />
          )}
          {tr("admin.schedule_tools.ochistit")}
        </button>
      </div>
    </Modal>
  );
}
