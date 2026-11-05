import { PaymentsView } from "@/components/payments/payments-view";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.oplata");

export default function PaymentsPage() {
  return <PaymentsView />;
}
