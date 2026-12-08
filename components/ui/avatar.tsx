"use client";

import { useEffect, useState } from "react";
import { useDataApi, useDatabase } from "@/lib/data/provider";

const avatarGradients = [
  "from-[#f7e1e7] to-[#b98796]",
  "from-[#ececf0] to-[#8a8a93]",
  "from-[#c6e3f5] to-[#6f95b3]",
  "from-[#f5e3c6] to-[#b3936f]",
  "from-[#c6f5dc] to-[#6fb391]",
];

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function avatarGradient(seed: string) {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return avatarGradients[hash % avatarGradients.length];
}

/** Ссылка на фото студента (seed — id студента); null — фото нет. */
function useAvatarUrl(seed: string, photo?: string | null) {
  const db = useDatabase();
  const api = useDataApi();
  const path =
    photo !== undefined
      ? photo
      : (db.students.find((s) => s.id === seed)?.avatarPath ?? null);
  const [loaded, setLoaded] = useState<{ path: string; url: string } | null>(
    null,
  );

  useEffect(() => {
    if (!path) return;
    let active = true;
    api.getAvatarUrl(path).then(
      (url) => active && setLoaded({ path, url }),
      () => active && setLoaded(null),
    );
    return () => {
      active = false;
    };
  }, [api, path]);

  return path && loaded?.path === path ? loaded.url : null;
}

const sizeClass = {
  sm: "size-9 text-xs",
  /** Шапка Главной мобилки */
  md: "size-[52px] text-[19px]",
  /** Шапка веб-кабинета студента */
  web: "size-[60px] text-[22px]",
  lg: "size-20 text-2xl",
};

/**
 * Круглый аватар: фото студента, если он его загрузил, иначе инициалы
 * (цвет стабилен для одного seed).
 */
export function Avatar({
  seed,
  name,
  size = "sm",
  photo,
  glass = false,
}: {
  seed: string;
  name: string;
  size?: keyof typeof sizeClass;
  /** Путь к фото, если он известен вызывающему (своё фото преподавателя); null — инициалы */
  photo?: string | null;
  /** Инициалы на стекле (кабинет студента), а не на цветном градиенте */
  glass?: boolean;
}) {
  const url = useAvatarUrl(seed, photo);
  const [broken, setBroken] = useState<string | null>(null);

  if (url && broken !== url)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- временная ссылка Storage / data: URL
      <img
        src={url}
        alt=""
        onError={() => setBroken(url)}
        className={`${sizeClass[size]} shrink-0 rounded-full object-cover`}
      />
    );
  return (
    <div
      className={`flex ${sizeClass[size]} shrink-0 items-center justify-center rounded-full font-semibold ${glass ? "g-surface text-[#eceef5]" : `bg-linear-to-br text-(--blk-on-accent) ${avatarGradient(seed)}`}`}
    >
      {initials(name)}
    </div>
  );
}
