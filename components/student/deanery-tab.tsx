"use client";

import {
  CircleCheck,
  Download,
  FilePlus2,
  FileText,
  LoaderCircle,
  ScrollText,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  primaryButtonClass,
  usePendingSubmit,
} from "@/components/ui/modal";
import { REQUEST_LANGUAGES, type RequestLanguage } from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";
import {
  DOCUMENT_TYPES,
  useDeanRequests,
  type DeanRequest,
  type DocumentType,
} from "./data";
import { tr } from "@/lib/i18n";
import { valueLabel } from "@/lib/i18n/values";

const LANGUAGES = Object.values(REQUEST_LANGUAGES);

type Draft = Pick<DeanRequest, "type" | "purpose" | "language" | "format">;

function RequestModal({
  initialType,
  onClose,
  onSubmit,
}: {
  initialType: DocumentType;
  onClose: () => void;
  onSubmit: (draft: Draft) => Promise<void> | void;
}) {
  const [pending, submit] = usePendingSubmit();
  const [draft, setDraft] = useState<Draft>({
    type: initialType,
    purpose: "",
    language: LANGUAGES[0],
    format: "Электронный",
  });
  const [error, setError] = useState<string>();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!draft.purpose.trim()) {
      setError(tr("student.deanery_tab.ukazhite_kuda_predostavlyaetsya_dokument"));
      return;
    }
    void submit(() => onSubmit({ ...draft, purpose: draft.purpose.trim() }));
  }

  return (
    <Modal title={tr("student.deanery_tab.zakazat_spravku")} onClose={onClose}>
      <form onSubmit={handleSubmit} noValidate>
        <div className="grid grid-cols-2 gap-4 px-6 py-5">
          <div className="col-span-2 flex flex-col gap-1.5">
            <span className="text-xs font-medium text-[#c9c9cf]">{tr("student.deanery_tab.dokument")}</span>
            <div
              role="radiogroup"
              aria-label={tr("student.deanery_tab.dokument")}
              className="grid grid-cols-2 gap-2"
            >
              {DOCUMENT_TYPES.map((t) => {
                const active = draft.type === t;
                return (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setDraft((d) => ({ ...d, type: t }))}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-3 text-left text-sm transition-colors ${
                      active
                        ? "border-blk-accent/50 bg-blk-accent/10 text-blk-accent"
                        : "border-blk-border bg-(--blk-surface) text-[#c9c9cf] hover:border-[#34343b]"
                    }`}
                  >
                    {t === "Транскрипт" ? (
                      <ScrollText className="size-4 shrink-0" />
                    ) : (
                      <FileText className="size-4 shrink-0" />
                    )}
                    {valueLabel(t)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="col-span-2">
            <Field label={tr("student.deanery_tab.kuda_predostavlyaetsya")} error={error}>
              <input
                autoFocus
                value={draft.purpose}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, purpose: e.target.value }));
                  setError(undefined);
                }}
                placeholder={tr("student.deanery_tab.naprimer_con_voenkomat_rabotodatel")}
                className={fieldClass}
              />
            </Field>
          </div>
          <Field label={tr("common.language.title")}>
            <select
              value={draft.language}
              onChange={(e) =>
                setDraft((d) => ({ ...d, language: e.target.value }))
              }
              className={fieldClass}
            >
              {LANGUAGES.map((l) => (
                <option key={l}>{valueLabel(l)}</option>
              ))}
            </select>
          </Field>
          <Field label={tr("student.deanery_tab.format")}>
            <select
              value={draft.format}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  format: e.target.value as Draft["format"],
                }))
              }
              className={fieldClass}
            >
              <option>{tr("common.value.1lvi0k8")}</option>
              <option>{tr("common.value.10llx1k")}</option>
            </select>
          </Field>
        </div>
        <ModalActions
          submitLabel={tr("student.deanery_tab.otpravit_zayavku")}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}

export function DeaneryTab() {
  const api = useDataApi();
  const requests = useDeanRequests();
  const [modalType, setModalType] = useState<DocumentType | null>(null);

  const closeModal = useCallback(() => setModalType(null), []);

  // Заявка стала готовой (в демо — имитация деканата, в Supabase — изменение
  // из базы через Realtime) → уведомление. Уже готовые при загрузке не трогаем.
  const statusesRef = useRef<Map<string, DeanRequest["status"]> | null>(null);
  useEffect(() => {
    const prev = statusesRef.current;
    statusesRef.current = new Map(requests.map((r) => [r.id, r.status]));
    if (!prev) return;
    for (const r of requests) {
      if (r.status !== "Готово" || prev.get(r.id) !== "В обработке") continue;
      toast.success(tr("student.deanery_tab.dokument_gotov"), {
        description:
          r.format === "Электронный"
            ? tr("student.deanery_tab.mozhno_skachat", { type: valueLabel(r.type), id: r.id })
            : tr("student.deanery_tab.zaberite_v_kab_104", { type: valueLabel(r.type), id: r.id }),
      });
    }
  }, [requests]);

  async function handleSubmit(draft: Draft) {
    const language = (Object.keys(REQUEST_LANGUAGES) as RequestLanguage[]).find(
      (k) => REQUEST_LANGUAGES[k] === draft.language,
    );
    let id: string;
    try {
      ({ id } = await api.createDeanRequest({
        ...draft,
        language: language ?? "ru",
      }));
    } catch (e) {
      toastDataError(e, tr("student.deanery_tab.zayavka_ne_otpravlena"));
      return;
    }
    setModalType(null);
    toast.success(tr("student.deanery_tab.zayavka_otpravlena_v_dekanat"), {
      description: tr("student.deanery_tab.obychno_gotovitsya_1_rabochiy_den", { type: valueLabel(draft.type), id }),
    });
  }

  function handleDownload(r: DeanRequest) {
    toast(tr("student.deanery_tab.skachivanie_nedostupno_v_demo"), {
      description: tr("student.deanery_tab.pdf_s_ecp_poyavitsya_posle", { type: valueLabel(r.type), id: r.id }),
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:grid-cols-2">
        {DOCUMENT_TYPES.map((t) => (
          <section
            key={t}
            className="flex items-center gap-4 rounded-2xl border border-blk-border bg-blk-card p-5"
          >
            <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-blk-accent/10 text-blk-accent">
              {t === "Транскрипт" ? (
                <ScrollText className="size-6" />
              ) : (
                <FileText className="size-6" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-medium">{valueLabel(t)}</h3>
              <p className="mt-0.5 text-xs text-blk-muted">
                {valueLabel(t === "Транскрипт"
                  ? tr("student.deanery_tab.vypiska_ocenok_i_gpa_za")
                  : tr("student.deanery_tab.podtverzhdaet_status_studenta_dlya_con"))}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setModalType(t)}
              className={primaryButtonClass}
            >
              <FilePlus2 className="size-4" />
              {tr("student.deanery_tab.zakazat_spravku")}
            </button>
          </section>
        ))}
      </div>

      <section className="overflow-hidden rounded-2xl border border-blk-border bg-blk-card">
        <h2 className="border-b border-blk-border px-6 py-4 text-lg font-medium">
          {tr("student.deanery_tab.istoriya_zaprosov")}
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-blk-border text-xs text-blk-muted">
                <th className="py-3 pr-4 pl-6 font-medium">№</th>
                <th className="py-3 pr-4 font-medium">{tr("student.deanery_tab.dokument")}</th>
                <th className="py-3 pr-4 font-medium">{tr("student.deanery_tab.kuda")}</th>
                <th className="py-3 pr-4 font-medium">{tr("student.deanery_tab.yazyk_format")}</th>
                <th className="py-3 pr-4 font-medium">{tr("common.value.vqvusz")}</th>
                <th className="py-3 pr-4 font-medium">{tr("common.value.rjiojw")}</th>
                <th className="py-3 pr-6 text-right font-medium" />
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-blk-border/70 last:border-0 hover:bg-(--blk-surface)"
                >
                  <td
                    data-selectable
                    className="py-3 pr-4 pl-6 font-mono text-xs text-[#c9c9cf]"
                  >
                    {r.id}
                  </td>
                  <td className="py-3 pr-4 font-medium">{valueLabel(r.type)}</td>
                  <td className="py-3 pr-4 text-[#c9c9cf]">{r.purpose}</td>
                  <td className="py-3 pr-4 text-[#c9c9cf]">
                    {r.language} · {valueLabel(r.format)}
                  </td>
                  <td className="py-3 pr-4 text-[#c9c9cf]">{r.date}</td>
                  <td className="py-3 pr-4">
                    {r.status === "Готово" ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                        <CircleCheck className="size-3.5" />
                        {tr("common.value.1e0jmys")}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/20 bg-amber-400/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
                        <LoaderCircle className="size-3.5 animate-spin" />{tr("common.value.1b4bs2s")}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-6 text-right">
                    {r.status === "Готово" && r.format === "Электронный" && (
                      <button
                        type="button"
                        onClick={() => handleDownload(r)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blk-border px-3 py-1.5 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/40 hover:text-blk-accent"
                      >
                        <Download className="size-3.5" />
                        PDF
                      </button>
                    )}
                    {r.status === "Готово" && r.format === "Бумажный" && (
                      <span className="text-xs text-blk-muted">{tr("student.deanery_tab.kab_104")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {modalType && (
        <RequestModal
          key={modalType}
          initialType={modalType}
          onClose={closeModal}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
