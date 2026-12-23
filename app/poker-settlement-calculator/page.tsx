import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import SettlementCalculator from "@/components/SettlementCalculator";
import SettlementWalkthrough from "@/components/SettlementWalkthrough";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { formatCurrency, formatSignedNet } from "@/lib/format";
import { examplePaymentSummary, examplePayments, settlementExample } from "@/lib/settlement-example";
import { publicShareMetadata, SITE_URL } from "@/lib/site";

const path = "/poker-settlement-calculator";
const title = "Poker Settlement Calculator";
const heading = "Poker settlement calculator";
const description = "Free poker settlement calculator for home games. Enter buy-ins, rebuys and final stacks, check for mismatches, and see who pays whom.";
const author = "Mainpot contributors";

export const metadata: Metadata = {
  title,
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
  ...publicShareMetadata(path, `${title} | Mainpot`, description, "Mainpot poker settlement calculator showing the five-player example’s payment list."),
};

const navigation = [
  ["Buy-ins and cash-outs", "overview"],
  ["Cash already collected", "cash-handling"],
  ["Walkthrough", "walkthrough"],
  ["Worked example", "example"],
  ["Net results", "net-results"],
  ["Payment list", "payments"],
  ["Special cases", "edge-cases"],
  ["Questions", "faq"],
] as const;

const faqs = [
  {
    question: "Do rebuys and add-ons count as buy-ins?",
    answer: "Yes. Add the opening buy-in, rebuys and add-ons for each player. Enter that total under Money in.",
  },
  {
    question: "How do I calculate a poker cash-out?",
    answer: "Count chips at their cash value. For example, multiply each chip denomination by the number of chips of that denomination and add the values. Enter the result as the final stack. Enter zero for a player who lost all their chips.",
  },
  {
    question: "What if final stacks and buy-ins disagree?",
    answer: "Recheck the amounts first. In the five-player example, adding Casey’s missing $10.00 add-on brings both totals to $310.00. If the table agrees to split an unresolved difference, choose a method to preview the adjusted payments.",
  },
  {
    question: "Who pays whom in the five-player example?",
    answer: examplePaymentSummary,
  },
  {
    question: "What if the host already collected the buy-ins in cash?",
    answer: "If all buy-ins are in a cash bank and nobody has been paid yet, reconcile that bank against all final stacks. Pay each player the full value of their stack from the bank. In the example, Morgan receives $132.25 from the bank.",
  },
  {
    question: "What if one player fronts a rebuy for someone else?",
    answer: "Count the bank chips toward the recipient’s buy-ins and track any outstanding advance separately. The worksheet assumes each player covers their own buy-ins. A private chip sale adds no money to the game bank.",
  },
  {
    question: "Does Mainpot hold or send the money?",
    answer: "No. The worksheet suggests transfers. Players make the actual payments, and the worksheet saves no entries.",
  },
] as const;

const structuredData = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Article",
      headline: heading,
      description,
      mainEntityOfPage: `${SITE_URL}${path}`,
      image: `${SITE_URL}${path}/opengraph-image`,
      author: { "@type": "Organization", name: author },
      publisher: { "@type": "Organization", name: "Mainpot" },
    },
    {
      "@type": "FAQPage",
      mainEntity: faqs.map(({ question, answer }) => ({
        "@type": "Question",
        name: question,
        acceptedAnswer: { "@type": "Answer", text: answer },
      })),
    },
  ],
};

const section = "space-y-4 scroll-mt-24 border-t border-gray-200 pt-8 sm:pt-10";
const sectionHeading = "text-2xl font-semibold tracking-tight text-gray-950 sm:text-3xl";
const prose = "text-base leading-7 text-gray-700";
const textLink = "font-semibold text-gray-900 underline decoration-gray-400 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gray-950";

