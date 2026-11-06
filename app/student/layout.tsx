import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { RoleGate } from "@/components/role-gate";
import { AppIntro } from "@/components/ui/app-intro";
import "@/app/glass.css";

/** Кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    // «Жидкое стекло»: зона токенов app/glass.css
    <div data-glass className="contents">
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <AppIntro />
      <Aurora />
      <RoleGate role="student">{children}</RoleGate>
    </div>
  );
}
