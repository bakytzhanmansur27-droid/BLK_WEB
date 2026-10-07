"use client";

import { CircleAlert, CircleCheck } from "lucide-react";
import type { CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { Toaster as Sonner } from "sonner";

export function Toaster() {
  // В мобильном приложении (/m/...) снизу закреплена навигация — поднимаем тосты над ней
  const isMobileApp = usePathname().startsWith("/m/");
  return (
    <Sonner
      theme="dark"
      position="bottom-right"
      mobileOffset={isMobileApp ? { bottom: 96 } : undefined}
      icons={{
        success: <CircleCheck className="size-[18px] text-blk-accent" />,
        error: <CircleAlert className="size-[18px] text-[#ff5c8a]" />,
      }}
      style={
        {
          "--normal-bg": "#131316",
          "--normal-border": "#222226",
          "--normal-text": "#f3f3f5",
          "--border-radius": "14px",
        } as CSSProperties
      }
      toastOptions={{
        classNames: {
          toast:
            "shadow-[0_8px_30px_-12px_color-mix(in_srgb,var(--color-blk-accent)_35%,transparent)]!",
          description: "text-blk-muted!",
        },
      }}
    />
  );
}
