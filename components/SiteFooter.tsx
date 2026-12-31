import Link from "next/link";
import SupportLink from "@/components/SupportLink";
import { SUPPORT_URL } from "@/lib/product";
import styles from "./public-paper.module.css";

/** Only on the homepage. */
export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <nav aria-label="Footer navigation" className={styles.links}>
        <Link href="/feedback">Feedback</Link>
        <SupportLink href={SUPPORT_URL}>Support Mainpot</SupportLink>
        <span className={styles.legalLinks}>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </span>
      </nav>
      <p>© {new Date().getFullYear()} Mainpot</p>
    </footer>
  );
}
