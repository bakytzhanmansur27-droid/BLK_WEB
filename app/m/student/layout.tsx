import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { RoleGate } from "@/components/role-gate";
import { MobileIntro } from "@/components/ui/mobile-intro";
import "@/app/glass.css";

/** Мобильный кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <MobileIntro />
      {/* «Жидкое стекло»: зона токенов app/glass.css */}
      <div data-glass className="contents">
        <Aurora />
        <RoleGate role="student">{children}</RoleGate>
      </div>
    </>
  );
}
