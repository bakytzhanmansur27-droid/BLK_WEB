"use client";

import {
  FileDown,
  FileText,
  ImagePlus,
  LoaderCircle,
  Plus,
  RotateCcw,
  Save,
  Stamp,
  Trash2,
  UserPen,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { download } from "@/components/teacher/report-export";
import { toastDataError } from "@/components/ui/data-error-toast";
import { InstitutionLogo } from "@/components/ui/institution-badge";
import {
  Field,
  fieldClass,
  primaryButtonClass,
  secondaryButtonClass,
} from "@/components/ui/modal";
import {
  certificatesApi,
  isSchemaPending,
  type CertificateTemplate,
} from "@/lib/certificates/client";
import {
  CERTIFICATE_ASSET_TYPE,
  CERTIFICATE_FIELDS,
  CERTIFICATE_TEMPLATE_MAX,
  CERTIFICATES_NOT_CONFIGURED,
  DEFAULT_CERTIFICATE_TEMPLATE,
  previewFields,
  renderCertificateText,
  templateError,
} from "@/lib/certificates/template";
import { formatShortDate } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";

type Draft = Omit<CertificateTemplate, "updatedAt">;

const EMPTY: Draft = {
  body: DEFAULT_CERTIFICATE_TEMPLATE,
  signerName: "",
  signerPosition: "",
  stampPath: null,
  signaturePath: null,
};

const draftOf = (t: CertificateTemplate | null): Draft =>
  t
    ? {
        body: t.body,
        signerName: t.signerName,
        signerPosition: t.signerPosition,
        stampPath: t.stampPath,
        signaturePath: t.signaturePath,
      }
    : EMPTY;

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

function Card({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-blk-border bg-blk-card">
      <div className="border-b border-blk-border px-6 py-4">
        <h2 className="flex items-center gap-2 text-base font-medium">
          <Icon className="size-4 text-blk-accent" />
          {title}
        </h2>
        <p className="mt-0.5 text-sm text-blk-muted">{description}</p>
      </div>
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}

/** Временная ссылка на печать / подпись (закрытый бакет). */
function useAssetUrl(path: string | null) {
  const [url, setUrl] = useState<{ path: string; url: string } | null>(null);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    certificatesApi
      .assetUrl(path)
      .then((u) => alive && setUrl({ path, url: u }))
      .catch(() => alive && setUrl(null));
    return () => {
      alive = false;
    };
  }, [path]);
  return path && url?.path === path ? url.url : null;
}

function AssetTile({
  label,
  hint,
  path,
  busy,
  onPick,
  onRemove,
}: {
  label: string;
  hint: string;
  path: string | null;
  busy: boolean;
  onPick: (file: File) => void;
  onRemove: () => void;
}) {
  const url = useAssetUrl(path);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-xs font-medium text-[#c9c9cf]">{label}</span>
      {/* Белая подложка — как бумага справки: видно прозрачность PNG */}
      <div className="flex h-36 items-center justify-center rounded-xl border border-blk-border bg-white p-3">
        {path ? (
          url ? (
            // eslint-disable-next-line @next/next/no-img-element -- временная ссылка Storage
            <img
              src={url}
              alt={label}
              className="max-h-full max-w-full object-contain"
            />
          ) : (
            <LoaderCircle className="size-5 animate-spin text-[#999]" />
          )
        ) : (
          <span className="text-sm text-[#777]">Не загружена</span>
        )}
      </div>
      <p className="text-xs text-blk-muted">{hint}</p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          disabled={busy}
          className={`${secondaryButtonClass} disabled:opacity-60`}
        >
          {busy ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <ImagePlus className="size-4 text-blk-accent" />
          )}
          {path ? "Заменить" : "Загрузить PNG"}
        </button>
        {path && (
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            className={`${secondaryButtonClass} disabled:opacity-60`}
          >
            <Trash2 className="size-4" />
            Убрать
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept={CERTIFICATE_ASSET_TYPE}
        aria-label={label}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onPick(file);
        }}
      />
    </div>
  );
}

