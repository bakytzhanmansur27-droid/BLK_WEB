import { ScheduleView } from "@/components/schedule/schedule-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.raspisanie");

export default function SchedulePage() {
  return <ScheduleView />;
}
