"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { toastDataError } from "@/components/ui/data-error-toast";
import {
  Field,
  fieldClass,
  Modal,
  ModalActions,
  usePendingSubmit,
} from "@/components/ui/modal";
import { YoutubePlayer } from "@/components/ui/youtube-player";
import {
  VIDEO_TITLE_MAX,
  videoTitleError,
  youtubeId,
  type Module,
} from "@/lib/data";
import { useDataApi } from "@/lib/data/provider";

/** «+ Видео YouTube»: ссылка и название, предпросмотр по нажатию. */
export function ModuleVideoModal({
  module: target,
  onClose,
}: {
  module: Module;
  onClose: () => void;
}) {
  const api = useDataApi();
  const [pending, submit] = usePendingSubmit();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [errors, setErrors] = useState<{ url?: string; title?: string }>({});
  const id = youtubeId(url);

  function save(e: FormEvent) {
    e.preventDefault();
    const next = {
      url: id ? undefined : "Вставьте ссылку на видео YouTube",
      title: videoTitleError(title) ?? undefined,
    };
    setErrors(next);
    if (next.url || next.title) return;
    void submit(async () => {
      try {
        await api.addModuleVideo(target.id, { url, title });
        toast.success("Видео добавлено", {
          description: `${title.trim()} · ${target.title}`,
        });
        onClose();
      } catch (err) {
        toastDataError(err, "Видео не добавлено");
      }
    });
  }

  return (
    <Modal title="Видео YouTube" onClose={onClose} closeOnBackdrop={false}>
      <form onSubmit={save} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <Field label="Ссылка на видео" error={errors.url}>
            <input
              autoFocus
              inputMode="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setErrors({});
              }}
              placeholder="https://youtu.be/…"
              className={fieldClass}
            />
          </Field>
          <Field label="Название" error={errors.title}>
            <input
              value={title}
              maxLength={VIDEO_TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrors({});
              }}
              placeholder="Лекция 3. Сортировки"
              className={fieldClass}
            />
          </Field>
          {id && (
            <YoutubePlayer key={id} youtubeId={id} title={title || "Видео"} />
          )}
          <p className="text-xs text-blk-muted">
            Только YouTube. Студенты смотрят видео без рекламных cookies
            (youtube-nocookie), плеер загружается по нажатию.
          </p>
        </div>
        <ModalActions
          submitLabel="Добавить видео"
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
