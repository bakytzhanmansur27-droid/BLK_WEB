import type { Metadata } from "next";
import { AcceptInvite } from "@/components/auth/accept-invite";

export const metadata: Metadata = {
  title: "Приглашение",
};

/** Сюда ведёт ссылка из письма-приглашения (redirectTo в inviteUserByEmail). */
export default function AcceptInvitePage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden bg-blk-bg text-blk-text">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-blk-accent/15 blur-[140px]" />
        <div className="absolute -bottom-48 -left-32 size-[520px] rounded-full bg-[#8a74b3]/15 blur-[140px]" />
      </div>

      <header className="relative px-6 py-6 sm:px-10">
        <span className="text-4xl font-bold tracking-tight">
          <span className="bg-linear-to-br from-[#f7e1e7] via-[#d9a9b6] to-[#8f6f7a] bg-clip-text text-transparent">
            BLK.
          </span>
        </span>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <AcceptInvite />
      </div>
    </main>
  );
}
