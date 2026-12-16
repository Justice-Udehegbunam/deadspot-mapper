import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Dead Spot Mapper",
  description: "SIWES IT Defence Project",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  // Chrome/extension-injected attributes on <html> (e.g.
  // __gchrome_remoteframetoken) are not part of our markup. Suppress only
  // this boundary's attribute diff; nested component mismatches still warn.
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
