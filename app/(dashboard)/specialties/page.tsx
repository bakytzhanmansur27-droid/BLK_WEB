import type { Metadata } from "next";
import { SpecialtiesView } from "@/components/specialties/specialties-view";

export const metadata: Metadata = {
  title: "Специальности",
};

export default function SpecialtiesPage() {
  return <SpecialtiesView />;
}
