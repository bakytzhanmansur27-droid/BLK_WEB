import type { ReactNode } from "react";
import { RoleGate } from "@/components/role-gate";
import { Sidebar } from "@/components/sidebar";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-1 bg-blk-bg text-blk-text">
      <Sidebar />
      <RoleGate role="admin">{children}</RoleGate>
    </div>
  );
}
