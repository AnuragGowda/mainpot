"use client";

import { useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { setEarlyCashOutPaymentStatus, setSettlementPaymentStatus } from "./payments";
import type { SettlementPaymentTransfer } from "./settlement";

/**
 * Marks payments one save at a time. `save` resolves to those that were saved,
 * none while another save is running; `onSaved` runs after each.
 */
export function useMarkPayments(gameId: string, onSaved: (payment: SettlementPaymentTransfer, marked: boolean) => void) {
  const { toast } = useToast();
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);

  async function save(payments: SettlementPaymentTransfer[], marked: boolean) {
    const saved: SettlementPaymentTransfer[] = [];
    if (busy.current) return saved;
    busy.current = true;
    setSaving(true);
    try {
      for (const payment of payments) {
        if (payment.earlyCashOut) await setEarlyCashOutPaymentStatus(payment.earlyCashOut, payment.transfer, marked);
        else await setSettlementPaymentStatus(gameId, payment.mode, payment.transfer, marked);
        saved.push(payment);
        onSaved(payment, marked);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not update payment.", "error");
    } finally {
      busy.current = false;
      setSaving(false);
    }
    return saved;
  }

  return { saving, save };
}
