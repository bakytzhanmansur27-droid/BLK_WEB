import type { Metadata } from "next";
import type { ReactNode } from "react";
import { RoleGate } from "@/components/role-gate";
import { TEACHER_MANIFEST_PATH } from "@/lib/pwa";

export const metadata: Metadata = {
  // Свой манифест: ярлык «Домой» открывает мобилку преподавателя
  manifest: TEACHER_MANIFEST_PATH,
};

/** Мобильный кабинет преподавателя: с Supabase — только вошедшему преподавателю. */
export default function Layout({ children }: { children: ReactNode }) {
  return <RoleGate role="teacher">{children}</RoleGate>;
}
