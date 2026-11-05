import { StudentsView } from "@/components/students/students-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.studenty");

export default function StudentsPage() {
  return <StudentsView />;
}
