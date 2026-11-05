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
import { tr } from "@/lib/i18n";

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
      url: id ? undefined : tr("teacher.module_video_modal.vstavte_ssylku_na_video_youtube"),
      title: videoTitleError(title) ?? undefined,
    };
    setErrors(next);
    if (next.url || next.title) return;
    void submit(async () => {
      try {
        await api.addModuleVideo(target.id, { url, title });
        toast.success(tr("teacher.module_video_modal.video_dobavleno"), {
          description: `${title.trim()} · ${target.title}`,
        });
        onClose();
      } catch (err) {
        toastDataError(err, tr("teacher.module_video_modal.video_ne_dobavleno"));
      }
    });
  }

  return (
    <Modal title={tr("teacher.module_video_modal.video_youtube")} onClose={onClose} closeOnBackdrop={false}>
      <form onSubmit={save} noValidate>
        <div className="flex flex-col gap-4 px-6 py-5">
          <Field label={tr("teacher.module_video_modal.ssylka_na_video")} error={errors.url}>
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
          <Field label={tr("teacher.assignment_modal.nazvanie")} error={errors.title}>
            <input
              value={title}
              maxLength={VIDEO_TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value);
                setErrors({});
              }}
              placeholder={tr("teacher.module_video_modal.lekciya_3_sortirovki")}
              className={fieldClass}
            />
          </Field>
          {id && (
            <YoutubePlayer key={id} youtubeId={id} title={title || tr("teacher.module_video_modal.video")} />
          )}
          <p className="text-xs text-blk-muted">
            {tr("teacher.module_video_modal.tolko_youtube_studenty_smotryat_video")}
          </p>
        </div>
        <ModalActions
          submitLabel={tr("teacher.module_video_modal.dobavit_video")}
          onCancel={onClose}
          pending={pending}
        />
      </form>
    </Modal>
  );
}
