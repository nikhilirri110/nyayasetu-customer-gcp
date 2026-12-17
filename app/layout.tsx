import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/components/theme-provider"
import { Geist, Geist_Mono, Newsreader } from "next/font/google";
import { Toaster } from "@/components/ui/sonner"
import NextTopLoader from 'nextjs-toploader';
import { matterText, serverCountry } from "@/lib/os/country";

import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// One restrained editorial serif for statements (brief §21).
const serif = Newsreader({
  variable: "--font-serif-display",
  subsets: ["latin"],
  style: ["normal", "italic"],
});

// The India site says case where the US site says matter (read at request
// time on dynamic pages; static pages take the build's COUNTRY_CODE).
export function generateMetadata(): Metadata {
  const t = serverCountry().terms;
  return {
    title: matterText("Nyaya Setu | Matter Execution for Lawyers", t),
    description: matterText(
      "Nyaya Setu, the AI legal agent for advocates: it works from your matter files, reads the cause list, produces evidence-linked work and routes every consequential decision to you.",
      t,
    ),
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

// No third-party analytics in the root layout: matter pages carry privileged
// content and must not be observed by analytics or session-replay tools.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} ${serif.variable} antialiased`}>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
          <NextTopLoader color="#2f6f55" height={2} showSpinner={false} />
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
