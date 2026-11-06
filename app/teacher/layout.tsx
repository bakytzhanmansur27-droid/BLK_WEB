import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { RoleGate } from "@/components/role-gate";
import { AppIntro } from "@/components/ui/app-intro";
import "@/app/glass.css";

/** Кабинет преподавателя: с Supabase — только вошедшему преподавателю. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <div data-glass className="contents">
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <AppIntro />
      <Aurora />
      <RoleGate role="teacher">{children}</RoleGate>
    </div>
  );
}
