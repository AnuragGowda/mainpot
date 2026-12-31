import { renderPublicShareImage } from "@/components/PublicShareImage";

export const dynamic = "force-static";

export function GET() {
  return renderPublicShareImage({
    heading: ["Enjoy poker night.", "We’ll keep track."],
    detail: ["Buy-ins, chip counts, who owes who.", "Free. No app needed, no sign-up."],
    pose: "neutral",
  });
}
