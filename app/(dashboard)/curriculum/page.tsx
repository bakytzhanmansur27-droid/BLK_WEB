import type { Metadata } from "next";
import { CurriculumView } from "@/components/curriculum/curriculum-view";

export const metadata: Metadata = {
  title: "Учебные планы",
};

export default function CurriculumPage() {
  return <CurriculumView />;
}
