import { RoomsView } from "@/components/rooms/rooms-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.auditorii");

export default function RoomsPage() {
  return <RoomsView />;
}
