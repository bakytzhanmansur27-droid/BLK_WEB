import { InstitutionView } from "@/components/institution/institution-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.nastroyki_uchrezhdeniya");

export default function InstitutionPage() {
  return <InstitutionView />;
}
