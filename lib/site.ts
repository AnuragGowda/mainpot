import type { Metadata } from "next";

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL ?? "https://mainpot.app"
).replace(/\/$/, "");

export const SHARE_IMAGE_SIZE = { width: 1200, height: 630 };

/** Leave `path` out for pages that inherit this, or their previews would point at another page. */
export function publicShareMetadata(path: string | undefined, title: string, description: string, alt: string, file = "/share/home.png"): Pick<Metadata, "openGraph" | "twitter"> {
  const image = { url: file, ...SHARE_IMAGE_SIZE, alt };
  return {
    openGraph: { type: "website", siteName: "Mainpot", url: path, title, description, images: [image] },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export const HOME_DESCRIPTION = "Enjoy poker night, we’ll keep track. A free, open-source home poker buy-in tracker: track buy-ins, count chips and settle up. No app needed, no sign-up.";

const INVITE_DESCRIPTION = "Tap to join. No app, no sign-up.";

/** For /join and game links. It never names the game, its players or amounts: anyone with the link can fetch it. */
export const INVITE_METADATA: Metadata = {
  description: INVITE_DESCRIPTION,
  ...publicShareMetadata(undefined, "Join the poker game", INVITE_DESCRIPTION, "Ace, the Mainpot card: join the poker game.", "/share/invite.png"),
};
