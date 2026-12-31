import type { ReactNode } from "react";
import AceScene from "./AceScene";
import PublicHeading from "./PublicHeading";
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
      <main id="main-content" tabIndex={-1} className={styles.article}>
        <PublicHeading title={title}>{children}</PublicHeading>
        <div className={styles.actions}>{actions}</div>
      </main>
      {ace ? <AceScene pose="neutral" /> : null}
    </div>
  );
}
