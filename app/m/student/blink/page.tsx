import type { Metadata } from "next";
import { BlinkApp } from "@/components/student-mobile/blink-screen";

export const metadata: Metadata = {
  title: "Blink",
};

export default function BlinkPage() {
  return <BlinkApp />;
}
