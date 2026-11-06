import type { ReactNode } from "react";
import { GlassZone } from "@/components/glass/zone";
import "@/app/glass.css";

/** Экраны входа из писем, 2FA, смена пароля. */
export default function Layout({ children }: { children: ReactNode }) {
  return <GlassZone>{children}</GlassZone>;
}
