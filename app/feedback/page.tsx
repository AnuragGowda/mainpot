import type { Metadata } from "next";
import Link from "next/link";
import PublicHeading from "@/components/PublicHeading";
import styles from "@/components/public-paper.module.css";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { BUG_REPORT_URL, FEATURE_REQUEST_URL, SUPPORT_EMAIL } from "@/lib/product";

export const metadata: Metadata = {
  title: "Feedback",
  description: "Request a feature, report a bug, or contribute to the open-source poker ledger.",
};

export default function FeedbackPage() {
  const [mailbox, domain] = SUPPORT_EMAIL.split("@");

  return (
    <div className={styles.page}>
      <SiteNav />
      <main tabIndex={-1} id="main-content" className={styles.article}>
        <PublicHeading title="Poker night support" />

        <div className={styles.articleRows}>
          <section aria-labelledby="private-help">
            <h2 id="private-help">Email us privately</h2>
            <p>For help with your table, account, or a payment question, email us directly.</p>
            <div className="mt-3">
              <a href={`mailto:${SUPPORT_EMAIL}`} className={styles.primary}>
                <span>{mailbox}@<wbr />{domain}</span>
              </a>
            </div>
          </section>

          <section aria-labelledby="joining-help">
            <h2 id="joining-help">Joining a table?</h2>
            <p>
              For a shared game, open the host’s invite or <Link href="/join" className="underline underline-offset-4">enter the room code</Link>.
              A one-browser table stays in the browser where the host started it.
            </p>
          </section>

          <section aria-labelledby="public-issues">
            <h2 id="public-issues">Public GitHub issues</h2>
            <p>Keep room links, player names, and payment details out of public issues.</p>
            <div className={styles.links}>
              <a href={BUG_REPORT_URL} target="_blank" rel="noreferrer">Report a bug</a>
              <a href={FEATURE_REQUEST_URL} target="_blank" rel="noreferrer">Request a feature</a>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter page="feedback" />
    </div>
  );
}
