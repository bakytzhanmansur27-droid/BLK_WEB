import type { MetadataRoute } from "next";
import { pwaManifest } from "@/lib/pwa";
import { STUDENT_MOBILE_HOME } from "@/lib/supabase/home";

/** PWA: мобильный кабинет студента на экране «Домой» (преподавателю — свой). */
export default function manifest(): MetadataRoute.Manifest {
  return pwaManifest({
    start: STUDENT_MOBILE_HOME,
    description: "Кабинет студента Blvck.App",
  });
}
