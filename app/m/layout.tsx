import type { Viewport } from "next";
import type { ReactNode } from "react";
import { StaticCache } from "@/components/student-mobile/static-cache";
import { ZoomLock } from "@/components/student-mobile/zoom-lock";

/**
 * Мобилка (/m/*) ведёт себя как приложение: без зума двумя пальцами и
 * двойным тапом. Только здесь — в админке и кабинетах зум остаётся.
 */
export const viewport: Viewport = {
  themeColor: "#0a0a0c",
  viewportFit: "cover",
  maximumScale: 1,
  userScalable: false,
};

export default function MobileLayout({ children }: { children: ReactNode }) {
  return (
    // data-blk-mobile: по нему globals.css ставит touch-action и шрифт ≥ 14px
    <div data-blk-mobile className="contents">
      <ZoomLock />
      <StaticCache />
      {children}
    </div>
  );
}
