import type { Metadata } from "next";
import { AuthCard } from "@/components/auth/auth-card";

export const metadata: Metadata = {
  title: "Вход",
};

export default function LoginPage() {
  return (
    <main className="relative flex min-h-screen flex-1 flex-col overflow-hidden bg-blk-bg text-blk-text">
      {/* Background glow */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 left-1/2 size-[640px] -translate-x-1/2 rounded-full bg-blk-accent/15 blur-[140px]" />
        <div className="absolute -bottom-48 -left-32 size-[520px] rounded-full bg-[#8a74b3]/15 blur-[140px]" />
        <div className="absolute -right-40 bottom-10 size-[420px] rounded-full bg-blk-accent/10 blur-[120px]" />
        <div
          className="absolute inset-0 bg-[linear-gradient(to_right,rgba(255,255,255,0.03)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,0.03)_1px,transparent_1px)] bg-size-[56px_56px]"
          style={{
            maskImage:
              "radial-gradient(ellipse at center, black 20%, transparent 70%)",
          }}
        />
      </div>

      <header className="relative px-6 py-6 sm:px-10">
        <span className="text-4xl font-bold tracking-tight">
          <span className="bg-linear-to-br from-[#f7e1e7] via-[#d9a9b6] to-[#8f6f7a] bg-clip-text text-transparent">
            BLK.
          </span>
        </span>
      </header>

      <div className="relative flex flex-1 items-center justify-center px-4 py-8">
        <AuthCard />
      </div>

      <footer className="relative px-6 py-6 text-center text-xs text-[#5c5c66]">
        © 2026 Blvck.App · Платформа управления учебным процессом
      </footer>
    </main>
  );
}
