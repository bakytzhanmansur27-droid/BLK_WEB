import type { Metadata } from "next";
import { TeachersView } from "@/components/teachers/teachers-view";

export const metadata: Metadata = {
  title: "Преподаватели",
};

export default function TeachersPage() {
  return <TeachersView />;
}
