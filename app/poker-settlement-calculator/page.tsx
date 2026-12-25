import PublicHeading from "@/components/PublicHeading";
import styles from "@/components/public-paper.module.css";
import guide from "@/components/calculator-guide.module.css";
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
  ["How settlement works", "overview"],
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

const section = guide.section;
const sectionHeading = guide.heading;
const prose = "text-base leading-7 text-gray-700";
const textLink = "font-semibold text-gray-900 underline decoration-gray-400 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gray-950";

export default function PokerSettlementCalculatorPage() {
  return (
    <div className={styles.page}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <div className="contents print:hidden"><SiteNav /></div>
      <main tabIndex={-1} id="main-content">
        <section className="px-[clamp(16px,4vw,24px)] pb-1 pt-[clamp(18px,4vw,40px)]">
          <div className="mx-auto w-full max-w-6xl">
            <PublicHeading title={heading}>
              <p>
                Enter each player’s buy-ins, rebuys, add-ons and final stack value to see who pays whom.
              </p>
            </PublicHeading>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-gray-600 print:hidden">
              If the host already collected the buy-ins, see <a href="#cash-handling" className={textLink}>how to pay out from the cash bank</a>.
            </p>
          </div>
        </section>

        <SettlementCalculator />

        <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:px-6 md:py-14 lg:grid-cols-[12rem_minmax(0,1fr)] lg:gap-14 print:hidden">
          <nav aria-label="On this page" className="self-start lg:sticky lg:top-28">
            <p className="text-sm font-semibold text-gray-950">On this page</p>
            <ul className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-3 lg:grid-cols-1 lg:border-l lg:border-gray-300 lg:pl-4">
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
                In a $0.25/$0.50 game, Alex and Sam each rebuy for $40.00, Jordan adds $20.00, and Casey adds $10.00. The first count leaves Casey’s add-on off the sheet.
              </p>
              <dl className={guide.comparison}>
                <div><dt>Recorded buy-ins</dt><dd>$300.00</dd></div>
                <div><dt>Missing add-on</dt><dd>+$10.00</dd></div>
                <div><dt>Corrected buy-ins</dt><dd>$310.00</dd></div>
                <div><dt>Final stacks</dt><dd>$310.00</dd></div>
              </dl>
              <p className={prose}>
                The host confirms the add-on and corrects Casey’s buy-ins from $40.00 to $50.00. The worksheet loads the corrected ledger. Change Casey’s Money in to $40.00 to see the $10.00 mismatch.
              </p>
              <div className={guide.tableWrap}>
                <table role="table" className={guide.ledger}>
                  <caption className="pb-2 text-left text-sm font-semibold">Corrected game ledger</caption>
                  <thead>
                    <tr>
                      <th scope="col">Player</th>
                      <th scope="col">Purchases</th>
                      <th scope="col">Total in</th>
                      <th scope="col">Cash-out</th>
                      <th scope="col">Net</th>
                    </tr>
                  </thead>
                  <tbody role="rowgroup">
                    {settlementExample.map(({ playerId, name, purchases, moneyIn, cashOut, net }) => (
                      <tr key={playerId} role="row">
                        <th scope="row">{name}</th>
                        <td><span data-cell-label aria-hidden="true">Purchases</span>{purchases.map(formatCurrency).join(" + ")}</td>
                        <td><span data-cell-label aria-hidden="true">Total in</span>{formatCurrency(moneyIn)}</td>
                        <td><span data-cell-label aria-hidden="true">Cash-out</span>{formatCurrency(cashOut)}</td>
                        <td><span data-cell-label aria-hidden="true">Net</span>{formatSignedNet(net)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot role="rowgroup">
                    <tr role="row">
                      <th scope="row" colSpan={2}>Totals</th>
                      <td><span data-cell-label aria-hidden="true">Total in</span>$310.00</td>
                      <td><span data-cell-label aria-hidden="true">Cash-out</span>$310.00</td>
                      <td><span data-cell-label aria-hidden="true">Net</span>$0.00</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>

            <section id="net-results" className={section}>
              <h2 className={sectionHeading}>Calculate each player’s net result</h2>
              <p className={guide.formula}>Final cash-out − total buy-ins = net result</p>
              <p className={prose}>
                Positive balances receive money, negative balances owe money, and zero balances are settled. Morgan’s $132.25 cash-out minus $40.00 in buy-ins gives a $92.25 win.
              </p>
            </section>

            <section id="payments" className={section}>
              <h2 className={sectionHeading}>Four payments settle this example</h2>
              <p className={prose}>Alex, Casey and Sam pay the two winners a combined $132.75. Each balance reaches zero after the four transfers.</p>
              <ol className={guide.rows}>
                {examplePayments.map(({ from, to, amount, fromPlayerId, toPlayerId }) => (
                  <li key={`${fromPlayerId}-${toPlayerId}`}>
                    <span className="flex items-center gap-2 font-semibold">
                      {from}<ArrowRight aria-hidden className="h-4 w-4 text-gray-500" /><span className="sr-only"> pays </span>{to}
                    </span>
                    <span className={guide.amount}>{formatCurrency(amount)}</span>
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
              <div className={styles.questions}>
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

            <p className={guide.section}>
              <span><Link href="/create" className={textLink}>Host a game as a guest</Link> to record buy-ins as they happen.</span>
            </p>
          </article>
        </div>
      </main>
      <div className="print:hidden"><SiteFooter /></div>
    </div>
  );
}
