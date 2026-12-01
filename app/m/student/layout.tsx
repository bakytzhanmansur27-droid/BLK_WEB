import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { StudentBackground } from "@/components/glass/student-background";
import { RoleGate } from "@/components/role-gate";
import { AppIntro } from "@/components/ui/app-intro";
import "@/app/glass.css";

/** Мобильный кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <AppIntro />
      {/* «Жидкое стекло»: зона токенов app/glass.css */}
      <div data-glass data-student className="contents">
        <Aurora />
        {/* Фон из Настроек → «Фоны»; по умолчанию его нет */}
        <StudentBackground />
        <RoleGate role="student">{children}</RoleGate>
      </div>
    </>
  );
}
