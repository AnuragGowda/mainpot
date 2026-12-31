import type { ReactNode } from "react";
import styles from "./public-paper.module.css";

export default function PublicHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header>
      <h1 className={styles.title}>{title}</h1>
      {children && <div className={styles.lead}>{children}</div>}
    </header>
  );
}
