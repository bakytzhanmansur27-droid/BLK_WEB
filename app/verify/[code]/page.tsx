import { headers } from "next/headers";
import { landingLatin } from "@/components/landing/fonts";
import { VerifyView } from "@/components/verify/verify-view";
import {
  clientIp,
  normalizeCode,
  verifyCertificate,
} from "@/lib/certificates/verify";
import { verifyCyrillic } from "../fonts";
import { verifyMetadata } from "../metadata";

export const generateMetadata = verifyMetadata;

/**
 * /verify/<код> — публичная проверка подлинности справки (ссылка из QR):
 * учреждение, номер, дата выдачи, ФИО с маской, «Действительна» или
 * «Аннулирована»; неизвестный код — «Справка не найдена». Лимит частоты —
 * в базе (verify_certificate), по HMAC IP.
 */
export default async function VerifyCodePage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const code = normalizeCode(decodeURIComponent((await params).code));
  const result = await verifyCertificate(code, clientIp(await headers()));
  return (
    <VerifyView
      result={result}
      code={code}
      fontClass={`${landingLatin.variable} ${verifyCyrillic.variable}`}
    />
  );
}
