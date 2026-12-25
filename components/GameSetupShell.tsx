import type { ReactNode } from "react";
import SiteNav from "@/components/SiteNav";

interface GameSetupShellProps {
  title: string;
  description?: string;
  contentClassName?: string;
  children: ReactNode;
}

export default function GameSetupShell({
  title,
  description,
  contentClassName,
  children,
}: GameSetupShellProps) {
  return (
    <div className="min-h-screen">
      <SiteNav />
      <main id="main-content" tabIndex={-1} className={`@container mx-auto w-full max-w-lg space-y-4 px-[clamp(16px,4.1vw,24px)] py-5 focus:outline-none sm:space-y-6 sm:py-10 ${contentClassName ?? ""}`}>
        <header className="space-y-1.5">
          <h1 className="app-display-title wrap-anywhere text-2xl @min-[18rem]:text-3xl sm:text-4xl">{title}</h1>
          {description ? <p className="wrap-anywhere text-sm leading-6 text-gray-600 sm:text-base">{description}</p> : null}
        </header>
        {children}
      </main>
    </div>
  );
}
