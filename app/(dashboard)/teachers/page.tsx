import { TeachersView } from "@/components/teachers/teachers-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.prepodavateli");

export default function TeachersPage() {
  return <TeachersView />;
}
