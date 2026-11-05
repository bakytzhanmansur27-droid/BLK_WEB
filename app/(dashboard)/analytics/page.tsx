import { AnalyticsView } from "@/components/analytics/analytics-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.analitika");

export default function AnalyticsPage() {
  return <AnalyticsView />;
}
