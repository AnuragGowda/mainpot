"use client";

import { Copy, ExternalLink } from "lucide-react";
import Button from "@/components/ui/Button";
import Sheet from "@/components/ui/Sheet";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { formatMoney } from "@/lib/format";
import { buildVenmoPaymentUrl, buildZellePaymentText, type PlayerPaymentHandles } from "@/lib/payment-links";

/** The recipient's saved Venmo or Zelle contact. */
export default function PaymentDetailsDialog({ recipient, amount, handles, onClose }: {
  recipient: string;
  amount: number;
  handles: PlayerPaymentHandles;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const venmoUrl = handles.venmo ? buildVenmoPaymentUrl(handles.venmo, amount) : null;
  const zelleText = handles.zelle ? buildZellePaymentText(handles.zelle, amount) : null;
  return (
    <Sheet title={recipient} onClose={onClose}>
      <p className="mt-1 mb-4 text-gray-600">{formatMoney(amount)} due</p>
      <div className="grid gap-2">
        {venmoUrl ? (
          <a href={venmoUrl} target="_blank" rel="noreferrer" className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#006FCC] px-4 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2">
            Pay with Venmo <ExternalLink aria-hidden size={16} />
          </a>
        ) : null}
        {zelleText ? (
          <Button variant="secondary" fullWidth className="h-12!" leftIcon={<Copy aria-hidden size={16} />} onClick={() => {
            void copyText(zelleText)
              .then(() => toast("Zelle details copied", "success"))
              .catch(() => toast("Could not copy Zelle details", "error"));
          }}>
            Copy Zelle details
          </Button>
        ) : null}
      </div>
    </Sheet>
  );
}
