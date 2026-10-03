import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import { ATTEND_CLAIM_COOKIE } from "@/lib/data/attendance";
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
  // Пропуск, выданный proxy до входа (токен к этому моменту уже истёк)
  const claim = (await cookies()).get(ATTEND_CLAIM_COOKIE)?.value ?? null;
  return (
    <RoleGate role="student">
      <AttendView token={typeof t === "string" ? t : ""} claim={claim} />
    </RoleGate>
  );
}
