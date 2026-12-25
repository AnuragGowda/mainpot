"use client";

import { Check, Copy, ExternalLink, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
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

export interface TransferListProps {
  transfers: Transfer[];
  emptyMessage?: string;
  gameId: string;
  mode: SettlementMode;
  currentPlayerId?: string | null;
  isHost?: boolean;
  actionsEnabled?: boolean;
  /** Compact sender-facing wording for a player's own outgoing payments. */
  personalOutgoing?: boolean;
  /** Identify the payer without repeating the current recipient. */
  personalIncoming?: boolean;
  /** Required for the active-game payment created by a locked early exit. */
  earlyCashOut?: EarlyCashOut;
  /** Shared read state for all finalized settlement views. */
  paymentStatus?: SettlementPaymentStatusState;
}

function PartyName({ name }: { name: string }) {
  if (name === "Bank") return <Badge variant="gray">Bank</Badge>;
  return <span className="font-medium text-gray-900">{name}</span>;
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
        className="w-full rounded-t-2xl border border-gray-200 bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl focus:outline-none sm:max-w-sm sm:rounded-2xl sm:p-6"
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
  personalOutgoing = false,
  personalIncoming = false,
  earlyCashOut,
  paymentStatus,
}: TransferListProps) {
  const { toast } = useToast();
  // Standalone early-cash-out cards still need a reader. Finalized settlement
  // views receive their one shared source from SettlementScreen instead.
  const ownPaymentStatus = useSettlementPaymentStatus(gameId, actionsEnabled && !paymentStatus);
  const activePaymentStatus = paymentStatus ?? ownPaymentStatus;
  const settledKeys = activePaymentStatus.settledKeys;
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [paymentHandles, setPaymentHandles] = useState<Map<string, PlayerPaymentHandles>>(new Map());
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetails | null>(null);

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

  if (!transfers.length) return <p className="text-sm text-gray-500">{emptyMessage}</p>;

  return (
    <Card padding="none">
      <ul className="divide-y divide-gray-100">
        {transfers.map((transfer) => {
          const key = settlementPaymentKey(mode, transfer);
          const settled = settledKeys.has(key);
          const canManage = actionsEnabled && activePaymentStatus.canMutate && (isHost || isPlayerInTransfer(transfer, currentPlayerId));
          const canUsePaymentShortcut = actionsEnabled && activePaymentStatus.canMutate && (isHost || transfer.fromPlayerId === currentPlayerId);
          const handles = transfer.toPlayerId ? paymentHandles.get(transfer.toPlayerId) : undefined;
          const venmoUrl = canUsePaymentShortcut && handles?.venmo
            ? buildVenmoPaymentUrl(handles.venmo, transfer.amount)
            : null;
          const zelleText = canUsePaymentShortcut && handles?.zelle
            ? buildZellePaymentText(handles.zelle, transfer.amount)
            : null;
          const statusControl = canManage ? (
            <label
              className={`min-h-11 max-w-full cursor-pointer items-center rounded-lg transition hover:bg-gray-100 focus-within:ring-2 focus-within:ring-gray-950 focus-within:ring-offset-2 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 ${personalOutgoing
                ? "flex shrink-0 gap-2 border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-950"
                : "grid h-11 w-11 shrink-0 place-items-center"}`}
              title={settled ? "Reopen payment" : "Mark sent"}
            >
              <input
                type="checkbox"
                checked={settled}
                disabled={busyKey === key}
                aria-label={`Mark sent: ${formatCurrency(transfer.amount)} from ${transfer.from} to ${transfer.to}`}
                onChange={async () => {
                  setBusyKey(key);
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
                    setBusyKey(null);
                  }
                }}
                className="peer sr-only"
              />
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-gray-300 bg-white text-transparent shadow-sm transition duration-150 peer-checked:border-gray-950 peer-checked:bg-gray-950 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-gray-950 peer-focus-visible:ring-offset-2">
                <Check aria-hidden size={14} strokeWidth={3} />
              </span>
              {personalOutgoing ? <span>{settled ? "Sent" : "Mark sent"}</span> : null}
            </label>
          ) : actionsEnabled ? (
            <span aria-hidden className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${settled ? "border-gray-950 bg-gray-950 text-white" : "border-gray-300 bg-white"}`}>
              {settled ? <Check size={14} strokeWidth={3} /> : null}
            </span>
          ) : null;
          const settledAmountClass = personalOutgoing || personalIncoming
            ? "text-gray-600"
            : "text-gray-500 line-through decoration-gray-300";
          return (
            <li key={key} className={`flex flex-wrap items-center gap-3 py-3 ${personalOutgoing || personalIncoming ? "px-[12px] sm:px-4" : "px-4"}`}>
              {!personalOutgoing ? statusControl : null}
              {canUsePaymentShortcut && (venmoUrl || zelleText) ? (
                <button type="button" aria-label={`Payment details for ${transfer.to}, ${formatCurrency(transfer.amount)}`} onClick={() => setPaymentDetails({ recipient: transfer.to, amount: transfer.amount, venmoUrl, zelleText })} className="flex min-w-0 flex-1 basis-[8rem] flex-wrap items-center justify-between gap-3 rounded-lg px-1 py-1 text-left transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950">
                  <span className="min-w-0 flex-1 basis-[6rem]"><span className={`block break-words font-medium ${settled ? "text-gray-500 line-through decoration-gray-300" : "text-gray-900"}`}>{personalOutgoing ? transfer.to : `${transfer.from} → ${transfer.to}`}</span><span className="mt-0.5 block text-xs font-medium text-gray-600 underline underline-offset-2">Payment details</span></span>
                  <span className={`min-w-0 max-w-full font-semibold tabular-nums [overflow-wrap:anywhere] ${personalIncoming ? "self-end" : ""} ${settled ? settledAmountClass : "text-gray-900"}`}>{formatCurrency(transfer.amount)}</span>
                </button>
              ) : (
                <div className={personalIncoming ? "flex min-w-0 flex-1 basis-[8rem] flex-col gap-1 px-1 py-1" : "flex min-w-0 flex-1 basis-[8rem] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 py-1"}>
                  <span className={`min-w-0 ${personalIncoming ? "" : "flex-1 basis-[6rem]"} break-words font-medium ${settled ? "text-gray-500 line-through decoration-gray-300" : "text-gray-900"}`}>{personalIncoming ? `From ${transfer.from}` : personalOutgoing ? transfer.to : <><PartyName name={transfer.from} /> <span className="text-gray-500">→</span> <PartyName name={transfer.to} /></>}</span>
                  <span className={`min-w-0 max-w-full font-semibold tabular-nums [overflow-wrap:anywhere] ${personalIncoming ? "self-end" : ""} ${settled ? settledAmountClass : "text-gray-900"}`}>{formatCurrency(transfer.amount)}</span>
                </div>
              )}
              {personalOutgoing ? statusControl : null}
            </li>
          );
        })}
      </ul>
      {paymentDetails ? <PaymentDetailsDialog details={paymentDetails} onClose={() => setPaymentDetails(null)} /> : null}
    </Card>
  );
}
