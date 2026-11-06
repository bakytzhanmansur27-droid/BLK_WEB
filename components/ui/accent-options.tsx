"use client";

import { Check } from "lucide-react";
import { ACCENT_IDS, ACCENTS, type AccentId } from "@/lib/data";
import { valueLabel } from "@/lib/i18n/values";

function Option({
  label,
  color,
  active,
  onClick,
}: {
  label: string;
  color: string;
  active: boolean;
  onClick: () => void;
}) {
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
        style={{ background: color }}
      >
        {active && <Check className="size-3 text-[#1a1014]" />}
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
          label={inherit.label}
          color={ACCENTS[inherit.accent].accent}
          active={value === null}
          onClick={() => onChange(null)}
        />
      )}
      {ACCENT_IDS.map((id) => (
        <Option
          key={id}
          label={valueLabel(ACCENTS[id].label)}
          color={ACCENTS[id].accent}
          active={value === id}
          onClick={() => onChange(id)}
        />
      ))}
    </div>
  );
}
