"use client";

import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { tr } from "@/lib/i18n";

/**
 * Шапка внутреннего экрана мобилки: «Назад», заголовок, справа — children.
 * Прозрачная, поверх общего фона (.g-header). Не sticky: в WebKit липкий
 * элемент — отдельный композитный слой, и заголовок выглядел мутным; к тому
 * же внутри <header> своей высоты ему было некуда прилипать.
 */
export function ScreenHeader({
  title,
  onBack,
  children,
}: {
  title: string;
  onBack?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="g-header relative z-30 flex items-center gap-3 px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label={tr("common.blink_entry.nazad")}
          className="g-surface g-pressable flex size-11 shrink-0 items-center justify-center rounded-full text-[#eceef5]"
        >
          <ChevronLeft className="size-5" />
        </button>
      )}
      <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight">
        {title}
      </h1>
      {children}
    </div>
  );
}
