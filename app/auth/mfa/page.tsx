import { MfaScreen } from "@/components/auth/mfa-screen";
import { BlkLogo } from "@/components/ui/blk-logo";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.dvuhfaktornaya_autentifikaciya");

/** Вход кодом 2FA и её настройка при первом входе (app_status().mfa_ok = false). */
export default function MfaPage() {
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
        <MfaScreen />
      </div>
    </main>
  );
}
