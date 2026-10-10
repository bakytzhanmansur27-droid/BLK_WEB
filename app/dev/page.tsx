import type { Metadata } from "next";
import { DevView } from "@/components/dev/dev-view";

export const metadata: Metadata = {
  title: "Панель разработчика",
  robots: { index: false, follow: false },
};

export default function DevPage() {
  return <DevView />;
}