/** Справка на бумаге — тот же порядок, что в PDF (lib/certificates/pdf.ts). */
function Paper({
  draft,
  text,
  number,
  date,
  institution,
  logoPath,
}: {
  draft: Draft;
  text: string;
  number: string;
  date: string;
  institution: string;
  logoPath: string | null;
}) {
  const stamp = useAssetUrl(draft.stampPath);
  const signature = useAssetUrl(draft.signaturePath);
  return (
    <div
      aria-label="Предпросмотр справки"
      className="mx-auto w-full max-w-[640px] rounded-sm bg-white px-8 py-9 font-[Arial,Helvetica,sans-serif] text-[13px] leading-relaxed text-[#111] shadow-[0_10px_40px_rgba(0,0,0,0.45)] sm:px-12"
    >
      <div className="flex items-center gap-3 border-b-2 border-[#111] pb-3">
        {logoPath && <InstitutionLogo path={logoPath} />}
        <b className="flex-1 text-[15px] leading-snug">{institution}</b>
        <span className="text-xs font-bold text-[#666]">Blvck.App</span>
      </div>
      <p className="mt-8 text-center text-xl font-bold tracking-[0.25em]">
        СПРАВКА
      </p>
      <p className="mt-1 text-center">
        № {number} от {date}
      </p>
      {text.split(/\n+/).map((p, i) => (
        <p key={i} className="mt-6 indent-7 text-justify">
          {p}
        </p>
      ))}
      <div className="relative mt-12 grid grid-cols-[1fr_auto_1fr] items-end gap-4">
        <span>{draft.signerPosition || "Должность подписанта"}</span>
        <span className="relative flex h-14 w-36 items-end justify-center border-b border-[#ccc]">
          {signature && (
            // eslint-disable-next-line @next/next/no-img-element -- временная ссылка Storage
            <img
              src={signature}
              alt=""
              className="max-h-14 max-w-36 object-contain"
            />
          )}
          {stamp && (
            // eslint-disable-next-line @next/next/no-img-element -- временная ссылка Storage
            <img
              src={stamp}
              alt=""
              className="absolute -top-6 -left-10 size-24 object-contain"
            />
          )}
        </span>
        <span className="text-right">
          {draft.signerName || "ФИО подписанта"}
        </span>
      </div>
      <div className="mt-12 flex items-center gap-4 border-t border-[#ccc] pt-4 text-xs text-[#555]">
        <span className="grid size-14 shrink-0 place-items-center border border-dashed border-[#bbb] text-[10px]">
          QR
        </span>
        <span>
          <b className="text-[#111]">Проверить подлинность:</b>
          <br />
          ссылка с кодом проверки — у каждой справки свой
        </span>
      </div>
    </div>
  );
}

