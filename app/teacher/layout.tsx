import type { ReactNode } from "react";
import { RoleGate } from "@/components/role-gate";

/** Кабинет преподавателя: с Supabase — только вошедшему преподавателю. */
export default function Layout({ children }: { children: ReactNode }) {
  return <RoleGate role="teacher">{children}</RoleGate>;
}
