import Link from "next/link";
import { GITHUB_URL, SUPPORT_URL } from "@/lib/product";
import styles from "./public-paper.module.css";

export default function SiteFooter({ page }: { page?: "home" | "feedback" | "self-host" | "profile" }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.frame}>
        <nav aria-label="Footer navigation" className={styles.links}>
          {page !== "feedback" && <Link href="/feedback">Support &amp; feedback</Link>}
          {page !== "self-host" && <Link href="/self-host">Self-host</Link>}
          {page !== "self-host" && (
            <a href={GITHUB_URL} target="_blank" rel="noreferrer">Source</a>
          )}
          {SUPPORT_URL && <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer">Support Mainpot</a>}
          <span className={styles.legalLinks}>
            {page === "profile" && <Link href="/delete-account">Delete account</Link>}
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </span>
        </nav>
        <p>© {new Date().getFullYear()} Mainpot contributors · MIT License</p>
      </div>
    </footer>
  );
}
