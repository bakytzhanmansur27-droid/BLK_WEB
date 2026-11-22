import { MfaScreen } from "@/components/auth/mfa-screen";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.dvuhfaktornaya_autentifikaciya");

/** Вход кодом 2FA и её настройка при первом входе (app_status().mfa_ok = false). */
export default function MfaPage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden text-blk-text">

      <header className="relative px-6 py-6 sm:px-10">
        <BlkLockup size={56} className="gap-3">
          <BlkLogo className="text-4xl" />
        </BlkLockup>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <MfaScreen />
      </div>
    </main>
  );
}
