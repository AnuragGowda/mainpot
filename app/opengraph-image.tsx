import { renderPublicShareImage } from "@/components/PublicShareImage";

export default function OpenGraphImage() {
  return renderPublicShareImage({
    heading: "Enjoy poker night. We’ll keep track.",
    detail: "Free home poker buy-in tracker. No app, no sign-up.",
  });
}
