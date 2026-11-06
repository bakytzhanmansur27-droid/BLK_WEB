import type { ReactNode } from "react";
import { GlassZone } from "@/components/glass/zone";
import "@/app/glass.css";

/** Технические работы. */
export default function Layout({ children }: { children: ReactNode }) {
  return <GlassZone>{children}</GlassZone>;
}
