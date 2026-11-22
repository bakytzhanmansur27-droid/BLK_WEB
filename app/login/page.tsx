import { AuthCard } from "@/components/auth/auth-card";
import { LoginFooter } from "@/components/auth/login-footer";
import { BlkLockup } from "@/components/brand/BlkMark";
import { BlkLogo } from "@/components/ui/blk-logo";
import { pageMetadata } from "@/lib/i18n/metadata";

export const generateMetadata = () => pageMetadata("common.titles.vhod");

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden text-blk-text">

      <header className="relative px-6 py-6 sm:px-10">
        <BlkLockup size={56} className="gap-3">
          <BlkLogo className="text-4xl" />
        </BlkLockup>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <AuthCard />
      </div>

      <LoginFooter />
    </main>
  );
}
