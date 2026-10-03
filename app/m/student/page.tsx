import type { Metadata, Viewport } from "next";
import { MobileStudentApp } from "@/components/student-mobile/mobile-app";

export const metadata: Metadata = {
  title: "Студент",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0c",
  viewportFit: "cover",
};

export default function MobileStudentPage() {
  return <MobileStudentApp />;
}
