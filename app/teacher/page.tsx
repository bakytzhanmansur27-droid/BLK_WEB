import type { Metadata } from "next";
import { TeacherDashboard } from "@/components/teacher/teacher-dashboard";

export const metadata: Metadata = {
  title: "Кабинет преподавателя",
};

export default function TeacherPage() {
  return (
    <div className="flex min-h-screen flex-1 bg-blk-bg text-blk-text">
      <TeacherDashboard />
    </div>
  );
}
