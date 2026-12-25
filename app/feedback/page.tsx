import type { Metadata } from "next";
import PublicHeading from "@/components/PublicHeading";
import styles from "@/components/public-paper.module.css";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";
import { BUG_REPORT_URL, FEATURE_REQUEST_URL, GITHUB_URL, SUPPORT_EMAIL } from "@/lib/product";

export const metadata: Metadata = {
  title: "Feedback",
  description: "Request a feature, report a bug, or contribute to the open-source poker ledger.",
};

const options = [
  {
    title: "Request a feature",
    description: "Tell us what would make your next poker night easier.",
    href: FEATURE_REQUEST_URL,
    label: "Request a feature on GitHub",
  },
  {
    title: "Report a bug",
    description: "Share what happened, what you expected, and how to reproduce it.",
    href: BUG_REPORT_URL,
    label: "Report a bug on GitHub",
  },
];

export default function FeedbackPage() {
  return (
    <div className={styles.page}>
      <SiteNav />
      <main tabIndex={-1} id="main-content" className={styles.article}>
        <PublicHeading title="Feedback">
          <p>Tell us what went wrong or what would help at your next poker night.</p>
        </PublicHeading>

        <div className={styles.articleRows}>
          <section>
            <h2>Email us</h2>
            <p>For ideas, bugs, or private account and game-access help. No GitHub account needed.</p>
            <div className={styles.links}>
              <a href={`mailto:${SUPPORT_EMAIL}`}><span>{SUPPORT_EMAIL.split("@")[0]}@<wbr />{SUPPORT_EMAIL.split("@")[1]}</span></a>
            </div>
          </section>
          {options.map(({ title, description, href, label }) => (
            <section key={title}>
              <h2>{title}</h2>
              <p>{description}</p>
              <div className={styles.links}><a href={href} target="_blank" rel="noreferrer">{label}</a></div>
            </section>
          ))}
          <section>
            <h2>Contribute code</h2>
            <div className={styles.links}><a href={GITHUB_URL} target="_blank" rel="noreferrer">Browse the source on GitHub</a></div>
          </section>
        </div>
      </main>
      <SiteFooter page="feedback" />
    </div>
  );
}
