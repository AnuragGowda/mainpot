import type { Metadata } from "next";

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://mainpot.app"
).replace(/\/$/, "");

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

export function publicShareMetadata(path: string, title: string, description: string, alt: string): Pick<Metadata, "openGraph" | "twitter"> {
  const image = { url: `${path === "/" ? "" : path}/opengraph-image`, ...SHARE_IMAGE_SIZE, alt };
  return {
    openGraph: { type: "website", siteName: "Mainpot", url: path, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export const HOME_DESCRIPTION = "Enjoy poker night, we’ll keep track. A free, open-source home poker buy-in tracker: track buy-ins, count chips and settle up. No app needed, no sign-up.";
