import type { Metadata } from "next";
import { MaintenanceScreen } from "@/components/maintenance-screen";

export const metadata: Metadata = {
  title: "Технические работы",
};

/**
 * Заглушка режима обслуживания. Сюда proxy подставляет (rewrite) любую
 * страницу вошедшего не-разработчика, а AppStatus уводит открытые вкладки.
 */
export default function MaintenancePage() {
  return <MaintenanceScreen />;
}
