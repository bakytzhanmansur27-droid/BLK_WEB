import type { Metadata, Viewport } from "next";
import { RoleGate } from "@/components/role-gate";
import { AttendView } from "@/components/student-mobile/attend-view";

export const metadata: Metadata = {
  title: "Отметка посещаемости",
};

export const viewport: Viewport = {
  themeColor: "#0a0a0c",
  viewportFit: "cover",
};

/**
 * Ссылка из QR преподавателя ({SITE_URL}/m/attend?t=…): её открывает
 * обычная камера телефона. Без входа proxy отправляет на /login?next=….
 */
export default async function AttendPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { t } = await searchParams;
  return (
    <RoleGate role="student">
      <AttendView token={typeof t === "string" ? t : ""} />
    </RoleGate>
  );
}
