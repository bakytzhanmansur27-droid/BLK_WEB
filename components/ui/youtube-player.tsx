"use client";

import { Play } from "lucide-react";
import { useState } from "react";
import { youtubeEmbedUrl, youtubeThumbnail } from "@/lib/data/modules";
import { tr } from "@/lib/i18n";

/**
 * Видео YouTube в модуле: сначала только превью (картинка с i.ytimg.com, без
 * cookies и скриптов YouTube), iframe youtube-nocookie — по нажатию.
 */
export function YoutubePlayer({
  youtubeId,
  title,
  label,
}: {
  youtubeId: string;
  title: string;
  /** Подпись кнопки: на лендинге словаря в браузере нет */
  label?: string;
}) {
  const [playing, setPlaying] = useState(false);
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-black">
      {playing ? (
        <iframe
          src={youtubeEmbedUrl(youtubeId)}
          title={title}
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 size-full border-0"
        />
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label={label ?? tr("common.youtube_player.smotret_video", { title })}
          className="group absolute inset-0 size-full"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- внешнее превью, без оптимизатора Next */}
          <img
            src={youtubeThumbnail(youtubeId)}
            alt=""
            loading="lazy"
            decoding="async"
            className="size-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
          />
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-black/70 text-white transition-transform group-hover:scale-105 group-active:scale-95">
              <Play className="ml-0.5 size-6 fill-current" />
            </span>
          </span>
        </button>
      )}
    </div>
  );
}
