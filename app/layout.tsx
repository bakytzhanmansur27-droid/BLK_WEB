import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/toaster";
import { BackForwardGuard } from "@/components/ui/back-forward-guard";
import { DataProvider } from "@/lib/data/provider";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: {
    default: "Blvck.App",
    template: "%s · Blvck.App",
  },
  description: "Blvck.App Platform",
  // Ярлык на экране «Домой» (iOS): без адресной строки, контент под статус-баром
  appleWebApp: {
    capable: true,
    title: "BLK.",
    statusBarStyle: "black-translucent",
  },
  other: { "apple-mobile-web-app-capable": "yes" },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="ru"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <DataProvider source={isSupabaseConfigured ? "supabase" : "local"}>
          {children}
        </DataProvider>
        <Toaster />
        <BackForwardGuard />
      </body>
    </html>
  );
}
