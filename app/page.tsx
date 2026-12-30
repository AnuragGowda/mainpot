import Link from "next/link";
import type { Metadata } from "next";
import Ace from "@/components/Ace";
import BrandHomeLink from "@/components/BrandHomeLink";
import HomeStory from "@/components/home/HomeStory";
import HomeSwitch from "@/components/HomeSwitch";
import SiteFooter from "@/components/SiteFooter";
import styles from "@/components/public-paper.module.css";
import { publicShareMetadata, SITE_URL } from "@/lib/site";
import "@/components/home/home.css";

const title = "Enjoy poker night. We’ll keep track. | Mainpot home poker buy-in tracker";
const description = "Enjoy poker night, we’ll keep track. A free, open-source home poker buy-in tracker: track buy-ins, count chips and settle up. No app, no sign-up.";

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
  ...publicShareMetadata("/", title, description, "Mainpot home poker buy-in tracker: enjoy poker night, we’ll keep track."),
};

const facts = [
  { title: "No app to install", text: "Friends scan a code and they’re in." },
  { title: "Pay at the end", text: "Each other, or all through the host." },
  { title: "Pay how you like", text: "Venmo, Zelle or cash." },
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
      <main tabIndex={-1} id="main-content">
        <HomeSwitch>
          <div className="hp">
            <section className="hp-hero" aria-labelledby="home-heading">
              <div className="hp-bar">
                <BrandHomeLink animate />
                <Link href="/signin">Sign in</Link>
              </div>
              <h1 id="home-heading">
                <span className="hp-line"><span>Enjoy poker night.</span></span>{" "}
                <span className="hp-line"><span>We’ll keep track.</span></span>
              </h1>
              <p className="hp-lead">Track buy-ins, count chips, settle up.<br />Free. No app, no sign-up.</p>
              <div className="hp-actions">
                <Link href="/create" className="hp-host">Host a game</Link>
                <Link href="/join" className="hp-join">Join a game</Link>
              </div>
              <Ace pose="walk" className="hp-ace" />
            </section>
            <HomeStory />
            <div className="hp-why">
              {facts.map((fact) => <p key={fact.title}><b>{fact.title}</b>{fact.text}</p>)}
            </div>
          </div>
        </HomeSwitch>
      </main>
      <SiteFooter page="home" />
    </div>
  );
}
