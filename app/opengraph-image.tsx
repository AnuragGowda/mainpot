import { renderPublicShareImage } from "@/components/PublicShareImage";

export default function OpenGraphImage() {
  return renderPublicShareImage({
    heading: "Home poker buy-in tracker",
    detail: "Free and open source. Host a cash game as a guest.",
    rows: [
      ["Game ledger", "Host view"],
      ["Rebuy", "Needs approval"],
      ["Entries", "Review and correct"],
      ["End of game", "Settle up"],
    ],
  });
}
