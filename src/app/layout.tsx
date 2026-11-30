import type { Metadata, Viewport } from "next";
import { Hubot_Sans, Martian_Mono, Mona_Sans } from "next/font/google";
import type { ReactNode } from "react";
import { Nav } from "@/components/Nav";
import "./globals.css";

// GitHub's own type family: Hubot Sans for display, Mona Sans for reading, Martian Mono for code and labels.
const hubot = Hubot_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--font-hubot", display: "swap" });
const mona = Mona_Sans({ subsets: ["latin"], axes: ["wdth"], variable: "--font-mona", display: "swap" });
const martian = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--font-martian", display: "swap" });

export const metadata: Metadata = {
  title: "MinRead - GitHub Repository Documentation Generator",
  description:
    "Turn a GitHub repository or a project ZIP into a README, architecture guide, API reference and changelog with Gemini, and download the report as PDF or Word. Includes a documented REST API, API keys and signed webhooks.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#09090b", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${hubot.variable} ${mona.variable} ${martian.variable}`}>
      <body className="flex min-h-screen flex-col bg-carbon text-paper antialiased">
        <Nav />
        <main className="shell flex-1 pb-24">{children}</main>
        <footer>
          <div className="hatch-band" aria-hidden />
          <div className="shell flex flex-col gap-2 py-7 sm:flex-row sm:items-center sm:justify-between">
            <p className="label">MinRead &middot; GenAI Applications CIA-P</p>
            <p className="label">Drafted by Gemini. Review before you publish.</p>
          </div>
        </footer>
      </body>
    </html>
  );
}
