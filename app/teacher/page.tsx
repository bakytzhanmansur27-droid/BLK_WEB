import { TeacherDashboard } from "@/components/teacher/teacher-dashboard";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.kabinet_prepodavatelya");

export default function TeacherPage() {
  return (
    <div className="flex min-h-screen flex-1 bg-blk-bg text-blk-text">
      <TeacherDashboard />
    </div>
  );
}
