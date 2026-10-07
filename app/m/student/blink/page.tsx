import type { Metadata } from "next";
import { StudentBlinkApp } from "@/components/student-mobile/blink";

export const metadata: Metadata = {
  title: "Blink",
};

export default function BlinkPage() {
  return <StudentBlinkApp />;
}
