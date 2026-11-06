import type { ReactNode } from "react";
import { IdleTimeout } from "@/components/auth/idle-timeout";
import { Aurora } from "@/components/glass/glass";
import { RoleGate } from "@/components/role-gate";
import { AppIntro } from "@/components/ui/app-intro";
import { Sidebar } from "@/components/sidebar";
import "@/app/glass.css";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div data-glass className="flex min-h-screen flex-1 text-blk-text">
      {/* Холодный старт: «Blvck.App» поверх загрузки */}
      <AppIntro />
      <Aurora />
      {/* Сайдбар — только вошедшему админу: без входа proxy уже увёл на /login */}
      <RoleGate role="admin" shell={<Sidebar />}>
        {children}
        {/* 30 минут без действий — выход (админ видит все данные учреждения) */}
        <IdleTimeout />
      </RoleGate>
    </div>
  );
}
