import type { Metadata } from "next";
import { TeacherBlinkApp } from "@/components/teacher-mobile/blink";

export const metadata: Metadata = {
  title: "Blink",
};

export default function TeacherBlinkPage() {
  return <TeacherBlinkApp />;
}
