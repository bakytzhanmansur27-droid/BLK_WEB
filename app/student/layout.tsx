import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { StudentBackground } from "@/components/glass/student-background";
import { RoleGate } from "@/components/role-gate";
import { AppIntro } from "@/components/ui/app-intro";
import "@/app/glass.css";

/** Кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    // «Жидкое стекло»: зона токенов app/glass.css
    <div data-glass data-student className="contents">
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <AppIntro />
      <Aurora />
      {/* Фон из Настроек → «Фоны»; по умолчанию его нет */}
      <StudentBackground />
      <RoleGate role="student">{children}</RoleGate>
    </div>
  );
}
