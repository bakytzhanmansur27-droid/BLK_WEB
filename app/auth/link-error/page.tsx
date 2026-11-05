import { EmailLinkError } from "@/components/auth/email-link-error";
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
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden bg-blk-bg text-blk-text">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-blk-accent/15 blur-[140px]" />
        <div className="absolute -bottom-48 -left-32 size-[520px] rounded-full bg-[#c9c9cf]/10 blur-[140px]" />
      </div>

      <header className="relative px-6 py-6 sm:px-10">
        <BlkLogo className="text-4xl" />
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-2xl border border-blk-border bg-blk-card/90 p-7 shadow-[0_24px_80px_-24px_rgba(0,0,0,0.9)] backdrop-blur">
          <EmailLinkError
            type={emailLinkType(type)}
            failure={linkFailureOf(reason)}
          />
        </div>
      </div>
    </main>
  );
}
