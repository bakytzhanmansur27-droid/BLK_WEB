"use client";

import { useEffect, useRef, useState } from "react";
import s from "./landing.module.css";

/**
 * Фото основателя — public/founder.jpg. Файла нет — остаётся монограмма
 * (она лежит под фото всегда, поэтому без мигания). Ошибка загрузки могла
 * случиться до гидратации — проверяем и `complete`.
 */
export function FounderPhoto({
  monogram,
  name,
}: {
  monogram: string;
  name: string;
}) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const img = ref.current;
    if (img?.complete && img.naturalWidth === 0) setFailed(true);
  }, []);

  return (
    <div className={s.founderPhoto}>
      <span aria-hidden className={s.founderMonogram}>
        {monogram}
      </span>
      {!failed && (
        // eslint-disable-next-line @next/next/no-img-element -- один статичный файл, оптимизатор не нужен
        <img
          ref={ref}
          src="/founder.jpg"
          alt={name}
          width={960}
          height={1161}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
