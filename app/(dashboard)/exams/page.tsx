import { ExamsAdminView } from "@/components/exams/exams-admin-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.exams");

export default function ExamsPage() {
  return <ExamsAdminView />;
}
