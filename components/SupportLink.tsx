"use client";

import { useInAndroidApp } from "@/lib/android-app";

/** The optional tip link. Never shown inside the Android app. */
export default function SupportLink({ href, className, children }: {
  href: string | null;
  className?: string;
  children: string;
}) {
  const inApp = useInAndroidApp();
  return href && !inApp ? <a href={href} target="_blank" rel="noopener noreferrer" className={className}>{children}</a> : null;
}
