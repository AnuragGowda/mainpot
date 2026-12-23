import { renderPublicShareImage } from "@/components/PublicShareImage";
import { formatCurrency } from "@/lib/format";
import { examplePayments } from "@/lib/settlement-example";

export default function OpenGraphImage() {
  return renderPublicShareImage({
    heading: "Poker settlement calculator",
    detail: "Add buy-ins, rebuys and final stacks to see who pays whom.",
    rows: [
      ["Payment list", "Example"],
      ...examplePayments.map(({ from, to, amount }) => [`${from} → ${to}`, formatCurrency(amount)] as const),
    ],
  });
}
