import { CurriculumView } from "@/components/curriculum/curriculum-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.uchebnye_plany");

export default function CurriculumPage() {
  return <CurriculumView />;
}
