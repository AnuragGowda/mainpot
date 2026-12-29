import type { Metadata } from "next";
import type { ReactNode } from "react";
import BrandHomeLink from "@/components/BrandHomeLink";

export const metadata: Metadata = { title: "Game room" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <header className="app-room-brand border-b">
        <div className="mx-auto flex w-full max-w-3xl px-[16px] sm:px-6">
          <BrandHomeLink prefetch={false} />
        </div>
      </header>
      {children}
    </>
  );
}
