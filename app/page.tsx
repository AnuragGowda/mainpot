import Link from "next/link";
import type { Metadata } from "next";
import HeroGameDemo from "@/components/HeroGameDemo";
import DeferredResumeBanner from "@/components/DeferredResumeBanner";
import LandingFaq from "@/components/LandingFaq";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import SuitIcon from "@/components/SuitIcon";
import { GITHUB_URL } from "@/lib/product";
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

const linkBaseClasses =
  "inline-flex min-h-12 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2 sm:px-6";

const steps = [
  { title: "Share the table", description: "Set the opening buy-in and send players a code or QR link. They can join in their browser." },
  { title: "Review the ledger", description: "Players submit buy-ins and rebuys. Approve requests and correct entries so everyone sees the same totals." },
  { title: "Settle up", description: "Enter each final stack, reconcile any difference and see who owes whom. Players send their own payments." },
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
    <div className="ante-landing relative min-h-screen overflow-x-clip bg-[#f7f8f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <div aria-hidden="true" className="ante-page-washes absolute inset-0" />
      <SiteNav />
      <main tabIndex={-1} id="main-content" className="relative isolate pb-20 sm:pb-0">
        <div className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-6 sm:pb-16">
          <section className="ante-hero relative py-8 sm:py-14 lg:py-20">
            <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-6 sm:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
              <div>
                <h1 className="max-w-xl text-balance text-4xl leading-[1.05] font-semibold tracking-tight text-gray-950 sm:text-5xl xl:text-6xl">
                  See who pays whom after poker night
                </h1>
                <p className="mt-4 max-w-lg text-base leading-7 text-gray-700 sm:text-lg">
                  Track home poker buy-ins and rebuys in one shared ledger, then turn final stacks into a payment list.
                </p>
                <div className="mt-5 flex flex-wrap gap-3 sm:mt-7">
                  <Link href="/create" className={`${linkBaseClasses} flex-1 bg-gray-950 text-white hover:bg-gray-800 sm:flex-none`}>
                    Start a game
                  </Link>
                  <Link href="/join" className={`${linkBaseClasses} flex-1 border border-gray-300 bg-white text-gray-900 hover:border-gray-400 hover:bg-gray-50 sm:flex-none`}>
                    Join a table
                  </Link>
                </div>
                <p className="mt-3 text-sm text-gray-600">No account needed to host or join.</p>
                <DeferredResumeBanner />
              </div>
              <HeroGameDemo />
            </div>
          </section>
          <div id="hero-end" aria-hidden="true" />
        </div>

        <div className="relative">
          <section className="relative px-4 pb-12 sm:px-6 md:pb-16">
            <div aria-hidden="true" className="ante-section-atmosphere ante-section-atmosphere-steps absolute inset-x-0 top-0" />
            <div className="relative z-10 mx-auto w-full max-w-6xl overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-sm">
              <div className="border-b border-gray-200 px-6 py-7 sm:px-8 sm:py-8">
                <h2 className="text-2xl font-semibold tracking-tight text-gray-950 sm:text-3xl">How a game works</h2>
                <p className="mt-2 text-sm leading-6 text-gray-600">
                  Set up your chips with the <Link href="/poker-night-planner" className="font-semibold text-gray-800 underline decoration-gray-400 underline-offset-4 hover:text-gray-950">poker night planner</Link>, or use the <Link href="/poker-settlement-calculator" className="font-semibold text-gray-800 underline decoration-gray-400 underline-offset-4 hover:text-gray-950">settlement calculator</Link> if you already have the numbers.
                </p>
              </div>
              <div className="ante-steps grid divide-y divide-gray-200 md:grid-cols-3 md:divide-x md:divide-y-0">
                {steps.map((step) => (
                  <div key={step.title} className="ante-step relative p-6 sm:p-8">
                    <h3 className="text-lg font-semibold text-gray-950">{step.title}</h3>
                    <p className="mt-2 text-sm leading-6 text-gray-600">{step.description}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <LandingFaq />
        </div>

        <section aria-labelledby="open-source-heading" className="relative px-4 pb-12 sm:px-6 md:pb-16">
          <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-col gap-5 rounded-2xl border border-gray-200 bg-white px-6 py-6 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 id="open-source-heading" className="text-xl font-semibold tracking-tight text-gray-950">Free and open source.</h2>
              <p className="mt-1 text-sm leading-6 text-gray-600">Use Mainpot here, or run it on your own server.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href="/self-host" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900 shadow-sm transition hover:border-gray-400 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2">Explore self-hosting</Link>
              <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-gray-700 underline decoration-gray-300 underline-offset-4 transition hover:text-gray-950 hover:decoration-gray-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2">View source</a>
            </div>
          </div>
        </section>

        <section aria-labelledby="sendoff-heading" className="relative px-4 pb-12 sm:px-6 md:pb-16">
          <div aria-hidden="true" className="ante-section-atmosphere ante-section-atmosphere-cta absolute inset-x-0 top-0" />
          <div className="relative z-10 mx-auto w-full max-w-6xl">
            <div aria-hidden="true" className="ante-suit-card ante-cta-suit-card ante-cta-card-diamond"><span className="ante-suit-card-surface"><SuitIcon suit="diamond" /></span></div>
            <div aria-hidden="true" className="ante-suit-card ante-cta-suit-card ante-cta-card-heart"><span className="ante-suit-card-surface"><SuitIcon suit="heart" /></span></div>
            <div className="ante-cta relative flex w-full flex-col items-start gap-6 overflow-hidden rounded-3xl bg-gray-950 px-6 py-10 text-white sm:px-10 md:flex-row md:items-center md:justify-between md:gap-10 lg:px-14 lg:py-14">
              <h2 id="sendoff-heading" className="max-w-xl text-3xl font-semibold tracking-tight sm:text-4xl">Ready for your next poker night?</h2>
              <Link href="/create" className={`${linkBaseClasses} ante-cta-button w-full shrink-0 bg-white text-gray-950 hover:bg-gray-100 focus-visible:ring-white focus-visible:ring-offset-gray-950 sm:w-auto`}>Host a game <span aria-hidden="true" className="ante-cta-button-arrow">→</span></Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
