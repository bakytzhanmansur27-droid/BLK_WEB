"use client";

import {
  Camera,
  FileText,
  ImageIcon,
  LoaderCircle,
  Paperclip,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { toast } from "sonner";
import {
  BLINK_ATTACH_MAX,
  BLINK_ATTACH_MAX_MB,
  BLINK_FILE_ACCEPT,
  isImageMime,
  type BlinkAttachment,
  type BlinkAttachmentMime,
} from "@/lib/blink/attachments";
import {
  AttachError,
  attachmentExt,
  attachmentUrl,
  prepareAttachment,
  removeAttachments,
  uploadAttachment,
} from "@/lib/blink/attachments-client";
import { Modal } from "@/components/ui/modal";
import { intlLocale, tr } from "@/lib/i18n";

/**
 * Вложения в чате Blink: скрепка с меню (фото, камера, файл), превью над
 * полем ввода (загрузка — сразу после выбора, с прогрессом), вложения в
 * сообщении студента и просмотр фото на весь экран. Логика файлов —
 * lib/blink/attachments-client.ts.
 */

export type AttachOwner = { uid: string; institutionId: string };

/** Файл над полем ввода: грузится или уже в Storage. */
export type DraftAttachment = {
  key: string;
  name: string;
  size: number;
  mime: BlinkAttachmentMime | null;
  /** object URL миниатюры фото */
  preview: string | null;
  progress: number;
  uploaded: BlinkAttachment | null;
  abort: AbortController;
};

export function fileSizeLabel(bytes: number) {
  const n = new Intl.NumberFormat(intlLocale(), { maximumFractionDigits: 1 });
  const mb = bytes / (1024 * 1024);
  return mb >= 1
    ? tr("common.blink_attach.size_mb", { value: n.format(mb) })
    : tr("common.blink_attach.size_kb", {
        value: n.format(Math.max(1, Math.round(bytes / 1024))),
      });
}

/**
 * Файлы над полем ввода. previews — миниатюры отправленных фото по пути в
 * Storage: в истории они показываются сразу, без запроса ссылки.
 */
export function useDraftAttachments(owner: AttachOwner | null) {
  const [drafts, setDrafts] = useState<DraftAttachment[]>([]);
  // Один и тот же Map на всё время экрана (пополняется после загрузки)
  const [previews] = useState(() => new Map<string, string>());
  // Сколько файлов над полем — меняется только в обработчиках
  const count = useRef(0);

  const patch = (key: string, change: Partial<DraftAttachment>) =>
    setDrafts((list) =>
      list.map((d) => (d.key === key ? { ...d, ...change } : d)),
    );
  const drop = (key: string) => {
    count.current = Math.max(0, count.current - 1);
    setDrafts((list) => list.filter((d) => d.key !== key));
  };

  const add = useCallback(
    (files: File[]) => {
      if (!owner || !files.length) return;
      const free = BLINK_ATTACH_MAX - count.current;
      if (files.length > free)
        toast.error(
          tr("common.blink_attach.too_many", { max: BLINK_ATTACH_MAX }),
        );
      for (const file of files.slice(0, Math.max(0, free))) {
        const key = crypto.randomUUID();
        const abort = new AbortController();
        count.current++;
        setDrafts((list) => [
          ...list,
          {
            key,
            name: file.name,
            size: file.size,
            mime: null,
            preview: null,
            progress: 0,
            uploaded: null,
            abort,
          },
        ]);
        void (async () => {
          try {
            const prepared = await prepareAttachment(file);
            const preview = isImageMime(prepared.mime)
              ? URL.createObjectURL(prepared.blob)
              : null;
            patch(key, {
              name: prepared.name,
              size: prepared.blob.size,
              mime: prepared.mime,
              preview,
            });
            const uploaded = await uploadAttachment(
              owner,
              prepared,
              (progress) => patch(key, { progress }),
              abort.signal,
            );
            if (abort.signal.aborted) {
              void removeAttachments([uploaded.path]);
              return;
            }
            if (preview) previews.set(uploaded.path, preview);
            patch(key, { uploaded, progress: 100 });
          } catch (e) {
            drop(key);
            if (abort.signal.aborted) return;
            toast.error(
              e instanceof AttachError
                ? e.message
                : tr("common.blink_attach.upload_failed"),
            );
          }
        })();
      }
    },
    [owner, previews],
  );

  const remove = useCallback(
    (draft: DraftAttachment) => {
      draft.abort.abort();
      count.current = Math.max(0, count.current - 1);
      setDrafts((list) => list.filter((d) => d.key !== draft.key));
      if (draft.uploaded) {
        previews.delete(draft.uploaded.path);
        void removeAttachments([draft.uploaded.path]);
      }
      if (draft.preview) URL.revokeObjectURL(draft.preview);
    },
    [previews],
  );

  /** Готовые файлы — в сообщение; поле очищается (миниатюры остаются в previews). */
  const take = useCallback((): BlinkAttachment[] => {
    const ready = drafts.flatMap((d) => (d.uploaded ? [d.uploaded] : []));
    count.current = 0;
    setDrafts([]);
    return ready;
  }, [drafts]);

  // Ушли с экрана — миниатюры больше не нужны
  useEffect(() => {
    return () => {
      for (const url of previews.values()) URL.revokeObjectURL(url);
    };
  }, [previews]);

  return {
    drafts,
    add,
    remove,
    take,
    previews,
    uploading: drafts.some((d) => !d.uploaded),
    full: drafts.length >= BLINK_ATTACH_MAX,
  };
}

const menuItemClass =
  "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-blk-text active:bg-(--blk-surface) hover:bg-(--blk-surface)";

/**
 * Затемнение под меню скрепки — на весь экран, нажатие закрывает меню.
 * Экран чата кладёт его между шапкой и полем ввода (поле с меню — выше).
 * Закрытие — по click, не по pointerdown: тап, закрывший меню, не
 * долетает до кнопки под затемнением.
 */
export function AttachScrim({ onClose }: { onClose: () => void }) {
  return (
    <div
      aria-hidden
      data-blink-scrim
      onClick={onClose}
      className="fixed inset-0 z-30 bg-black/55 motion-safe:animate-[blk-fade-in_0.15s_ease-out]"
    />
  );
}

/** Скрепка слева в поле ввода: меню «Фото» / «Камера» / «Файл». */
export function AttachButton({
  onFiles,
  disabled,
  open,
  onOpenChange,
}: {
  onFiles: (files: File[]) => void;
  disabled: boolean;
  /** Меню открыто — состояние у экрана: под меню он рисует AttachScrim */
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const setOpen = onOpenChange;
  const root = useRef<HTMLDivElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const file = useRef<HTMLInputElement>(null);
  // Камера — на телефоне (съёмка сразу); с мышью capture не работает
  const [coarse] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches,
  );

  // Esc закрывает; нажатие мимо меню — на затемнение (AttachScrim)
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, setOpen]);

  const pick = (input: HTMLInputElement | null) => {
    setOpen(false);
    input?.click();
  };
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    onFiles(files);
  };

  return (
    <div ref={root} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        disabled={disabled}
        aria-label={tr("common.blink_attach.attach")}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex size-11 items-center justify-center rounded-full text-blk-muted transition-colors active:bg-white/5 active:text-blk-accent disabled:opacity-40 aria-expanded:text-blk-accent"
      >
        <Paperclip className="size-5" />
      </button>
      {open && (
        <div
          role="menu"
          className="g-popover absolute bottom-full left-0 z-40 mb-2 w-60 rounded-2xl border border-blk-border bg-blk-card p-1.5 shadow-[0_12px_40px_rgba(0,0,0,0.5)] motion-safe:animate-[blk-fade-in_0.15s_ease-out]"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => pick(photo.current)}
            className={menuItemClass}
          >
            <ImageIcon className="size-5 text-blk-accent" />
            {tr("common.blink_attach.photo")}
          </button>
          {coarse && (
            <button
              type="button"
              role="menuitem"
              onClick={() => pick(camera.current)}
              className={menuItemClass}
            >
              <Camera className="size-5 text-blk-accent" />
              {tr("common.blink_attach.camera")}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => pick(file.current)}
            className={menuItemClass}
          >
            <FileText className="size-5 text-blk-accent" />
            {tr("common.blink_attach.file")}
          </button>
          <p className="px-3 pt-1 pb-1.5 text-xs text-blk-muted">
            {tr("common.blink_attach.formats", { max: BLINK_ATTACH_MAX_MB })}
          </p>
        </div>
      )}
      {/* Поля выбора — вне кнопок меню: клик по ним не всплывает в меню */}
      <input
        ref={photo}
        type="file"
        accept="image/*"
        multiple
        hidden
        data-blink-input="photo"
        onChange={onChange}
      />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        data-blink-input="camera"
        onChange={onChange}
      />
      <input
        ref={file}
        type="file"
        accept={BLINK_FILE_ACCEPT}
        multiple
        hidden
        data-blink-input="file"
        onChange={onChange}
      />
    </div>
  );
}

