import Link from "next/link";
import SupportLink from "@/components/SupportLink";
import { SUPPORT_URL } from "@/lib/product";
import styles from "./public-paper.module.css";

export default function SiteFooter({ page }: { page?: "home" | "feedback" | "profile" }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.frame}>
        <nav aria-label="Footer navigation" className={styles.links}>
          {page !== "feedback" && <Link href="/feedback">Feedback</Link>}
          <SupportLink href={SUPPORT_URL}>Support Mainpot</SupportLink>
          <span className={styles.legalLinks}>
            {page === "profile" && <Link href="/delete-account">Delete account</Link>}
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
          </span>
        </nav>
        <p>© {new Date().getFullYear()} Mainpot</p>
      </div>
    </footer>
  );
}
