import type { ReactNode } from "react";
import AcePeek from "./AcePeek";
import PublicHeading from "./PublicHeading";
import SiteFooter from "./SiteFooter";
import SiteNav from "./SiteNav";
import styles from "./public-paper.module.css";

/** A page with one thing to say and what to do about it: not found, closed, failed to load. */
export default function PlainScreen({ title, ace = false, actions, children }: {
  title: string;
  ace?: boolean;
  /** Buttons or links wearing `styles.primary` or `styles.secondary`. */
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className={styles.page}>
      <SiteNav />
      {ace ? <div className="flex justify-center"><AcePeek spot="top" /></div> : null}
      <main id="main-content" tabIndex={-1} className={styles.article}>
        <PublicHeading title={title}>{children}</PublicHeading>
        <div className={styles.actions}>{actions}</div>
      </main>
      <SiteFooter />
    </div>
  );
}