/** Значок вида файла: расширение на плашке. */
function FileBadge({ mime }: { mime: BlinkAttachmentMime | null }) {
  return (
    <span className="flex size-10 shrink-0 flex-col items-center justify-center rounded-lg bg-blk-accent/15 text-blk-accent">
      <FileText className="size-4" aria-hidden />
      {mime && (
        <span className="text-[10px] leading-none font-semibold">
          {attachmentExt(mime)}
        </span>
      )}
    </span>
  );
}

/** Превью внутри поля ввода (над текстом): миниатюра фото или плашка файла, крестик, прогресс. */
export function DraftStrip({
  drafts,
  onRemove,
}: {
  drafts: DraftAttachment[];
  onRemove: (d: DraftAttachment) => void;
}) {
  if (!drafts.length) return null;
  return (
    <ul
      data-no-swipe
      data-blink-drafts
      className="flex gap-2 overflow-x-auto px-1.5 pt-2.5 pb-1 [scrollbar-width:none] after:w-2 after:shrink-0 after:content-[''] [&::-webkit-scrollbar]:hidden"
    >
      {drafts.map((d) => {
        const loading = !d.uploaded;
        const status = loading
          ? tr("common.blink_attach.uploading", {
              percent: Math.round(d.progress),
            })
          : null;
        return (
          <li
            key={d.key}
            className="relative shrink-0"
            aria-busy={loading || undefined}
          >
            {d.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={d.preview}
                alt={d.name}
                className="size-16 rounded-xl border border-blk-border object-cover"
              />
            ) : (
              <div className="flex h-16 w-44 items-center gap-2.5 rounded-xl border border-blk-border bg-(--blk-surface) py-2 pr-8 pl-2.5">
                <FileBadge mime={d.mime} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-blk-text">
                    {d.name}
                  </span>
                  <span className="block truncate text-sm text-blk-muted">
                    {status ?? fileSizeLabel(d.size)}
                  </span>
                </span>
              </div>
            )}
            {loading && (
              <span
                role="status"
                aria-label={status ?? undefined}
                className={`pointer-events-none absolute flex items-center justify-center ${
                  d.preview
                    ? "inset-0 rounded-xl bg-black/55"
                    : "top-1/2 right-9 -translate-y-1/2"
                }`}
              >
                <LoaderCircle className="size-5 animate-spin text-blk-accent" />
              </span>
            )}
            <button
              type="button"
              onClick={() => onRemove(d)}
              aria-label={tr("common.blink_attach.remove", { name: d.name })}
              className="absolute -top-1.5 -right-1.5 flex size-7 items-center justify-center rounded-full border border-blk-border bg-blk-bg text-blk-text shadow-md active:scale-95"
            >
              <X className="size-3.5" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Фото в сообщении: миниатюра по временной ссылке (или локальной, если только что отправлено). */
function AttachmentPhoto({
  file,
  local,
  onOpen,
}: {
  file: BlinkAttachment;
  local?: string;
  onOpen: (src: string, name: string) => void;
}) {
  const [src, setSrc] = useState<string | null>(local ?? null);
  const [gone, setGone] = useState(false);
  const retried = useRef(false);

  useEffect(() => {
    if (local) return;
    let alive = true;
    void attachmentUrl(file.path).then((url) => {
      if (!alive) return;
      if (url) setSrc(url);
      else setGone(true);
    });
    return () => {
      alive = false;
    };
  }, [file.path, local]);

  if (gone)
    return (
      <span className="flex size-28 items-center justify-center rounded-2xl border border-blk-border bg-(--blk-surface) p-2 text-center text-sm text-blk-muted">
        {tr("common.blink_attach.unavailable")}
      </span>
    );
  return (
    <button
      type="button"
      onClick={() => src && onOpen(src, file.name)}
      aria-label={tr("common.blink_attach.open_photo", { name: file.name })}
      className="block size-28 overflow-hidden rounded-2xl border border-blk-border bg-(--blk-surface) active:opacity-80"
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt={file.name}
          className="size-full object-cover"
          onError={() => {
            // Ссылка истекла — один раз за новой
            if (retried.current || local) return setGone(true);
            retried.current = true;
            void attachmentUrl(file.path).then((url) =>
              url ? setSrc(`${url}`) : setGone(true),
            );
          }}
        />
      ) : (
        <span className="block size-full animate-pulse bg-blk-card" />
      )}
    </button>
  );
}

/** Файл в сообщении: плашка с именем и размером; нажатие — открыть по временной ссылке. */
function AttachmentFile({ file }: { file: BlinkAttachment }) {
  const [busy, setBusy] = useState(false);
  async function open() {
    setBusy(true);
    const url = await attachmentUrl(file.path, file.name);
    setBusy(false);
    if (!url) return toast.error(tr("common.blink_attach.unavailable"));
    const a = document.createElement("a");
    a.href = url;
    a.rel = "noopener";
    a.target = "_blank";
    a.click();
  }
  return (
    <button
      type="button"
      onClick={() => void open()}
      aria-label={tr("common.blink_attach.open_file", { name: file.name })}
      className="flex w-60 max-w-full items-center gap-2.5 rounded-2xl border border-blk-border bg-blk-card px-2.5 py-2 text-left active:opacity-80"
    >
      <FileBadge mime={file.mime} />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-blk-text">
          {file.name}
        </span>
        <span className="block truncate text-sm text-blk-muted">
          {fileSizeLabel(file.size)}
        </span>
      </span>
      {busy && (
        <LoaderCircle className="size-4 shrink-0 animate-spin text-blk-accent" />
      )}
    </button>
  );
}

/** Вложения сообщения студента: фото миниатюрами, файлы — плашками. */
export function MessageAttachments({
  files,
  previews,
  onOpenPhoto,
}: {
  files: BlinkAttachment[];
  previews: Map<string, string>;
  onOpenPhoto: (src: string, name: string) => void;
}) {
  const photos = files.filter((f) => isImageMime(f.mime));
  const docs = files.filter((f) => !isImageMime(f.mime));
  return (
    <div className="flex flex-col items-end gap-1.5" data-blink-attachments>
      {photos.length > 0 && (
        <div className="flex flex-wrap justify-end gap-1.5">
          {photos.map((f) => (
            <AttachmentPhoto
              key={f.path}
              file={f}
              local={previews.get(f.path)}
              onOpen={onOpenPhoto}
            />
          ))}
        </div>
      )}
      {docs.map((f) => (
        <AttachmentFile key={f.path} file={f} />
      ))}
    </div>
  );
}

/** Фото на весь экран. */
export function PhotoViewer({
  photo,
  onClose,
}: {
  photo: { src: string; name: string };
  onClose: () => void;
}) {
  return (
    <Modal title={photo.name} size="full" onClose={onClose}>
      <div className="flex min-h-[75dvh] items-center justify-center p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={photo.src}
          alt={photo.name}
          className="max-h-[85dvh] max-w-full rounded-xl object-contain"
        />
      </div>
    </Modal>
  );
}
