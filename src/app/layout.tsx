import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { Geist_Mono, Inter } from "next/font/google";
import { AppOverlays, Sidebar, TopBar } from "@/components/Nav";
import { ChatWidget } from "@/components/ChatWidget";
import { Tour } from "@/components/Tour";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Pipeline-in-a-Box · RevRag",
  description: "Qualify Indian BFSI companies by public user-scale proxies, find contacts, score and draft outreach for human review.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full bg-app text-gray-900">
        <Suspense fallback={null}>
          <Sidebar />
        </Suspense>
        <div className="flex min-h-screen flex-col md:pl-60">
          <Suspense fallback={<div className="h-16" />}>
            <TopBar />
          </Suspense>
          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-10 pt-2 md:px-8">{children}</main>
          <footer className="mx-auto w-full max-w-[1400px] px-4 pb-6 md:px-8">
            <p className="rounded-2xl border border-gray-200/70 bg-white/60 px-4 py-3 text-xs text-gray-500">
              Scale estimates are public proxies to focus effort, not audited figures. All drafts need human review; nothing is sent automatically.
            </p>
          </footer>
        </div>
        <Suspense fallback={null}>
          <AppOverlays>
            <ChatWidget />
            <Tour />
          </AppOverlays>
        </Suspense>
      </body>
    </html>
  );
}
