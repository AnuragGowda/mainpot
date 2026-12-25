import styles from "@/components/public-paper.module.css";
import type { Metadata } from "next";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import Planner from "./planner";

const path = "/poker-night-planner";
const title = "Poker Night Planner: Chip Calculator & Blind Schedule";
const description = "Split poker chips into equal starting stacks, build a tournament blind schedule, and print a host sheet for your home poker game.";
const preview = {
  url: `${path}/opengraph-image`,
  width: 1200,
  height: 630,
  alt: "Mainpot poker night planner with a $40 starting stack example",
};

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: path },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 },
  },
  openGraph: { title: `${title} | Mainpot`, description, url: path, type: "website", siteName: "Mainpot" },
  twitter: { card: "summary_large_image", title: `${title} | Mainpot`, description, images: [preview] },
};

export default function PokerNightPlannerPage() {
  return (
    <div className={styles.page}>
      <div className="contents print:hidden"><SiteNav paper /></div>
      <main id="main-content" tabIndex={-1}>
        <Planner />
      </main>
      <div className="print:hidden"><SiteFooter /></div>
    </div>
  );
}
