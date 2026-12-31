import type { Metadata } from "next";
import Landing, { type Version } from "@/components/home/Landing";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Three landing page tries, to choose from. Nothing links here. */
export const dynamicParams = false;
export const generateStaticParams = () => ["a", "b", "c"].map((version) => ({ version }));

export default async function LandingTryPage({ params }: { params: Promise<{ version: string }> }) {
  return <Landing version={(await params).version as Version} />;
}
