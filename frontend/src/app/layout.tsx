import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppLayout } from "@/components/layout/AppLayout";
import "./globals.css";

// Self-hosted at build time by next/font: no render-blocking font request, no layout shift.
const geistSans = Geist({ subsets: ["latin"], variable: "--font-geist-sans", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL("https://quorum-os.vercel.app"),
  title: {
    default: "Quorum: every number on the invoice, proven",
    template: "%s · Quorum",
  },
  description:
    "Quorum reads invoices and receipts, traces every figure to where it sits on the page, re-does the arithmetic, " +
    "and tells you which fields it can stand behind and which need a person.",
  openGraph: {
    title: "Quorum: every number on the invoice, proven",
    description: "Document verification with source-linked fields, an arithmetic prover and calibrated confidence.",
    url: "https://quorum-os.vercel.app",
    siteName: "Quorum",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Quorum: every number on the invoice, proven",
    description: "Traces every figure to the page, re-does the arithmetic, and only approves what it can prove.",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        <AppLayout>{children}</AppLayout>
      </body>
    </html>
  );
}
