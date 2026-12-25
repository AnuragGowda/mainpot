import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
} from "lucide-react";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import PublicHeading from "@/components/PublicHeading";
import styles from "@/components/public-paper.module.css";
import { GITHUB_URL } from "@/lib/product";
import { publicShareMetadata, SITE_URL } from "@/lib/site";

const path = "/self-host";
const heading = "Self-host Mainpot";
const title = "Self-Host Mainpot – Open-Source Poker Ledger";
const description = "Run Mainpot yourself with single-browser storage, a local Supabase stack, or a shared Next.js and Supabase deployment. Compare requirements and find the setup guide.";
const author = "Mainpot contributors";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: path },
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
  ...publicShareMetadata(path, title, description, "Mainpot self-hosting options with single-browser storage, a local Docker stack or shared Supabase."),
};

const setupGuideUrl = `${GITHUB_URL}/blob/main/SETUP.md`;

const deploymentModels = [
  {
    title: "Single-browser mode",
    description:
      "Run just the web app without a Supabase connection. Games are saved only in that browser; accounts and live sync are unavailable.",
    needs: "Node.js 22+",
    command: "npm run dev:app",
  },
  {
    title: "Local full stack",
    description:
      "Run the app with a local database, sign-in, live updates, and a test email inbox. The bundled Supabase stack handles these services.",
    needs: "Node.js 22+ and Docker",
    command: "npm run dev",
  },
  {
    title: "Your own deployment",
    description:
      "Host the Next.js application and connect it to a Supabase project you control for accounts, shared rooms, and live multi-device updates.",
    needs: "A Node host and Supabase",
    command: "Follow the production guide",
  },
] as const;

const faqs = [
  {
    question: "Is Mainpot free and open source?",
    answer:
      "Yes. Mainpot is published under the MIT License. You can inspect, run, modify, and deploy the source subject to that license.",
  },
  {
    question: "Can Mainpot run without Supabase?",
    answer:
      "Yes, in single-browser mode. Without Supabase environment variables, Mainpot stores game data in that browser’s local storage. That mode does not provide accounts, Realtime, or cross-device synchronization.",
  },
  {
    question: "Is Docker required to self-host Mainpot?",
    answer:
      "Docker is required for the bundled local Supabase stack. It is not required for single-browser mode, and a hosted deployment can use a managed Supabase project instead of local containers.",
  },
  {
    question: "Can I run Mainpot on a home server?",
    answer:
      "Yes. The repository includes a Node-based production service example. If other devices will connect, you are responsible for HTTPS, network access, authentication redirects, database security, backups, and updates.",
  },
  {
    question: "Does a self-hosted instance process poker payments?",
    answer:
      "No. Mainpot records the ledger and suggests settlement transfers. It does not hold funds, send money, or connect directly to a bank account.",
  },
  {
    question: "Is the bundled local stack ready to expose to the internet?",
    answer:
      "No. The bundled Supabase stack is designed for local development. An internet-facing instance needs a production database, reviewed row-level security, HTTPS, backups, monitoring, and correctly configured authentication URLs.",
  },
] as const;

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "TechArticle",
      headline: heading,
      description,
      mainEntityOfPage: `${SITE_URL}${path}`,
      image: `${SITE_URL}${path}/opengraph-image`,
      author: { "@type": "Organization", name: author },
      publisher: { "@type": "Organization", name: "Mainpot" },
    },
    {
      "@type": "FAQPage",
      mainEntity: faqs.map((faq) => ({
        "@type": "Question",
        name: faq.question,
        acceptedAnswer: { "@type": "Answer", text: faq.answer },
      })),
    },
  ],
};

const sectionHeading =
  "text-3xl font-semibold tracking-[-0.035em] text-gray-950 sm:text-4xl";

