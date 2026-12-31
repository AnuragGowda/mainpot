import Link from "next/link";
import BrandHomeLink from "@/components/BrandHomeLink";
import { BackToTop, SeeExample } from "@/components/home/ExampleLinks";
import HeroAce from "@/components/home/HeroAce";
import HomeStory from "@/components/home/HomeStory";
import HomeSwitch from "@/components/HomeSwitch";
import SiteFooter from "@/components/SiteFooter";
import styles from "@/components/public-paper.module.css";
import { HOME_DESCRIPTION as description, SITE_URL } from "@/lib/site";
import "@/components/home/home.css";

const facts = [
  { title: "Scan to join", text: "Friends scan a code and they’re in." },
  { title: "Pay at the end", text: "Each other, or all through the host." },
  { title: "Pay how you like", text: "Venmo, Zelle or cash." },
];

/** The home page. `account` is the server's word that a signed-in person asked for it. */
export default function HomePageBody({ account = false }: { account?: boolean }) {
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
    <div className={account ? `${styles.page} ${styles.account}` : styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <main tabIndex={-1} id="main-content">
        <HomeSwitch account={account}>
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
              <p className="hp-lead">Buy-ins, chip counts, who owes who.<br />Free. No app needed, no sign-up.</p>
              <div className="hp-actions">
                <Link href="/create" className="hp-host">Host a game</Link>
                <Link href="/join" className="hp-join">Join a game</Link>
              </div>
              <div className="hp-foot">
                <SeeExample />
                <HeroAce />
              </div>
            </section>
            <section id="example" className="hp-example" aria-labelledby="example-heading">
              <HomeStory />
              <div className="hp-back">
                <Link href="/create">Host a game</Link>
                <BackToTop />
              </div>
            </section>
            <div className="hp-why">
              {facts.map((fact) => <p key={fact.title}><b>{fact.title}</b>{fact.text}</p>)}
            </div>
          </div>
        </HomeSwitch>
      </main>
      <SiteFooter />
    </div>
  );
}
