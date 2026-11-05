import { SpecialtiesView } from "@/components/specialties/specialties-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.specialnosti");

export default function SpecialtiesPage() {
  return <SpecialtiesView />;
}
