import { EmailLinkError } from "@/components/auth/email-link-error";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { emailLinkType, linkFailureOf } from "@/lib/auth/email-link";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.ssylka_ne_srabotala");

/** Ссылка из письма не прошла проверку в /auth/confirm (тип и причина — в адресе). */
export default async function LinkErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { type, reason } = await searchParams;
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden text-blk-text">

      <header className="relative px-6 py-6 sm:px-10">
        <BlkLockup size={56} className="gap-3">
          <BlkLogo className="text-4xl" />
        </BlkLockup>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <div className="g-surface g-blur w-full max-w-md rounded-[var(--g-radius-hero)] p-7">
          <EmailLinkError
            type={emailLinkType(type)}
            failure={linkFailureOf(reason)}
          />
        </div>
      </div>
    </main>
  );
}
