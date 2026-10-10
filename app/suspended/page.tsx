import type { Metadata } from "next";
import { MaintenanceScreen } from "@/components/maintenance-screen";

export const metadata: Metadata = {
  title: "Доступ приостановлен",
};

/**
 * Учреждение приостановлено (institutions.status = suspended, панель
 * разработчика). Сюда proxy подставляет (rewrite) любую страницу его
 * пользователей, а AppStatus уводит открытые вкладки.
 */
export default function SuspendedPage() {
  return <MaintenanceScreen kind="suspended" />;
}
