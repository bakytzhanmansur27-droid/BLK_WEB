import { SettingsView } from "@/components/settings/settings-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.nastroyki");

export default function SettingsPage() {
  return <SettingsView />;
}
