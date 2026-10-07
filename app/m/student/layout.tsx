import type { ReactNode } from "react";
import { RoleGate } from "@/components/role-gate";
import { MobileIntro } from "@/components/ui/mobile-intro";

/** Мобильный кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <MobileIntro />
      <RoleGate role="student">{children}</RoleGate>
    </>
  );
}
