import type { Metadata } from "next";
import HomePageBody from "@/components/home/HomePageBody";

export const metadata: Metadata = { alternates: { canonical: "/" }, robots: { index: false } };

/** The home of a signed-in person. The proxy serves it at "/". */
export default function SignedInHomePage() {
  return <HomePageBody account />;
}
