import { renderPublicShareImage } from "@/components/PublicShareImage";

export default function OpenGraphImage() {
  return renderPublicShareImage({
    heading: "Self-host Mainpot",
    detail: "Run the open-source poker ledger on your own infrastructure.",
    rows: [
      ["Software license", "MIT"],
      ["Single-browser", "Local storage"],
      ["Local full stack", "Docker"],
      ["Shared instance", "Supabase"],
    ],
  });
}
