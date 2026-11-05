import { GroupsView } from "@/components/groups/groups-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.gruppy");

export default function GroupsPage() {
  return <GroupsView />;
}
