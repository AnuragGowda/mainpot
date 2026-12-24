import type { ReactNode } from "react";
import SiteNav from "@/components/SiteNav";
import styles from "./GameSetupShell.module.css";

interface GameSetupShellProps {
  title: string;
  description?: string;
  children: ReactNode;
}

export default function GameSetupShell({
  title,
  description,
  children,
}: GameSetupShellProps) {
  return (
    <div className={`${styles.shell} min-h-screen bg-(--ante-canvas)`}>
      <SiteNav />
      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-lg space-y-4 px-[clamp(16px,4.1vw,24px)] py-5 focus:outline-none sm:space-y-6 sm:py-10">
        <header className="space-y-1.5">
          <h1 className="text-3xl font-semibold tracking-tight text-gray-950 sm:text-4xl">{title}</h1>
          {description ? <p className="text-sm leading-6 text-gray-600 sm:text-base">{description}</p> : null}
        </header>
        {children}
      </main>
    </div>
  );
}
