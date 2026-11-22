import { AcceptInvite } from "@/components/auth/accept-invite";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.priglashenie");

/** Сюда ведёт ссылка из письма-приглашения (redirectTo в inviteUserByEmail). */
export default function AcceptInvitePage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden text-blk-text">

      <header className="relative px-6 py-6 sm:px-10">
        <BlkLockup size={56} className="gap-3">
          <BlkLogo className="text-4xl" />
        </BlkLockup>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <AcceptInvite />
      </div>
    </main>
  );
}
