import { pwaManifest } from "@/lib/pwa";
import { TEACHER_MOBILE_HOME } from "@/lib/supabase/home";

/** PWA-манифест мобилки преподавателя: ярлык «Домой» открывает /m/teacher. */
export function GET() {
  return Response.json(
    pwaManifest({
      start: TEACHER_MOBILE_HOME,
      description: "Кабинет преподавателя Blvck.App",
    }),
    { headers: { "Content-Type": "application/manifest+json" } },
  );
}
