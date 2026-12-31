import { renderPublicShareImage } from "@/components/PublicShareImage";

export const dynamic = "force-static";

/** One picture for every game, so a preview says nothing about the table. */
export function GET() {
  return renderPublicShareImage({
    heading: ["Join the", "poker game"],
    detail: ["Tap to join. No app, no sign-up."],
    pose: "glad",
  });
}
