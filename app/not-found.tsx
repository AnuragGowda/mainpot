import AcePeek from "@/components/AcePeek";
import PublicHeading from "@/components/PublicHeading";
import styles from "@/components/public-paper.module.css";
import Link from "next/link";
import SiteNav from "@/components/SiteNav";
import SiteFooter from "@/components/SiteFooter";

export default function NotFound() {
  return (
    <div className={styles.page}>
      <SiteNav />
      <div className="flex justify-center"><AcePeek spot="top" /></div>
      <main id="main-content" tabIndex={-1} className={styles.article}>
        <PublicHeading title="Page not found">
          <p>Check the link, or join a game with its six-character code.</p>
        </PublicHeading>
        <div className={styles.actions}>
          <Link href="/join" className={styles.primary}>Join a game</Link>
          <Link href="/" className={styles.secondary}>Back home</Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
