"use client";

import { type CSSProperties, type ReactNode, useState } from "react";
import s from "./landing.module.css";

export type AccentOption = {
  id: string;
  label: string;
  accent: string;
  hover: string;
  deep: string;
  /** Свои сердцевина неона и свечение (бренд); нет — от accent в glass.css */
  neon?: string;
  glow?: string;
};

/**
 * Перекраска макета на лету. Производные --g-* считаются внутри [data-glass],
 * поэтому у сцены свой атрибут: страница и шапка остаются розовыми, а выбор
 * нигде не сохраняется.
 */
export function AccentDemo({
  label,
  options,
  intro,
  children,
}: {
  label: string;
  options: AccentOption[];
  /** Текст слева: заголовок раздела */
  intro: ReactNode;
  children: ReactNode;
}) {
  const [picked, setPicked] = useState(options[0]);
  return (
    <div className={s.brand}>
      <div>
        {intro}
        <div role="radiogroup" aria-label={label} className={s.accents}>
          {options.map((o) => (
            <label key={o.id} className={s.accent}>
              <input
                type="radio"
                name="landing-accent"
                className="sr-only"
                checked={o.id === picked.id}
                onChange={() => setPicked(o)}
              />
              <span
                aria-hidden
                className={s.accentDot}
                style={{ background: o.accent }}
              />
              {o.label}
            </label>
          ))}
        </div>
      </div>
      <div
        data-glass
        data-accent={picked.id}
        className={s.brandStage}
        style={
          {
            "--color-blk-accent": picked.accent,
            "--blk-accent-hover": picked.hover,
            "--blk-accent-deep": picked.deep,
            "--blk-accent-neon": picked.neon ?? "initial",
            "--blk-accent-glow": picked.glow ?? "initial",
          } as CSSProperties
        }
      >
        {children}
      </div>
    </div>
  );
}
