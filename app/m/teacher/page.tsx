import type { Metadata } from "next";
import { MobileTeacherApp } from "@/components/teacher-mobile/teacher-mobile-app";

export const metadata: Metadata = {
  title: "Преподаватель",
};

export default function MobileTeacherPage() {
  return <MobileTeacherApp />;
}
