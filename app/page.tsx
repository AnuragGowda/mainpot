import Link from "next/link";
import type { Metadata } from "next";
import HeroGameDemo from "@/components/HeroGameDemo";
import DeferredResumeBanner from "@/components/DeferredResumeBanner";
import LandingFaq from "@/components/LandingFaq";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import SuitIcon from "@/components/SuitIcon";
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
    <div className="ante-landing relative min-h-screen overflow-x-clip bg-[#f7f8f6]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <div aria-hidden="true" className="ante-page-washes absolute inset-0" />
      <SiteNav />
      <main tabIndex={-1} id="main-content" className="relative isolate">
        <div className="mx-auto w-full max-w-6xl px-4 pb-12 sm:px-6 sm:pb-16">
          <section className="ante-hero relative py-8 sm:py-14 lg:py-20">
            <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-6 sm:gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-14">
              <div>
                <h1 className="max-w-xl text-balance text-4xl leading-[1.05] font-semibold tracking-tight text-gray-950 sm:text-5xl xl:text-6xl">
                  See who pays whom after poker night
                </h1>
                <p className="mt-4 max-w-lg text-base leading-7 text-gray-700 sm:text-lg">
                  Track buy-ins and rebuys at your home poker game. Enter final stacks to get a payment list.
                </p>
                <div className="mt-5 flex flex-wrap gap-3 sm:mt-7">
                  <Link href="/create" className={`${linkBaseClasses} flex-1 bg-gray-950 text-white hover:bg-gray-800 sm:flex-none`}>
                    Start a game
                  </Link>
                  <Link href="/join" className={`${linkBaseClasses} flex-1 border border-gray-300 bg-white text-gray-900 hover:border-gray-400 hover:bg-gray-50 sm:flex-none`}>
                    Join a table
                  </Link>
                </div>
                <p className="mt-3 text-sm text-gray-600">Free to host or join. No account needed.</p>
                <DeferredResumeBanner />
              </div>
              <HeroGameDemo />
            </div>
          </section>
        </div>

        <div className="relative">
          <section className="relative px-4 pb-12 sm:px-6 md:pb-16">
            <div aria-hidden="true" className="ante-section-atmosphere ante-section-atmosphere-steps absolute inset-x-0 top-0" />
            <div className="@container relative z-10 mx-auto w-full max-w-6xl rounded-3xl border border-gray-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b border-gray-200 px-[20px] py-4 @min-[42rem]:px-8">
                <h2 className="text-2xl font-semibold tracking-tight text-gray-950 sm:text-3xl">How a game works</h2>
                <nav aria-label="Poker tools" className="flex flex-wrap gap-x-5 text-sm font-medium text-gray-800">
                  <Link href="/poker-night-planner" className="inline-flex min-h-11 items-center underline decoration-gray-400 underline-offset-4 hover:text-gray-950">Poker night planner</Link>
                  <Link href="/poker-settlement-calculator" className="inline-flex min-h-11 items-center underline decoration-gray-400 underline-offset-4 hover:text-gray-950">Settlement calculator</Link>
                </nav>
              </div>
              <ol className="ante-steps grid divide-y divide-gray-200 @min-[42rem]:grid-cols-3 @min-[42rem]:divide-x @min-[42rem]:divide-y-0">
                {steps.map((step) => (
                  <li key={step.title} className="p-[20px] @min-[42rem]:p-8">
                    <h3 className="text-lg font-semibold text-gray-950">{step.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-gray-600">{step.description}</p>
                  </li>
                ))}
              </ol>
            </div>
          </section>

          <LandingFaq />
        </div>

        <section aria-labelledby="sendoff-heading" className="relative px-4 pb-12 sm:px-6 md:pb-16">
          <div aria-hidden="true" className="ante-section-atmosphere ante-section-atmosphere-cta absolute inset-x-0 top-0" />
          <div className="@container relative z-10 mx-auto w-full max-w-6xl">
            <div aria-hidden="true" className="ante-suit-card ante-cta-suit-card ante-cta-card-diamond"><span className="ante-suit-card-surface"><SuitIcon suit="diamond" /></span></div>
            <div aria-hidden="true" className="ante-suit-card ante-cta-suit-card ante-cta-card-heart"><span className="ante-suit-card-surface"><SuitIcon suit="heart" /></span></div>
            <div className="ante-cta flex w-full flex-col gap-6 rounded-3xl bg-gray-950 px-[20px] py-8 text-white @min-[42rem]:flex-row @min-[42rem]:items-center @min-[42rem]:justify-between @min-[42rem]:px-12 @min-[42rem]:py-12">
              <h2 id="sendoff-heading" className="max-w-xl text-balance text-2xl font-semibold tracking-tight @min-[21rem]:text-3xl @min-[42rem]:text-4xl">Ready for your next poker night?</h2>
              <Link href="/create" className={`${linkBaseClasses} ante-cta-button shrink-0 bg-white text-center text-gray-950 hover:bg-gray-100 focus-visible:ring-white focus-visible:ring-offset-gray-950 @min-[28rem]:self-start @min-[42rem]:self-center`}>Host a game <span aria-hidden="true" className="ante-cta-button-arrow hidden @min-[18rem]:inline">→</span></Link>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