export default function PokerSettlementCalculatorPage() {
  return (
    <div className="min-h-screen overflow-x-clip bg-[var(--ante-canvas)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <SiteNav />
      <main tabIndex={-1} id="main-content">
        <section className="px-4 pb-2 pt-6 sm:px-6 sm:pt-10">
          <div className="mx-auto w-full max-w-6xl">
            <h1 className="text-3xl font-semibold tracking-tight text-gray-950 sm:text-5xl">{heading}</h1>
            <p className="mt-3 max-w-3xl text-base leading-7 text-gray-700">
              Add each player’s buy-ins, rebuys and add-ons under Money in. Enter the cash value of their final chips to see who pays whom. Free to use without an account.
            </p>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-600">
              Use the worksheet when the table settles all wins and losses at the end. For buy-ins collected up front, see <a href="#cash-handling" className={textLink}>how to pay out from the bank</a>.
            </p>
            <a href="#overview" className={`mt-1 inline-flex min-h-11 items-center text-sm ${textLink}`}>
              How settlement works <span aria-hidden="true" className="ml-1">↓</span>
            </a>
          </div>
        </section>

        <SettlementCalculator />

        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:px-6 md:py-14 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-14">
          <nav aria-label="On this page" className="self-start lg:sticky lg:top-28">
            <p className="text-sm font-semibold text-gray-950">On this page</p>
            <ul className="mt-2 grid grid-cols-2 gap-x-3 lg:grid-cols-1 lg:border-l lg:border-gray-300 lg:pl-4">
              {navigation.map(([label, id]) => (
                <li key={id}>
                  <a href={`#${id}`} className="inline-flex min-h-11 items-center text-sm text-gray-700 hover:text-gray-950 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950">{label}</a>
                </li>
              ))}
            </ul>
          </nav>

          <article className="min-w-0 space-y-10 sm:space-y-14">
            <section id="overview" className="scroll-mt-24 space-y-4">
              <h2 className={sectionHeading}>How to total buy-ins and cash-outs</h2>
              <p className="text-sm text-gray-600">By {author}</p>
              <p className={prose}>
                Add the opening buy-in, every rebuy and any add-ons for each player. For cash-outs, count each denomination of chips, multiply by its cash value and add the values. Enter zero when a player finishes with no chips.
              </p>
              <p className={prose}>
                Compare total buy-ins with total cash-outs. A mismatch can mean a missing purchase, a miscounted stack or an incorrect chip value. Fix entries you can verify before agreeing to any adjustment.
              </p>
            </section>

            <section id="cash-handling" className={section}>
              <h2 className={sectionHeading}>Cash collected up front or settled at the end</h2>
              <p className={prose}>
                <strong className="text-gray-950">Deferred buy-ins.</strong> When nobody has paid yet and each player covers their own buy-ins, use the worksheet’s payment list. A player with $40.00 in buy-ins and $132.25 in chips, like Morgan below, receives the $92.25 difference.
              </p>
              <p className={prose}>
                <strong className="text-gray-950">Cash already in the bank.</strong> If the host collected all $310.00 in buy-ins and nobody has cashed out yet, the host pays each player the full value of their chips. Morgan gets $132.25 from the bank. Sending the net payment list would count the buy-ins a second time.
              </p>
              <p className={prose}>
                If the table mixed cash and deferred buy-ins, or paid anyone early, reconcile what has already moved and what the bank still owes before sending payments.
              </p>
            </section>

            <section id="walkthrough" className={section}>
              <h2 className={sectionHeading}>Follow the five-player settlement</h2>
              <SettlementWalkthrough />
            </section>

            <section id="example" className={section}>
              <h2 className={sectionHeading}>A missing $10.00 add-on</h2>
              <p className={prose}>
                In a $0.25/$0.50 game, Alex and Sam each rebuy for $40.00, Jordan adds $20.00, and Casey adds $10.00. Casey’s add-on is missing from the ledger, so buy-ins show $300.00 while final stacks total $310.00.
              </p>
              <p className={prose}>
                The host confirms Casey’s add-on and updates Casey’s buy-ins to $50.00. Both totals now match at $310.00. The worksheet starts with this corrected ledger. Change Casey’s Money in to $40.00 to see how the mismatch holds payments.
              </p>
              <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                <p className="border-b border-gray-200 px-4 py-3 text-sm text-gray-600 sm:hidden">Scroll sideways to see all amounts.</p>
                <div role="region" aria-label="Corrected game ledger" tabIndex={0} className="overflow-x-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gray-950">
                  <table className="w-full min-w-[32rem] text-left text-sm tabular-nums">
                    <caption className="sr-only">Corrected game ledger</caption>
                    <thead className="bg-gray-50">
                      <tr>
                        <th scope="col" className="p-3">Player</th>
                        <th scope="col" className="p-3">Purchases</th>
                        <th scope="col" className="p-3 text-right">Total in</th>
                        <th scope="col" className="p-3 text-right">Cash-out</th>
                        <th scope="col" className="p-3 text-right">Net</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {settlementExample.map(({ playerId, name, purchases, moneyIn, cashOut, net }) => (
                        <tr key={playerId}>
                          <th scope="row" className="p-3 font-semibold">{name}</th>
                          <td className="whitespace-nowrap p-3 text-gray-700">{purchases.map(formatCurrency).join(" + ")}</td>
                          <td className="p-3 text-right">{formatCurrency(moneyIn)}</td>
                          <td className="p-3 text-right">{formatCurrency(cashOut)}</td>
                          <td className="p-3 text-right font-semibold">{formatSignedNet(net)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="border-t border-gray-200 bg-gray-50">
                      <tr>
                        <th scope="row" colSpan={2} className="p-3">Totals</th>
                        <td className="p-3 text-right">$310.00</td>
                        <td className="p-3 text-right">$310.00</td>
                        <td className="p-3 text-right">$0.00</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </section>

            <section id="net-results" className={section}>
              <h2 className={sectionHeading}>Calculate each player’s net result</h2>
              <p className="rounded-xl border border-gray-200 bg-white p-4 font-mono text-sm font-semibold sm:text-base">Final cash-out − total buy-ins = net result</p>
              <p className={prose}>
                Positive balances receive money, negative balances owe money, and zero balances are settled. Morgan’s $132.25 cash-out minus $40.00 in buy-ins gives a $92.25 win.
              </p>
            </section>

            <section id="payments" className={section}>
              <h2 className={sectionHeading}>Four payments settle this example</h2>
              <p className={prose}>Alex, Casey and Sam pay the two winners a combined $132.75. Each balance reaches zero after the four transfers.</p>
              <ol className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white px-4">
                {examplePayments.map(({ from, to, amount, fromPlayerId, toPlayerId }) => (
                  <li key={`${fromPlayerId}-${toPlayerId}`} className="flex items-center justify-between gap-4 py-3.5 text-sm">
                    <span className="flex items-center gap-2 font-semibold">
                      {from}<ArrowRight aria-hidden className="h-4 w-4 text-gray-500" /><span className="sr-only"> pays </span>{to}
                    </span>
                    <span className="font-semibold tabular-nums">{formatCurrency(amount)}</span>
                  </li>
                ))}
              </ol>
            </section>

            <section id="edge-cases" className={section}>
              <h2 className={sectionHeading}>When the ledger needs another pass</h2>
              <ul className="space-y-3 text-sm leading-6 text-gray-700">
                <li><strong className="text-gray-950">A cash-out is missing.</strong> Leave the field blank until you know the amount. Zero means that player has no chips to cash out.</li>
                <li><strong className="text-gray-950">The totals differ by cents.</strong> Recheck chip denominations and enter amounts to the same cent precision. If the table agrees to split the difference, preview who absorbs it before sending payments.</li>
              </ul>
            </section>

            <section id="faq" className={section}>
              <h2 className={sectionHeading}>Poker settlement questions</h2>
              <div className="divide-y divide-gray-200 border-y border-gray-200">
                {faqs.map(({ question, answer }) => (
                  <details key={question} className="group">
                    <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold text-gray-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950">
                      {question}
                      <span aria-hidden className="shrink-0 text-lg text-gray-600 transition group-open:rotate-45">+</span>
                    </summary>
                    <p className="pb-5 text-sm leading-6 text-gray-700">{answer}</p>
                  </details>
                ))}
              </div>
            </section>

            <section className="flex flex-col gap-4 rounded-2xl border border-gray-200 bg-white p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
              <div>
                <h2 className="text-xl font-semibold text-gray-950">Keep a ledger for your next game</h2>
                <p className="mt-2 text-sm leading-6 text-gray-700">Host as a guest and record buy-ins as they happen.</p>
              </div>
              <Link href="/create" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-gray-950 px-5 text-sm font-semibold text-white hover:bg-gray-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950">
                Start a game
              </Link>
            </section>
          </article>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
