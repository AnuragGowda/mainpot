"use client";

import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { formatCurrency } from "@/lib/format";
import { getPlayerPaymentHandles } from "@/lib/payment-links";
import type { PlayerPaymentHandles } from "@/lib/payment-links";
import { setEarlyCashOutPaymentStatus, setSettlementPaymentStatus, settlementPaymentKey } from "@/lib/payments";
import type { SettlementMode } from "@/lib/payments";
import { isPlayerInTransfer } from "@/lib/settlement";
import type { Transfer } from "@/lib/settlement";
import type { EarlyCashOut } from "@/lib/types";
import { useSettlementPaymentStatus } from "@/lib/use-settlement-payment-status";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import PaymentDetailsDialog from "./PaymentDetailsDialog";
import { useInAndroidApp } from "@/lib/android-app";
import { paymentRecordStatus } from "./SettlementReviewPayments";

export interface TransferListProps {
  transfers: Transfer[];
  emptyMessage?: string;
  gameId: string;
  mode: SettlementMode;
  currentPlayerId?: string | null;
  isHost?: boolean;
  actionsEnabled?: boolean;
  /** Required for the active-game payment created by a locked early exit. */
  earlyCashOut?: EarlyCashOut;
  /** Shared read state for all finalized settlement views. */
  paymentStatus?: SettlementPaymentStatusState;
}

export const markSentInstruction = "After a payment is made outside Mainpot, mark it as sent. Uncheck it to undo.";

const quietAction = "min-h-11 rounded-md px-2 text-sm font-semibold text-gray-600 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2";

export default function TransferList({
  transfers,
  emptyMessage = "No transfers needed — everyone is square.",
  gameId,
  mode,
  currentPlayerId = null,
  isHost = false,
  actionsEnabled = true,
  earlyCashOut,
  paymentStatus,
}: TransferListProps) {
  const inApp = useInAndroidApp();
  const { toast } = useToast();
  // Standalone early-cash-out cards still need a reader. Finalized settlement
  // views receive their one shared source from SettlementScreen instead.
  const ownPaymentStatus = useSettlementPaymentStatus(gameId, actionsEnabled && !paymentStatus);
  const activePaymentStatus = paymentStatus ?? ownPaymentStatus;
  const settledKeys = activePaymentStatus.settledKeys;
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [paymentHandles, setPaymentHandles] = useState<Map<string, PlayerPaymentHandles>>(new Map());
  const [paymentDetails, setPaymentDetails] = useState<{ recipient: string; amount: number; handles: PlayerPaymentHandles } | null>(null);

  // Snapshot refreshes produce new transfer arrays; use recipient identity
  // rather than that array reference so confirmed details are not re-fetched
  // on every realtime or payment-status render.
  const recipientKey = Array.from(new Set(transfers
    .filter(transfer => isHost || transfer.fromPlayerId === currentPlayerId)
    .map(transfer => transfer.toPlayerId)
    .filter((id): id is string => Boolean(id)))).sort().join(",");
  const canLoadPaymentHandles = actionsEnabled && activePaymentStatus.canMutate;
  useEffect(() => {
    if (!canLoadPaymentHandles) {
      setPaymentHandles(new Map());
      return;
    }
    let cancelled = false;
    void getPlayerPaymentHandles(recipientKey ? recipientKey.split(",") : [])
      .then((handles) => {
        if (!cancelled) setPaymentHandles(handles);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [canLoadPaymentHandles, recipientKey]);

  async function toggle(transfer: Transfer, settled: boolean) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    try {
      if (mode === "early_exit") {
        if (!earlyCashOut) throw new Error("This early cash-out cannot be identified.");
        await setEarlyCashOutPaymentStatus(earlyCashOut, transfer, !settled);
      } else {
        await setSettlementPaymentStatus(gameId, mode, transfer, !settled);
      }
      activePaymentStatus.retry();
      toast(settled ? "Payment reopened" : "Payment marked sent", "success");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not update payment.", "error");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  if (!transfers.length) return <p className="text-sm text-gray-500">{emptyMessage}</p>;

  return (
    <>
      <ul className={actionsEnabled ? "divide-y divide-gray-200 border-y border-gray-200" : "divide-y divide-gray-100 rounded-xl border border-(--ante-border) bg-(--ante-surface) px-4"}>
        {transfers.map((transfer) => {
          const key = settlementPaymentKey(mode, transfer);
          const settled = settledKeys.has(key);
          const involvesPlayer = isPlayerInTransfer(transfer, currentPlayerId);
          const canManage = actionsEnabled && activePaymentStatus.canMutate && (isHost || involvesPlayer);
          const sender = transfer.fromPlayerId === currentPlayerId;
          const canUsePaymentShortcut = actionsEnabled && activePaymentStatus.canMutate && (isHost || sender);
          const handles = transfer.toPlayerId ? paymentHandles.get(transfer.toPlayerId) : undefined;
          const statusLabel = "Mark sent";
          const shortcuts = !inApp && canUsePaymentShortcut && (handles?.venmo || handles?.zelle) ? (
            <button type="button" aria-label={`Payment details for ${transfer.to}, ${formatCurrency(transfer.amount)}`} onClick={() => setPaymentDetails({ recipient: transfer.to, amount: transfer.amount, handles })} className={quietAction}>
              Payment details
            </button>
          ) : null;

          return (
            <li key={key} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
              <div className="flex min-w-0 flex-[1_1_14rem] flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1 text-base text-gray-900">
                <span className="min-w-0 font-medium wrap-anywhere"><bdi>{transfer.from}</bdi> {actionsEnabled ? "pays" : "→"} <bdi>{transfer.to}</bdi></span>
                <span className="min-w-0 max-w-full font-semibold tabular-nums wrap-anywhere">{formatCurrency(transfer.amount)}</span>
              </div>
              {canManage ? (
                <label className="flex min-h-11 max-w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-gray-950 hover:bg-gray-100 focus-within:outline-2 focus-within:outline-offset-2 has-[[aria-disabled=true]]:cursor-wait"
                  title={settled ? "Reopen payment" : statusLabel}>
                  <input type="checkbox" checked={settled} aria-disabled={saving || undefined}
                    aria-label={`${statusLabel}: ${formatCurrency(transfer.amount)} from ${transfer.from} to ${transfer.to}${mode === "early_exit" ? ", early cash-out" : ""}`}
                    onChange={() => void toggle(transfer, settled)} className="peer sr-only" />
                  <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded border border-(--ante-field-border) bg-(--ante-surface) text-transparent peer-checked:border-gray-950 peer-checked:bg-gray-950 peer-checked:text-white">
                    <Check aria-hidden size={14} strokeWidth={3} />
                  </span>
                  <span>{statusLabel}</span>
                </label>
              ) : actionsEnabled ? (
                <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-gray-700">
                  <span className="font-medium">{paymentRecordStatus(activePaymentStatus, key)}</span>
                </span>
              ) : null}
              {shortcuts}
            </li>
          );
        })}
      </ul>
      {paymentDetails ? <PaymentDetailsDialog {...paymentDetails} onClose={() => setPaymentDetails(null)} /> : null}
    </>
  );
}
