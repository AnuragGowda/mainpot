import Link from "next/link";
import SignInForm from "@/components/SignInForm";
import SiteNav from "@/components/SiteNav";
import AceScene from "@/components/AceScene";
import { isSupabaseConfigured } from "@/lib/supabase";

export default function SignInPage() {
  return (
    <div className="flex min-h-[calc(100dvh-var(--safe-area-top))] flex-col bg-white">
      <SiteNav />
      <main tabIndex={-1} id="main-content" className="mx-auto w-full max-w-md px-5 py-6 wrap-anywhere sm:py-12 lg:max-w-[32rem] lg:pt-[9vh]">
        {isSupabaseConfigured ? <SignInForm /> : (
          <div className="text-center">
            <h1 className="app-display-title text-2xl">Accounts are off in local mode</h1>
            <p className="mt-2 text-sm leading-6 text-gray-600">
              You can track a game on this device without signing in. Accounts and live sync need a connected setup.
            </p>
            <Link href="/create" className="app-primary-action mt-7 inline-flex min-h-11 w-full items-center justify-center rounded-lg px-4 text-sm font-medium transition">
              Start a game
            </Link>
          </div>
        )}
      </main>
      <AceScene pose="lean" />
    </div>
  );
}