export function CertificateTemplateSection() {
  const db = useDatabase();
  const [saved, setSaved] = useState<CertificateTemplate | null | undefined>(
    undefined,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [studentId, setStudentId] = useState("");
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [busyAsset, setBusyAsset] = useState<"stamp" | "signature" | null>(
    null,
  );
  const textRef = useRef<HTMLTextAreaElement>(null);
  // Загруженные, но не сохранённые файлы — удалить, если их заменили
  const uploaded = useRef(new Set<string>());

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let alive = true;
    certificatesApi
      .template()
      .then((t) => {
        if (!alive) return;
        setSaved(t);
        setDraft(draftOf(t));
      })
      .catch((e) => {
        if (!alive) return;
        setLoadError(
          isSchemaPending(e)
            ? (e as Error).message
            : "Не удалось загрузить шаблон справки",
        );
      });
    return () => {
      alive = false;
    };
  }, []);

  const students = useMemo(
    () =>
      db.students
        .filter((s) => s.status === "Активен" && !s.archivedAt)
        .sort((a, b) => a.name.localeCompare(b.name, "ru")),
    [db.students],
  );
  const previewId = studentId || students[0]?.id || "";
  const fields = previewFields(db, previewId);
  const bodyError = templateError(draft.body);
  const dirty = saved !== undefined && !same(draft, draftOf(saved));
  const configured = Boolean(saved);

  if (!isSupabaseConfigured)
    return (
      <Notice>
        Справки выдаются только при подключённой базе данных: в демо-режиме
        шаблон не сохраняется.
      </Notice>
    );
  if (loadError) return <Notice>{loadError}</Notice>;
  if (saved === undefined)
    return (
      <div className="flex items-center gap-2 py-10 text-sm text-blk-muted">
        <LoaderCircle className="size-4 animate-spin" />
        Загружаем шаблон…
      </div>
    );

  function patch(p: Partial<Draft>) {
    setDraft((d) => ({ ...d, ...p }));
  }

  function insertField(token: string) {
    const el = textRef.current;
    const value = `{${token}}`;
    if (!el) return patch({ body: draft.body + value });
    const start = el.selectionStart ?? draft.body.length;
    const end = el.selectionEnd ?? start;
    const body = draft.body.slice(0, start) + value + draft.body.slice(end);
    patch({ body });
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + value.length, start + value.length);
    });
  }

  async function pickAsset(kind: "stamp" | "signature", file: File) {
    setBusyAsset(kind);
    try {
      const path = await certificatesApi.uploadAsset(file);
      const key = kind === "stamp" ? "stampPath" : "signaturePath";
      const previous = draft[key];
      if (previous && uploaded.current.delete(previous))
        void certificatesApi.removeAsset(previous);
      uploaded.current.add(path);
      patch({ [key]: path });
    } catch (e) {
      toastDataError(e);
    } finally {
      setBusyAsset(null);
    }
  }

  function removeAsset(kind: "stamp" | "signature") {
    const key = kind === "stamp" ? "stampPath" : "signaturePath";
    const previous = draft[key];
    if (previous && uploaded.current.delete(previous))
      void certificatesApi.removeAsset(previous);
    patch({ [key]: null });
  }

  async function save() {
    if (bodyError) return;
    setSaving(true);
    try {
      await certificatesApi.saveTemplate(draft);
      // Прежние печать и подпись больше не нужны: выданные справки — уже в PDF
      for (const old of [saved?.stampPath, saved?.signaturePath])
        if (old && old !== draft.stampPath && old !== draft.signaturePath)
          void certificatesApi.removeAsset(old);
      uploaded.current.clear();
      const next = await certificatesApi.template();
      setSaved(next);
      setDraft(draftOf(next));
      toast.success(
        configured
          ? "Шаблон справки сохранён"
          : "Шаблон сохранён — студенты могут получать справки",
      );
    } catch (e) {
      toastDataError(e);
    } finally {
      setSaving(false);
    }
  }

  function cancel() {
    for (const path of uploaded.current) void certificatesApi.removeAsset(path);
    uploaded.current.clear();
    setDraft(draftOf(saved ?? null));
  }

  async function samplePdf() {
    if (!fields || bodyError) return;
    setPreviewing(true);
    try {
      const blob = await certificatesApi.preview(draft, fields);
      download(blob, "Образец_справки.pdf");
    } catch (e) {
      toastDataError(e);
    } finally {
      setPreviewing(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div
        className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3 text-sm ${
          configured
            ? "border-emerald-300/20 bg-emerald-300/5 text-emerald-300"
            : "border-amber-300/25 bg-amber-300/5 text-amber-300"
        }`}
      >
        <span>
          {configured
            ? `Справки настроены — студенты получают их в кабинете${
                saved?.updatedAt
                  ? ` · сохранено ${formatShortDate(saved.updatedAt)}`
                  : ""
              }`
            : `Шаблон ещё не сохранён — студенты видят «${CERTIFICATES_NOT_CONFIGURED}»`}
        </span>
      </div>

      <Card
        icon={FileText}
        title="Текст справки"
        description="Поля в фигурных скобках подставляются из данных студента на момент выдачи. ИИН в справку не выводится."
      >
        <div className="flex flex-wrap gap-1.5" aria-label="Вставить поле">
          {CERTIFICATE_FIELDS.map(({ token }) => (
            <button
              key={token}
              type="button"
              onClick={() => insertField(token)}
              className="flex items-center gap-1 rounded-full border border-blk-border bg-[#17171b] px-2.5 py-1 text-xs text-[#c9c9cf] transition-colors hover:border-blk-accent/50 hover:text-blk-text"
            >
              <Plus className="size-3 text-blk-accent" />
              {`{${token}}`}
            </button>
          ))}
        </div>
        <textarea
          ref={textRef}
          aria-label="Текст справки"
          value={draft.body}
          onChange={(e) => patch({ body: e.target.value })}
          rows={7}
          maxLength={CERTIFICATE_TEMPLATE_MAX + 200}
          className={`${fieldClass} mt-3 min-h-40 resize-y leading-relaxed`}
        />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className={bodyError ? "text-[#ff8fae]" : "text-blk-muted"}>
            {bodyError ?? "Пустая строка — новый абзац."}
          </span>
          <button
            type="button"
            onClick={() => patch({ body: DEFAULT_CERTIFICATE_TEMPLATE })}
            disabled={draft.body === DEFAULT_CERTIFICATE_TEMPLATE}
            className="flex items-center gap-1 text-blk-muted transition-colors hover:text-blk-text disabled:opacity-40"
          >
            <RotateCcw className="size-3.5" />
            Текст по умолчанию
          </button>
        </div>
      </Card>

      <Card
        icon={UserPen}
        title="Подписант"
        description="Под текстом справки: должность слева, ФИО справа"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ФИО">
            <input
              value={draft.signerName}
              onChange={(e) => patch({ signerName: e.target.value })}
              placeholder="Жумабаев А. К."
              maxLength={120}
              className={fieldClass}
            />
          </Field>
          <Field label="Должность">
            <input
              value={draft.signerPosition}
              onChange={(e) => patch({ signerPosition: e.target.value })}
              placeholder="Заместитель директора по учебной работе"
              maxLength={160}
              className={fieldClass}
            />
          </Field>
        </div>
      </Card>

      <Card
        icon={Stamp}
        title="Печать и подпись"
        description="PNG с прозрачным фоном, до 1 МБ. Хранятся закрыто — видит только администратор; в справку попадают при выдаче."
      >
        <div className="grid gap-6 sm:grid-cols-2">
          <AssetTile
            label="Печать"
            hint="Круглая печать учреждения, лучше 600×600 px"
            path={draft.stampPath}
            busy={busyAsset === "stamp"}
            onPick={(f) => void pickAsset("stamp", f)}
            onRemove={() => removeAsset("stamp")}
          />
          <AssetTile
            label="Подпись"
            hint="Подпись на прозрачном фоне, лучше 800×300 px"
            path={draft.signaturePath}
            busy={busyAsset === "signature"}
            onPick={(f) => void pickAsset("signature", f)}
            onRemove={() => removeAsset("signature")}
          />
        </div>
      </Card>

      <Card
        icon={FileDown}
        title="Предпросмотр"
        description="Как увидит справку студент — на его данных. Номер и код — образец; изменения видны до сохранения."
      >
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Студент для предпросмотра">
            <select
              value={previewId}
              onChange={(e) => setStudentId(e.target.value)}
              className={`${fieldClass} sm:w-80`}
            >
              {students.length === 0 && <option value="">Нет студентов</option>}
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.group}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            onClick={() => void samplePdf()}
            disabled={!fields || Boolean(bodyError) || previewing}
            className={`${secondaryButtonClass} disabled:opacity-50`}
          >
            {previewing ? (
              <LoaderCircle className="size-4 animate-spin" />
            ) : (
              <FileDown className="size-4 text-blk-accent" />
            )}
            Скачать PDF-образец
          </button>
        </div>
        {fields && (
          <div className="mt-6 overflow-hidden rounded-2xl bg-[#1f1f24] px-3 py-6 sm:px-6">
            <Paper
              draft={draft}
              text={renderCertificateText(draft.body, fields)}
              number={fields.number}
              date={fields.date}
              institution={fields.institution}
              logoPath={db.institution.logoPath}
            />
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={cancel}
          disabled={!dirty || saving}
          className={`${secondaryButtonClass} disabled:opacity-50`}
        >
          Отменить изменения
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={(!dirty && configured) || saving || Boolean(bodyError)}
          className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50`}
        >
          {saving ? (
            <LoaderCircle className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          Сохранить шаблон
        </button>
      </div>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-blk-border bg-blk-card px-6 py-5 text-sm text-blk-muted">
      {children}
    </div>
  );
}
