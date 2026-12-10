import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { Geist, Geist_Mono } from "next/font/google";
import { Nav } from "@/components/Nav";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Pipeline-in-a-Box · RevRag",
  description: "Qualify Indian BFSI companies by public user-scale proxies, find contacts, score and draft outreach for human review.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col bg-gray-50 text-gray-900">
        <Suspense fallback={<div className="h-[57px] border-b border-gray-200 bg-white" />}>
          <Nav />
        </Suspense>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">{children}</main>
        <footer className="border-t border-gray-200 bg-white">
          <p className="mx-auto max-w-7xl px-4 py-4 text-xs text-gray-500">
            Scale estimates are public proxies to focus effort, not audited figures. All drafts need human review; nothing is sent automatically.
          </p>
        </footer>
      </body>
    </html>
  );
}
