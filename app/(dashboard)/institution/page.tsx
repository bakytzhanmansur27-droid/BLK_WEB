import type { Metadata } from "next";
import { InstitutionView } from "@/components/institution/institution-view";

export const metadata: Metadata = {
  title: "Настройки учреждения",
};

export default function InstitutionPage() {
  return <InstitutionView />;
}
