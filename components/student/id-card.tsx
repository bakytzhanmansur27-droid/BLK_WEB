"use client";

import dynamic from "next/dynamic";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { InstitutionBadge } from "@/components/ui/institution-badge";
import { FEATURES } from "@/lib/features";
import { STUDENT_CARD_VALID_UNTIL, useCurrentStudent } from "./data";
import { tr } from "@/lib/i18n";

/**
 * QR билета — по требованию: qrcode.react не входит в JS первого экрана
 * (билет — в шапке веб-кабинета и в Профиле мобилки). Место под QR
 * зарезервировано размером контейнера — без сдвига вёрстки.
 */
const QRCodeSVG = dynamic(
  () => import("qrcode.react").then((m) => m.QRCodeSVG),
  { ssr: false },
);

export function IdCard({
  large = false,
  fill = false,
}: {
  large?: boolean;
  /** Высота родителя: билет в шапке веб-кабинета */
  fill?: boolean;
}) {
  const { student } = useCurrentStudent();
  const qr = large ? 168 : 60;
  return (
    <div
      className={`relative isolate transform-gpu overflow-hidden rounded-2xl border border-blk-border bg-blk-card ${
        large ? "p-6" : "p-3.5"
      } ${fill ? "flex h-full min-h-[104px] flex-col justify-between rounded-[1.75rem] px-[22px] py-[18px]" : ""}`}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[radial-gradient(circle_at_top_right,color-mix(in_srgb,var(--color-blk-accent)_16%,transparent),transparent_55%)]"
      />
      {/* Шапка — на всю ширину билета, а не в колонке рядом с QR: там ей
          не хватает места и учреждение наезжает на «Student ID» */}
      <div
        className={`relative flex items-center justify-between gap-3 ${large ? "mb-4" : "mb-2"}`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <BlkLockup
            size={large ? 28 : 22}
            className={`shrink-0 ${large ? "gap-2" : "gap-1.5"}`}
          >
            <BlkLogo className={large ? "text-base" : "text-sm"} />
          </BlkLockup>
          <InstitutionBadge
            size="sm"
            short
            className="overflow-hidden border-l border-blk-border pl-2.5"
          />
        </div>
        {/* large — билет в мобилке: текст не меньше 14px */}
        <span
          className={`shrink-0 text-blk-muted uppercase ${large ? "text-sm" : "text-[10px] tracking-wider"}`}
        >
          Student ID
        </span>
      </div>
      <div className="relative flex items-center gap-3.5">
        <div className="min-w-0 flex-1">
          <div
            className={`font-medium ${large ? "line-clamp-2 text-lg leading-snug wrap-break-word" : "truncate text-sm"}`}
          >
            {student.name}
          </div>
          <div
            data-selectable
            className={`font-mono text-blk-accent ${large ? "text-sm" : "text-[11px]"}`}
          >
            {student.id}
          </div>
          {/* Срок и QR — до пилота скрыты (FEATURES.studentIdQr): турникетов и
              сканеров, читающих QR билета, пока нет */}
          {FEATURES.studentIdQr && (
            <div
              className={`mt-1 text-blk-muted ${large ? "text-sm" : "text-[10px]"}`}
            >
              {tr("student.id_card.deystvitelen_do", { STUDENT_CARD_VALID_UNTIL })}
            </div>
          )}
        </div>
        {FEATURES.studentIdQr && (
          <div
            className="rounded-lg bg-white p-1.5"
            style={{ width: qr + 12, height: qr + 12 }}
          >
            <QRCodeSVG
              value={`BLK-ID:${student.id}:${student.group}`}
              size={qr}
              bgColor="#ffffff"
              fgColor="#0a0a0c"
              level="M"
            />
          </div>
        )}
      </div>
    </div>
  );
}
