"use client";

import { useEffect, useState } from "react";
import BrandHomeLink from "@/components/BrandHomeLink";

/** The pages outside a game offer one way out: the logo, home. */
export default function SiteNav() {
  const [signOutError, setSignOutError] = useState<string | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("signout") === "unconfirmed") {
      setSignOutError("Sign-out on other devices could not be confirmed. Sign out on those devices too.");
    }
  }, []);

  return (
    <header className="app-site-nav relative top-0! z-30 border-b">
      <div className="mx-auto flex min-h-[64px] w-full max-w-6xl items-center px-[16px] sm:px-[24px]">
        <BrandHomeLink />
      </div>
      {signOutError ? (
        <p role="alert" className="mx-auto max-w-6xl px-4 pb-3 text-sm text-red-700 sm:px-6">{signOutError}</p>
      ) : null}
    </header>
  );
}
