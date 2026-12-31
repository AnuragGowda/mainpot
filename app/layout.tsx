import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Caprasimo, Gabarito } from "next/font/google";
import Providers from "@/components/Providers";
import { HOME_DESCRIPTION, publicShareMetadata, SITE_URL } from "@/lib/site";
import "./globals.css";

const bodyFace = Gabarito({
  subsets: ["latin"],
  variable: "--face-body",
});

const logoFace = Caprasimo({
  subsets: ["latin"],
  weight: "400",
  variable: "--face-logo",
});

const title = "Mainpot — Enjoy poker night. We’ll keep track.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: title,
    template: "%s | Mainpot",
  },
  description: HOME_DESCRIPTION,
  applicationName: "Mainpot",
  category: "Poker",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/mainpot-icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/mainpot-icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [
      { url: "/mainpot-apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Mainpot",
  },
  ...publicShareMetadata(undefined, title, HOME_DESCRIPTION, "Mainpot: enjoy poker night, we’ll keep track."),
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
    <html lang="en" className={`${bodyFace.variable} ${logoFace.variable}`}>
      <body className="min-h-screen font-sans">
        <a href="#main-content" className="app-skip-link fixed left-4 z-[100] max-w-[calc(100%-2rem)] rounded-lg bg-gray-950 px-4 py-3 font-medium text-white focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2 focus:ring-offset-gray-950">
          Skip to content
        </a>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
