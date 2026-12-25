import Link from "next/link";
import { GITHUB_URL, SUPPORT_URL } from "@/lib/product";
import styles from "./public-paper.module.css";

export default function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.frame}>
        <nav aria-label="Footer navigation" className={styles.links}>
          <Link href="/#home-help">Help</Link>
          <Link href="/feedback">Feedback</Link>
          <Link href="/poker-night-planner">Planner</Link>
          <Link href="/poker-settlement-calculator">Calculator</Link>
          <Link href="/self-host">Self-host</Link>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer">Source</a>
          {SUPPORT_URL && <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">Support Mainpot</a>}
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </nav>
        <p>© {new Date().getFullYear()} Mainpot contributors · MIT License</p>
      </div>
    </footer>
  );
}
