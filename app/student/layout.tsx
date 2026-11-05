import type { ReactNode } from "react";
import { Aurora } from "@/components/glass/glass";
import { RoleGate } from "@/components/role-gate";
import "@/app/glass.css";

/** Кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    // «Жидкое стекло»: зона токенов app/glass.css
    <div data-glass className="contents">
      <Aurora />
      <RoleGate role="student">{children}</RoleGate>
    </div>
  );
}
