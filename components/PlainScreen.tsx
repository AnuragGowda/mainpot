import type { ReactNode } from "react";
import Ace from "./Ace";
import PublicHeading from "./PublicHeading";
import SiteNav from "./SiteNav";
import styles from "./public-paper.module.css";

/** A page with one thing to say and what to do about it: not found, closed, failed to load. */
export default function PlainScreen({ title, actions, children }: {
  title: string;
  /** Buttons or links wearing `styles.primary` or `styles.secondary`. */
  actions: ReactNode;
  children: ReactNode;
}) {
  // By title, so a screen gets its mood by saying what it is.
  const pose = title === "This table is closed" ? "sleep" : title.endsWith("not found") ? "around" : "worry";
  return (
    <div className={`${styles.page} ${styles.quiet}`}>
      <SiteNav />
      {/* In the middle, as while waiting for the host. */}
      <main id="main-content" tabIndex={-1} className="mx-auto flex w-full max-w-md flex-col items-center justify-center px-5 pt-6 pb-24 text-center">
        <div className="mb-5 flex w-full justify-center border-b border-(--ante-border)">
          <Ace pose={pose} className="h-[150px] w-[131px] shrink-0" />
        </div>
        <PublicHeading title={title}>{children}</PublicHeading>
        <div className={`${styles.actions} justify-center`}>{actions}</div>
      </main>
    </div>
  );
}
