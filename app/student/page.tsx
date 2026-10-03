import type { Metadata } from "next";
import { StudentPortal } from "@/components/student/student-portal";

export const metadata: Metadata = {
  title: "Кабинет студента",
};

export default function StudentPage() {
  return (
    <div className="flex min-h-screen flex-1 bg-blk-bg text-blk-text">
      <StudentPortal />
    </div>
  );
}
