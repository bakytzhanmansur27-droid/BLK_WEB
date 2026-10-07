import type { Metadata } from "next";
import { MobileStudentApp } from "@/components/student-mobile/mobile-app";

export const metadata: Metadata = {
  title: "Студент",
};

export default function MobileStudentPage() {
  return <MobileStudentApp />;
}
