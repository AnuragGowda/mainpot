import type { Metadata } from "next";
import type { ReactNode } from "react";
import { INVITE_METADATA } from "@/lib/site";

export const metadata: Metadata = { ...INVITE_METADATA, title: "Join a game" };

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
