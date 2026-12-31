import type { ReactNode } from "react";
import PublicHeading from "./PublicHeading";
import styles from "./public-paper.module.css";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";

interface LegalPageProps {
  title: string;
  intro: string;
  effective?: string;
  children: ReactNode;
}

export default function LegalPage({ title, intro, effective = "August 30, 2026", children }: LegalPageProps) {
  return (
    <div className={styles.page}>
      <SiteNav />
      <main tabIndex={-1} id="main-content" className={styles.article}>
        <PublicHeading title={title}><p>{intro}</p></PublicHeading>
        <p className="mt-4 text-sm text-gray-500">Effective {effective}</p>
        <article className="mt-8 space-y-8 border-t border-[#d4c9b8] pt-6 text-base leading-7 text-gray-700">
          {children}
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-lg font-semibold text-gray-950">{title}</h2>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}
