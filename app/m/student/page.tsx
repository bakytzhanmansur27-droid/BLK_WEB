import { MobileStudentApp } from "@/components/student-mobile/mobile-app";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.student");

export default function MobileStudentPage() {
  return <MobileStudentApp />;
}
