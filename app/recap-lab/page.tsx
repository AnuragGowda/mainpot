import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isRecapLabAvailable } from "./guard";
import RecapLab from "./recap-lab";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Character study",
  robots: { index: false, follow: false },
};

export default function Page() {
  if (!isRecapLabAvailable()) {
    notFound();
  }
  return <RecapLab />;
}
