import { MaintenanceScreen } from "@/components/maintenance-screen";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.dostup_priostanovlen");

/**
 * Учреждение приостановлено (institutions.status = suspended, панель
 * разработчика). Сюда proxy подставляет (rewrite) любую страницу его
 * пользователей, а AppStatus уводит открытые вкладки.
 */
export default function SuspendedPage() {
  return <MaintenanceScreen kind="suspended" />;
}
