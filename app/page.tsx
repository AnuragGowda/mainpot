import Link from "next/link";
import type { Metadata } from "next";
import HeroGameDemo from "@/components/HeroGameDemo";
import HomeSwitch from "@/components/HomeSwitch";
import LandingFaq from "@/components/LandingFaq";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import styles from "@/components/public-paper.module.css";
import { publicShareMetadata, SITE_URL } from "@/lib/site";

const title = "Home Poker Buy-In Tracker | Mainpot";
const description = "Free, open-source home poker buy-in tracker. Host as a guest, approve rebuys, correct the ledger and see who owes whom at cash-out.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  ...publicShareMetadata("/", title, description, "Mainpot home poker buy-in tracker showing host approval, corrections and settlement."),
};

const steps = [
  { title: "Invite players", description: "Set the buy-in and share a link, QR code or table code." },
  { title: "Review buy-ins", description: "Approve buy-ins and rebuys, or enter them yourself." },
  { title: "Settle up", description: "Enter final stacks and check the totals. Players send their own payments." },
];

export default function HomePage() {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "Mainpot",
        url: SITE_URL,
        description,
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/#webapplication`,
        name: "Mainpot",
        url: SITE_URL,
        applicationCategory: "UtilitiesApplication",
        operatingSystem: "Any",
        description,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        featureList: [
          "Host a home poker cash game as a guest",
          "Approve buy-ins and rebuys and correct the shared ledger",
          "Reconcile final stacks and calculate suggested payments",
        ],
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
    ],
  };

  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <SiteNav />
      <main tabIndex={-1} id="main-content">
        <HomeSwitch>
          <div className={styles.frame}>
            <section className={styles.hero} aria-labelledby="home-heading">
              <div className={styles.pitch}>
                <h1 id="home-heading">Who owes who after poker night?</h1>
                <p className={styles.lead}>Track buy-ins, count chips, settle up.</p>
                <div className={styles.actions}>
                  <Link href="/create" className={styles.primary}>Host a game</Link>
                  <Link href="/join" className={styles.secondary}>Join a game</Link>
                </div>
                <p className={styles.note}>Free, and no account needed.</p>
              </div>
              <HeroGameDemo />
            </section>

            <section aria-labelledby="game-steps" className={styles.homeSection}>
              <h2 id="game-steps">How a game works</h2>
              <ol className={styles.steps}>
                {steps.map((step) => (
                  <li key={step.title}>
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </li>
                ))}
              </ol>
              <nav aria-label="Poker tools" className={styles.links}>
                <Link href="/poker-night-planner">Poker night planner</Link>
                <Link href="/poker-settlement-calculator">Settlement calculator</Link>
              </nav>
            </section>
            <LandingFaq />
          </div>
        </HomeSwitch>
      </main>
      <SiteFooter page="home" />
    </div>
  );
}
