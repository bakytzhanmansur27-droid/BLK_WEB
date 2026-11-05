import { redirect } from "next/navigation";
import { landingLatin } from "@/components/landing/fonts";
import { VerifyView } from "@/components/verify/verify-view";
import { normalizeCode } from "@/lib/certificates/verify";
import { verifyCyrillic } from "./fonts";
import { verifyMetadata } from "./metadata";

export const generateMetadata = verifyMetadata;

/** /verify — ввод кода; /verify?code=… (форма) → /verify/<код>. */
export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ code?: string | string[] }>;
}) {
  const raw = (await searchParams).code;
  const code = normalizeCode(Array.isArray(raw) ? (raw[0] ?? "") : (raw ?? ""));
  if (code) redirect(`/verify/${code}`);
  return (
    <VerifyView
      result={null}
      code=""
      fontClass={`${landingLatin.variable} ${verifyCyrillic.variable}`}
    />
  );
}
