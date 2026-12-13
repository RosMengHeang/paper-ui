import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Self-hosted (OFL-1.1): the printed page must never fall back to a different font.
const display = localFont({ src: "./fonts/bricolage-grotesque.woff2", variable: "--font-display-face", weight: "200 800", display: "block" });
const body = localFont({ src: "./fonts/instrument-sans.woff2", variable: "--font-body", weight: "400 700", display: "block" });

export const metadata: Metadata = {
  title: "Paper UI",
  description: "An AI whose interface is paper. Ask, print, answer with a pen, snap a photo, get the next page.",
};

export const viewport: Viewport = {
  themeColor: "#2b2622",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: browser extensions add attributes to <html>/<body> before hydration.
    <html lang="en" className={`${display.variable} ${body.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