export default function SelfHostPage() {
  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <SiteNav />
      <main tabIndex={-1} id="main-content">
        <section className={`${styles.frame} pt-8 sm:pt-14`}>
          <PublicHeading title={heading}>
            <p>Mainpot can run privately in one browser, as a complete local stack, or as a shared deployment connected to infrastructure you control.</p>
          </PublicHeading>
          <p className="mt-4 max-w-2xl text-base leading-7 text-gray-700">
            You control where the game records live. For a shared instance, you also manage security, availability, backups, and upgrades.
          </p>
          <div className={`${styles.links} mt-3`}>
            <a href={setupGuideUrl} target="_blank" rel="noreferrer" className={styles.primary}>Open setup guide</a>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer">Source and MIT License</a>
            <Link href="/create">Try the hosted app</Link>
          </div>
        </section>

        <nav aria-label="On this page" className="mx-auto flex max-w-6xl flex-wrap gap-x-6 px-4 pt-6 text-sm font-semibold text-gray-700 sm:px-6">
          <a className="inline-flex min-h-11 items-center underline underline-offset-4" href="#deployment-options">Deployment options</a>
          <a className="inline-flex min-h-11 items-center underline underline-offset-4" href="#quick-start">Quick start</a>
          <a className="inline-flex min-h-11 items-center underline underline-offset-4" href="#hosting-faq">Common questions</a>
        </nav>
        <section id="deployment-options" className="scroll-mt-20 mx-auto w-full max-w-6xl px-4 py-12 sm:px-6 sm:py-20">
          <div className="max-w-3xl">
            <h2 className={sectionHeading}>Deployment options</h2>
            <p className="mt-5 text-base leading-8 text-gray-600">
              All three options use the same Mainpot interface. The difference is where data is stored and whether the game can synchronize across devices.
            </p>
          </div>

          <div className="mt-10 grid gap-4 lg:grid-cols-3">
            {deploymentModels.map((model) => (
              <article key={model.title} className="flex min-w-0 flex-col border-t border-[#d4c9b8] pt-4">
                <h3 className="mt-2 text-xl font-semibold tracking-tight text-gray-950">{model.title}</h3>
                <p className="mt-3 flex-1 text-sm leading-7 text-gray-600">{model.description}</p>
                <dl className="mt-6 border-t border-gray-100 pt-4 text-sm">
                  <div className="flex flex-wrap justify-between gap-x-4">
                    <dt className="text-gray-500">Requires</dt>
                    <dd className="text-right font-medium text-gray-900">{model.needs}</dd>
                  </div>
                  <div className="mt-3 flex flex-wrap justify-between gap-x-4">
                    <dt className="text-gray-500">Start with</dt>
                    <dd className="text-right font-mono text-xs font-semibold text-gray-900">{model.command}</dd>
                  </div>
                </dl>
              </article>
            ))}
          </div>
        </section>

        <section className={`${styles.frame} border-y border-[#d4c9b8] py-8`}>
          <h2 className={sectionHeading}>What runs where</h2>
          <div className="mt-4 max-w-3xl space-y-3 text-base leading-7 text-gray-700">
            <p>Mainpot runs on Next.js 16 and Node.js 22 or later. In a shared deployment, Supabase provides PostgreSQL storage, authentication, and live updates. Players can join rooms as guests.</p>
            <p>In single-browser mode, game records stay in that browser’s local storage. Players send any payments separately using the method the table chooses.</p>
          </div>
        </section>

        <section id="quick-start" className="scroll-mt-20 mx-auto grid w-full max-w-6xl gap-12 px-4 py-12 sm:px-6 sm:py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-16">
          <div className="min-w-0">
            <h2 className={`mt-3 ${sectionHeading}`}>Local quick start</h2>
            <p className="mt-5 text-base leading-8 text-gray-600">
              The default development command starts both the application and its local Supabase services. The first run downloads the required container images and applies the database migrations.
            </p>
            <pre tabIndex={0} role="region" aria-label="Local quick start commands" className="mt-7 max-w-full overflow-x-auto rounded-2xl bg-gray-950 p-5 text-sm leading-7 text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2"><code>{`git clone ${GITHUB_URL}.git
cd mainpot
npm install
npm run dev`}</code></pre>
            <p className="mt-4 text-sm leading-7 text-gray-500">
              On macOS, the project uses OrbStack. Other platforms can use a compatible Docker runtime. No hosted Supabase account is required for the local stack.
            </p>
          </div>

          <div className="min-w-0">
            <h2 className={`mt-3 ${sectionHeading}`}>Running a shared instance</h2>
            <div className="mt-7 space-y-3">
              {[
                "Use a production Supabase project or a hardened PostgreSQL and Supabase deployment.",
                "Link the production Supabase project, run `npx supabase db push`, then verify row-level security policies.",
                "Serve the application over HTTPS and configure authentication redirects for its real domain.",
                "Back up the database, monitor the health endpoint, and plan how updates will be applied.",
                "Keep service-role credentials out of the browser and separate production from development.",
              ].map((item) => (
                <div key={item} className="flex min-w-0 gap-3 rounded-xl border border-gray-200 bg-white p-4">
                  <Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                  <p className="min-w-0 text-sm leading-6 text-gray-700">{item}</p>
                </div>
              ))}
            </div>
            <div className="mt-4 flex min-w-0 gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <AlertTriangle aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
              <p className="min-w-0 text-sm leading-6 text-amber-950">
                Do not expose the bundled local Supabase development stack directly to the public internet.
              </p>
            </div>
          </div>
        </section>

        <section id="hosting-faq" className="scroll-mt-20 border-t border-gray-200 px-4 py-12 sm:px-6 sm:py-20">
          <div className="mx-auto w-full max-w-4xl">
            <h2 className={`mt-3 ${sectionHeading}`}>Common questions</h2>
            <div className="mt-8 border-y border-gray-200">
              {faqs.map((faq, index) => (
                <details key={faq.question} className="group border-b border-gray-200 last:border-0" open={index === 0}>
                  <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-semibold text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2">
                    {faq.question}
                    <span aria-hidden className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-gray-200 text-gray-500 transition group-open:rotate-45 group-open:bg-white">+</span>
                  </summary>
                  <p className="max-w-3xl pb-6 text-sm leading-7 text-gray-600">{faq.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

      </main>
      <SiteFooter page="self-host" />
    </div>
  );
}
