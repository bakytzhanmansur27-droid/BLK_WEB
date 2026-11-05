import { NotificationsView } from "@/components/notifications/notifications-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.opovescheniya");

export default function NotificationsPage() {
  return <NotificationsView />;
}
