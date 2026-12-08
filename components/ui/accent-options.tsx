"use client";

import { Check } from "lucide-react";
import {
  ACCENT_IDS,
  ACCENTS,
  accentFill,
  accentOn,
  type AccentId,
} from "@/lib/data";
import { valueLabel } from "@/lib/i18n/values";

function Option({
  id,
  label,
  active,
  onClick,
}: {
  id: AccentId;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  const fill = accentFill(id);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition-colors ${
        active
          ? "border-blk-text/40 bg-(--blk-surface-2) text-blk-text"
          : "border-blk-border bg-(--blk-surface) text-[#c9c9cf] hover:border-(--blk-border-strong)"
      }`}
    >
      <span
        className="flex size-5 items-center justify-center rounded-full"
        style={{
          background: fill,
          // Чёрный и Белый на тёмном фоне — с серебристой обводкой
          boxShadow:
            fill !== ACCENTS[id].accent || id === "white"
              ? "inset 0 0 0 1.5px rgba(201, 202, 209, 0.75)"
              : undefined,
        }}
      >
        {active && <Check className="size-3" style={{ color: accentOn(id) }} />}
      </span>
      {label}
    </button>
  );
}

/**
 * Выбор пресета акцента: настройки учреждения и личный акцент. inherit — пункт
 * «как в учреждении» (value = null), только у личного.
 */
export function AccentOptions({
  label,
  value,
  onChange,
  inherit,
}: {
  label: string;
  value: AccentId | null;
  onChange: (id: AccentId | null) => void;
  inherit?: { label: string; accent: AccentId };
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {inherit && (
        <Option
          id={inherit.accent}
          label={inherit.label}
          active={value === null}
          onClick={() => onChange(null)}
        />
      )}
      {ACCENT_IDS.map((id) => (
        <Option
          key={id}
          id={id}
          label={valueLabel(ACCENTS[id].label)}
          active={value === id}
          onClick={() => onChange(id)}
        />
      ))}
    </div>
  );
}
