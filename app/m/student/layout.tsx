import type { ReactNode } from "react";
import { RoleGate } from "@/components/role-gate";

/** Мобильный кабинет студента: с Supabase — только вошедшему студенту. */
export default function Layout({ children }: { children: ReactNode }) {
  return <RoleGate role="student">{children}</RoleGate>;
}
