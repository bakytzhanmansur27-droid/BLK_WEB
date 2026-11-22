import { ChangePassword } from "@/components/auth/change-password";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.smena_parolya");

/** Первый вход по временному паролю (profiles.must_change_password). */
export default function ChangePasswordPage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden text-blk-text">

      <header className="relative px-6 py-6 sm:px-10">
        <BlkLockup size={56} className="gap-3">
          <BlkLogo className="text-4xl" />
        </BlkLockup>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <ChangePassword />
      </div>
    </main>
  );
}
