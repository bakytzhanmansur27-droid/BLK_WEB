import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { RoleGate } from "@/components/role-gate";
import { AppIntro } from "@/components/ui/app-intro";
import { TEACHER_MANIFEST_PATH } from "@/lib/pwa";
import "@/app/glass.css";

export const metadata: Metadata = {
  // Свой манифест: ярлык «Домой» открывает мобилку преподавателя
  manifest: TEACHER_MANIFEST_PATH,
};

/** Мобильный кабинет преподавателя: с Supabase — только вошедшему преподавателю. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <AppIntro />
      <div data-glass className="contents">
        <Aurora />
        <RoleGate role="teacher">{children}</RoleGate>
      </div>
    </>
  );
}
