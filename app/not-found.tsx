import { NotFoundScreen } from "@/components/errors/not-found-screen";
import { pageMetadata } from "@/lib/i18n/metadata";
import "@/app/glass.css";

export const generateMetadata = () => pageMetadata("common.not_found.title");

export default function NotFound() {
  return <NotFoundScreen />;
}
