"use client";

import { Check, Copy, ExternalLink, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Button from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { copyText } from "@/lib/clipboard";
import { formatCurrency } from "@/lib/format";
import {
  buildVenmoPaymentUrl,
  buildZellePaymentText,
  getPlayerPaymentHandles,
} from "@/lib/payment-links";
import type { PlayerPaymentHandles } from "@/lib/payment-links";
import { setEarlyCashOutPaymentStatus, setSettlementPaymentStatus, settlementPaymentKey } from "@/lib/payments";
import type { SettlementMode } from "@/lib/payments";
import { isPlayerInTransfer } from "@/lib/settlement";
import type { Transfer } from "@/lib/settlement";
import type { EarlyCashOut } from "@/lib/types";
import { useSettlementPaymentStatus } from "@/lib/use-settlement-payment-status";
import type { SettlementPaymentStatusState } from "@/lib/use-settlement-payment-status";
import { paymentRecordStatus } from "./SettlementReviewPayments";

export const markSentInstruction = "After a payment is made outside Mainpot, mark it as sent. Uncheck it to undo.";

export interface TransferListProps {
  transfers: Transfer[];
  emptyMessage?: string;
  gameId: string;
  mode: SettlementMode;
  currentPlayerId?: string | null;
  isHost?: boolean;
  actionsEnabled?: boolean;
  /** The personal payment list already owns the status controls for this player. */
  inLedger?: boolean;
  personalSettlement?: boolean;
  /** Required for the active-game payment created by a locked early exit. */
  earlyCashOut?: EarlyCashOut;
  /** Shared read state for all finalized settlement views. */
  paymentStatus?: SettlementPaymentStatusState;
}

interface PaymentDetails {
  recipient: string;
  amount: number;
  venmoUrl: string | null;
  zelleText: string | null;
}

function PaymentDetailsDialog({ details, onClose }: { details: PaymentDetails; onClose: () => void }) {
  const { toast } = useToast();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const zelleText = details.zelleText;

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    return () => {
      document.body.style.overflow = previousOverflow;
      previouslyFocused?.focus();
    };
  }, []);

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusable?.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-gray-950/45 backdrop-blur-sm sm:items-center sm:p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onKeyDown={handleKeyDown}
        className="w-full rounded-t-2xl border border-(--ante-border) bg-(--ante-surface) p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl focus:outline-none sm:max-w-sm sm:rounded-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gray-500">Send payment</p>
            <h2 id={titleId} className="mt-1 text-xl font-semibold tracking-tight text-gray-950">{details.recipient}</h2>
            <p id={descriptionId} className="mt-1 text-sm text-gray-600">{formatCurrency(details.amount)} due</p>
          </div>
          <button ref={closeButtonRef} type="button" onClick={onClose} aria-label="Close payment details" className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-gray-500 transition hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950">
            <X aria-hidden size={20} />
          </button>
        </div>
        <div className="mt-5 grid gap-2">
          {details.venmoUrl ? (
            <a href={details.venmoUrl} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#006FCC] px-4 text-sm font-semibold text-white transition hover:bg-[#005DAD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2">
              Pay with Venmo <ExternalLink aria-hidden size={16} />
            </a>
          ) : null}
          {zelleText ? (
            <Button variant="secondary" fullWidth onClick={() => {
              void copyText(zelleText)
                .then(() => toast("Zelle details copied", "success"))
                .catch(() => toast("Could not copy Zelle details", "error"));
            }} leftIcon={<Copy aria-hidden size={16} />}>
              Copy Zelle details
            </Button>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default function TransferList({
  transfers,
  emptyMessage = "No transfers needed — everyone is square.",
  gameId,
  mode,
  currentPlayerId = null,
  isHost = false,
  actionsEnabled = true,
  inLedger = false,
  personalSettlement = false,
  earlyCashOut,
  paymentStatus,
}: TransferListProps) {
  const { toast } = useToast();
  // Standalone early-cash-out cards still need a reader. Finalized settlement
  // views receive their one shared source from SettlementScreen instead.
  const ownPaymentStatus = useSettlementPaymentStatus(gameId, actionsEnabled && !paymentStatus);
  const activePaymentStatus = paymentStatus ?? ownPaymentStatus;
  const settledKeys = activePaymentStatus.settledKeys;
  const busy = useRef(false);
  const [saving, setSaving] = useState(false);
  const [paymentHandles, setPaymentHandles] = useState<Map<string, PlayerPaymentHandles>>(new Map());
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetails | null>(null);

  // Snapshot refreshes produce new transfer arrays; use recipient identity
  // rather than that array reference so confirmed details are not re-fetched
  // on every realtime or payment-status render.
  const recipientKey = Array.from(new Set(transfers
    .filter(transfer => !inLedger || transfer.fromPlayerId !== currentPlayerId)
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

  async function copyAmount(value: string, button: HTMLButtonElement) {
    try {
      await copyText(value);
      toast("Copied", "success");
    } catch {
      toast(`Couldn't copy. Type ${value} instead.`, "error");
    }
    // The fallback copy moves focus to a temporary field.
    if (document.activeElement === document.body) button.focus({ preventScroll: true });
  }

  if (!transfers.length) return <p className="text-sm text-gray-500">{emptyMessage}</p>;

  return (
    <>
      <ul className={actionsEnabled ? "divide-y divide-gray-200 border-y border-gray-200" : "divide-y divide-gray-100 rounded-xl border border-(--ante-border) bg-(--ante-surface) px-4"}>
        {transfers.map((transfer) => {
          const key = settlementPaymentKey(mode, transfer);
          const settled = settledKeys.has(key);
          const involvesPlayer = isPlayerInTransfer(transfer, currentPlayerId);
          const canManage = actionsEnabled && activePaymentStatus.canMutate && (isHost || involvesPlayer) && !(inLedger && involvesPlayer);
          const sender = transfer.fromPlayerId === currentPlayerId;
          const recipient = transfer.toPlayerId === currentPlayerId;
          const hasPersonalDirection = personalSettlement && involvesPlayer
            && Boolean(transfer.fromPlayerId && transfer.toPlayerId && transfer.fromPlayerId !== transfer.toPlayerId);
          const canUsePaymentShortcut = actionsEnabled && activePaymentStatus.canMutate && (isHost || sender) && !(inLedger && sender);
          const handles = transfer.toPlayerId ? paymentHandles.get(transfer.toPlayerId) : undefined;
          const venmoUrl = canUsePaymentShortcut && handles?.venmo
            ? buildVenmoPaymentUrl(handles.venmo, transfer.amount)
            : null;
          const zelleText = canUsePaymentShortcut && handles?.zelle
            ? buildZellePaymentText(handles.zelle, transfer.amount)
            : null;
          const statusLabel = settled && (inLedger || personalSettlement)
            ? "Marked sent"
            : hasPersonalDirection && recipient ? "Record payment" : "Mark sent";
          const statusControl = canManage ? (
            <label
              className={`flex min-h-11 max-w-full shrink-0 cursor-pointer items-center gap-2 rounded-md px-2 text-sm font-medium text-gray-950 hover:bg-gray-100 focus-within:outline-2 focus-within:outline-offset-2 has-[[aria-disabled=true]]:cursor-wait ${personalSettlement ? "min-w-11 py-[6px]" : ""}`}
              title={settled ? "Reopen payment" : statusLabel}
            >
              <input
                type="checkbox"
                checked={settled}
                aria-disabled={saving || undefined}
                aria-label={`${statusLabel}: ${formatCurrency(transfer.amount)} from ${transfer.from} to ${transfer.to}${mode === "early_exit" ? ", early cash-out" : ""}`}
                onChange={async () => {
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
                }}
                className="peer sr-only"
              />
              <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded border border-(--ante-field-border) bg-(--ante-surface) text-transparent peer-checked:border-gray-950 peer-checked:bg-gray-950 peer-checked:text-white">
                <Check aria-hidden size={14} strokeWidth={3} />
              </span>
              <span>{statusLabel}</span>
            </label>
          ) : actionsEnabled ? (
            <span className="flex flex-wrap items-baseline gap-x-2 text-sm text-gray-700">
              <span className="font-medium">{paymentRecordStatus(activePaymentStatus, key)}</span>
              {inLedger && involvesPlayer ? <span><span aria-hidden="true">· </span><span>Your payment</span></span> : null}
            </span>
          ) : null;
          let direction = <><bdi>{transfer.from}</bdi> pays <bdi>{transfer.to}</bdi></>;
          if (personalSettlement) {
            direction = hasPersonalDirection && !settled && !saving && canManage && activePaymentStatus.phase === "known"
              ? sender ? <>You owe <bdi>{transfer.to}</bdi></> : <><bdi>{transfer.from}</bdi> owes you</>
              : <><bdi>{transfer.from}</bdi> to <bdi>{transfer.to}</bdi></>;
          }
          return (
            <li key={key} className={personalSettlement
              ? "flex flex-wrap items-center justify-between gap-x-[12px] gap-y-1 py-2"
              : "flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"}>
              <div className={personalSettlement
                ? "min-w-0 flex-[1_1_8rem] space-y-0.5 text-base text-gray-950"
                : "flex min-w-0 flex-[1_1_14rem] flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-1 text-base text-gray-900"}>
                <span className={`min-w-0 font-medium ${personalSettlement ? "block wrap-break-word" : "wrap-anywhere"}`}>{actionsEnabled ? direction : <><bdi>{transfer.from}</bdi> → <bdi>{transfer.to}</bdi></>}</span>
                {canUsePaymentShortcut && hasPersonalDirection && sender && !settled ? (
                  <div className="flex flex-wrap items-center gap-x-1">
                    <span className="min-w-0 max-w-full text-lg font-semibold tabular-nums wrap-anywhere">{formatCurrency(transfer.amount)}</span>
                    <button type="button" aria-label={`Copy amount: ${formatCurrency(transfer.amount)} to ${transfer.to}`} onClick={(event) => void copyAmount(transfer.amount.toFixed(2), event.currentTarget)} className="min-h-11 rounded-md px-2 text-sm text-gray-700 underline underline-offset-2 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2">
                      Copy amount
                    </button>
                  </div>
                ) : (
                  <span className={`min-w-0 max-w-full font-semibold tabular-nums wrap-anywhere ${personalSettlement ? "block text-lg" : ""}`}>{formatCurrency(transfer.amount)}</span>
                )}
              </div>
              {statusControl}
              {canUsePaymentShortcut && (venmoUrl || zelleText) ? (
                <button type="button" aria-label={`Payment details for ${transfer.to}, ${formatCurrency(transfer.amount)}`} onClick={() => setPaymentDetails({ recipient: transfer.to, amount: transfer.amount, venmoUrl, zelleText })} className="min-h-11 rounded-md px-2 text-sm text-gray-700 underline underline-offset-2 hover:bg-gray-100 focus-visible:outline-2 focus-visible:outline-offset-2">
                  Payment details
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {paymentDetails ? <PaymentDetailsDialog details={paymentDetails} onClose={() => setPaymentDetails(null)} /> : null}
    </>
  );
}
