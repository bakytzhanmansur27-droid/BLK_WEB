"use client";

import { Building2 } from "lucide-react";
import { useState } from "react";
import { logoUrl } from "@/lib/data";
import { useDatabase } from "@/lib/data/provider";
import { SUPABASE_URL } from "@/lib/supabase/env";

const sizes = {
  sm: { box: "size-6", icon: "size-3.5", text: "text-[11px]" },
  md: { box: "size-8", icon: "size-4", text: "text-sm" },
};

/** Логотип учреждения или нейтральная иконка. */
export function InstitutionLogo({
  path,
  size = "md",
}: {
  path: string | null;
  size?: keyof typeof sizes;
}) {
  const url = logoUrl(path, SUPABASE_URL);
  const [broken, setBroken] = useState<string | null>(null);
  const s = sizes[size];
  if (url && broken !== url)
    return (
      // eslint-disable-next-line @next/next/no-img-element -- публичный Storage / data: URL
      <img
        src={url}
        alt=""
        onError={() => setBroken(url)}
        className={`${s.box} shrink-0 rounded-lg bg-white/5 object-contain`}
      />
    );
  return (
    <span
      className={`${s.box} flex shrink-0 items-center justify-center rounded-lg border border-blk-border bg-(--blk-surface) text-blk-accent`}
    >
      <Building2 className={s.icon} />
    </span>
  );
}

/**
 * Логотип и название учреждения рядом с «Blvck.App» (админка, кабинет
 * преподавателя, студенческий билет). Название не задано — ничего не рисуем.
 * short — короткое название (если есть), полное — в подсказке.
 */
export function InstitutionBadge({
  size = "md",
  short = false,
  className = "",
}: {
  size?: keyof typeof sizes;
  short?: boolean;
  className?: string;
}) {
  const { institution } = useDatabase();
  const name = institution.name;
  if (!name && !institution.logoPath) return null;
  const label =
    (short && institution.shortName) || name || institution.shortName;
  return (
    <div
      className={`flex min-w-0 items-center gap-2 ${className}`}
      title={name || undefined}
    >
      <InstitutionLogo path={institution.logoPath} size={size} />
      {label && (
        <span
          className={`${sizes[size].text} line-clamp-2 leading-tight font-medium text-[#d4d4da]`}
        >
          {label}
        </span>
      )}
    </div>
  );
}
