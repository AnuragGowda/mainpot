import type { Metadata } from "next";
import HomePageBody from "@/components/home/HomePageBody";
import { HOME_DESCRIPTION as description, publicShareMetadata } from "@/lib/site";

const title = "Enjoy poker night. We’ll keep track. | Mainpot home poker buy-in tracker";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/" },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  ...publicShareMetadata("/", title, description, "Mainpot home poker buy-in tracker: enjoy poker night, we’ll keep track."),
};

export default function HomePage() {
  return <HomePageBody />;
}
