import { MaintenanceScreen } from "@/components/maintenance-screen";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.tehnicheskie_raboty");

/**
 * Заглушка режима обслуживания. Сюда proxy подставляет (rewrite) любую
 * страницу вошедшего не-разработчика, а AppStatus уводит открытые вкладки.
 */
export default function MaintenancePage() {
  return <MaintenanceScreen />;
}
