import { StudentPortal } from "@/components/student/student-portal";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.kabinet_studenta");

export default function StudentPage() {
  return (
    <div className="flex min-h-screen flex-1 bg-blk-bg text-blk-text">
      <StudentPortal />
    </div>
  );
}
