import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Caprasimo, Instrument_Sans } from "next/font/google";
import Providers from "@/components/Providers";
import { SITE_URL } from "@/lib/site";
import "./globals.css";

const instrument = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument",
});

const caprasimo = Caprasimo({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-caprasimo",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Mainpot — Poker Buy-In & Settlement Tracker",
    template: "%s | Mainpot",
  },
  description:
    "Track home poker buy-ins, final stacks, and suggested payments in one shared ledger. Players send money separately.",
  applicationName: "Mainpot",
  category: "Poker",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/icon.svg", type: "image/svg+xml" },
      { url: "/icon-192x192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512x512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Mainpot",
  },
  openGraph: {
    type: "website",
    siteName: "Mainpot",
    title: "Mainpot — Poker Buy-In & Settlement Tracker",
    description:
      "One shared record of buy-ins, final stacks, and who owes whom. Players send money separately.",
    url: "/",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Mainpot — One clear record for poker night.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Mainpot — Poker Buy-In & Settlement Tracker",
    description:
      "One shared record of buy-ins, final stacks, and who owes whom. Players send money separately.",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "Mainpot — One clear record for poker night.",
      },
    ],
  },
  // Most routes are private game or account flows. The public homepage opts in
  // to indexing with route-specific metadata.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#ffffff",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <html lang="en" className={`${instrument.variable} ${caprasimo.variable}`}>
      <body className="min-h-screen font-sans">
        <a href="#main-content" className="app-skip-link fixed left-4 z-[100] max-w-[calc(100%-2rem)] rounded-lg bg-gray-950 px-4 py-3 font-medium text-white focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-gray-950">
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
