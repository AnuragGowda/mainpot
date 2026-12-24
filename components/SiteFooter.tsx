import Link from "next/link";
import { Code2, Coffee } from "lucide-react";
import { GITHUB_URL, SUPPORT_URL } from "@/lib/product";
import SuitIcon from "@/components/SuitIcon";

export default function SiteFooter() {
  const footerLink = "inline-flex min-h-11 items-center transition hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2";

  return (
    <footer className="relative border-t border-gray-200 bg-white/60 px-4 py-8 text-sm text-gray-500 backdrop-blur-sm">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3 md:items-center">
          <span aria-hidden="true" className="grid h-12 w-10 shrink-0 place-items-center rounded-lg border border-gray-200 bg-white text-gray-900 shadow-sm sm:h-8 sm:w-7 sm:rounded-md"><SuitIcon className="h-5 w-5 sm:h-3.5 sm:w-3.5" suit="spade" /></span>
          <div className="min-w-0">
            <p className="font-medium text-gray-700">The shared ledger for home poker.</p>
            <p className="mt-1 max-w-prose wrap-anywhere text-xs">© {new Date().getFullYear()} Mainpot contributors · Open source under the MIT License · Hosted or self-hosted.</p>
          </div>
        </div>
        <nav aria-label="Footer navigation" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-x-4 text-left wrap-anywhere sm:flex sm:flex-wrap sm:items-center sm:gap-x-5">
          <Link href="/poker-settlement-calculator" className={footerLink}>Settlement calculator</Link>
          <Link href="/poker-night-planner" className={footerLink}>Poker night planner</Link>
          <Link href="/self-host" className={footerLink}>Self-host</Link>
          <Link href="/feedback" className={footerLink}>Feedback</Link>
          <Link href="/terms" className={footerLink}>Terms</Link>
          <Link href="/privacy" className={footerLink}>Privacy</Link>
          <a href={GITHUB_URL} target="_blank" rel="noreferrer" className={`${footerLink} gap-1.5`}>
            <Code2 aria-hidden size={16} /> Open source
          </a>
          {SUPPORT_URL ? (
            <a href={SUPPORT_URL} target="_blank" rel="noopener noreferrer" className={`${footerLink} gap-1.5`}>
              <Coffee aria-hidden size={16} className="shrink-0" />
              <span>Support Mainpot<span className="sr-only"> (opens in a new tab)</span></span>
            </a>
          ) : null}
        </nav>
      </div>
    </footer>
  );
}
