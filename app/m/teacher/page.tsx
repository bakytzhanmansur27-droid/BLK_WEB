import { MobileTeacherApp } from "@/components/teacher-mobile/teacher-mobile-app";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.prepodavatel");

export default function MobileTeacherPage() {
  return <MobileTeacherApp />;
}
