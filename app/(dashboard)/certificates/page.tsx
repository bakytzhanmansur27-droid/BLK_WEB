import { CertificatesView } from "@/components/certificates/certificates-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.spravki");

export default function CertificatesPage() {
  return <CertificatesView />;
}
