import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { WakeRealtime } from "@/components/wake-realtime";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Huddle: a live spec board with an AI teammate",
  description:
    "Multiplayer spec/PRD board over WebSockets: live presence, cursors and edits, plus an AI teammate that drafts acceptance criteria, flags conflicting specs and answers @mentions.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <WakeRealtime />
        {children}
      </body>
    </html>
  );
}
