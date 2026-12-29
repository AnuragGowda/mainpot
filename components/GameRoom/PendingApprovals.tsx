"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import { validateCurrencyAmount } from "@/lib/currency-input";
import { formatCurrency } from "@/lib/format";
import { randomUUID } from "@/lib/session";
import type { GameSnapshot } from "@/lib/types";
import ConfirmButton from "./ConfirmButton";
import { moveAmountCaret } from "./RoomAmountInput";

interface PendingApprovalsProps {
  snapshot: GameSnapshot;
  isHost: boolean;
  onVerify: (buyInId: string) => Promise<void>;
  onVerifyAll: (buyInIds: string[]) => Promise<ApprovalProgress>;
  onEdit: (buyInId: string, amount: number, operationKey: string) => Promise<void>;
  onRemove: (buyInId: string) => void;
}

export interface ApprovalProgress {
  approvedIds: string[];
  remainingIds: string[];
  failedId: string | null;
}

export default function PendingApprovals({
  snapshot,
  isHost,
  onVerify,
  onVerifyAll,
  onEdit,
  onRemove,
}: PendingApprovalsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [editOperationKey, setEditOperationKey] = useState<string | null>(null);
  const [amountError, setAmountError] = useState("");
  const [editError, setEditError] = useState("");
  const amountInput = useRef<HTMLInputElement>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [approvingAll, setApprovingAll] = useState(false);
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const approvalInFlight = useRef(false);
  const section = useRef<HTMLElement>(null);
  const focusAfterApproval = useRef<{ trigger: HTMLButtonElement; index: number } | null>(null);
  const [progress, setProgress] = useState<ApprovalProgress | null>(null);

  const pending = snapshot.buyIns.filter((buyIn) => !buyIn.verified);
  const retryIds = progress?.remainingIds.filter((id) => pending.some((item) => item.id === id)) ?? [];
  const actionsBusy = approvingAll || approvingId !== null || savingId !== null;
  const showBatchAction = retryIds.length > 0 || pending.length > 1;

  useLayoutEffect(() => {
    const target = focusAfterApproval.current;
    if (!target || actionsBusy) return;
    focusAfterApproval.current = null;
    if (target.trigger.isConnected || document.activeElement !== document.body) return;
    const buttons = section.current?.querySelectorAll<HTMLButtonElement>("button[data-approve-entry]");
    const next = buttons?.length ? buttons[Math.min(target.index, buttons.length - 1)] : null;
    (next ?? document.getElementById("active-table-heading"))?.focus();
  });

  if (!isHost || !pending.length) return null;

  function rememberApprovalFocus(trigger: HTMLButtonElement, index: number) {
    focusAfterApproval.current = document.activeElement === trigger ? { trigger, index } : null;
  }

  async function approveBatch(retry: boolean, trigger: HTMLButtonElement) {
    if (approvalInFlight.current) return;
    rememberApprovalFocus(trigger, 0);
    approvalInFlight.current = true;
    setApprovingAll(true);
    try {
      const result = await onVerifyAll(retry ? retryIds : pending.map((entry) => entry.id));
      const approvedIds = retry ? [...(progress?.approvedIds ?? []), ...result.approvedIds] : result.approvedIds;
      setProgress({ ...result, approvedIds });
    } finally {
      approvalInFlight.current = false;
      setApprovingAll(false);
    }
  }

  async function approveOne(id: string, index: number, trigger: HTMLButtonElement) {
    if (approvalInFlight.current) return;
    rememberApprovalFocus(trigger, index);
    approvalInFlight.current = true;
    setApprovingId(id);
    try {
      await onVerify(id);
    } finally {
      approvalInFlight.current = false;
      setApprovingId(null);
    }
  }

  return (
    <section ref={section} aria-labelledby="approvals-heading">
      <Card padding="none" className="@container/approvals overflow-hidden border-amber-200 shadow-none">
        <div className="border-b border-amber-100 bg-amber-50/50 px-[clamp(16px,4vw,20px)] py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-[1_1_13rem]">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="approvals-heading"
                  tabIndex={-1}
                  className="app-display-title rounded-sm text-[1.375rem] leading-[1.15] tracking-[-0.025em] focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  Needs approval
                </h2>
                <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-800">
                  {pending.length} pending
                </span>
              </div>
              <p className="mt-0.5 text-sm text-gray-600">
                Check each amount before approving it. Clear this queue to end the game.
              </p>
            </div>
            {showBatchAction ? (
              <Button
                size="sm"
                className="h-auto min-h-11 max-w-full py-2"
                aria-busy={approvingAll}
                aria-disabled={actionsBusy}
                onClick={(event) => { if (!actionsBusy) void approveBatch(retryIds.length > 0, event.currentTarget); }}
              >
                {retryIds.length > 0 ? "Retry remaining approvals" : "Approve all"}
              </Button>
            ) : null}
          </div>
          {retryIds.length > 0 ? (
            <p role="status" className="mt-3 text-sm font-medium text-amber-900">
              {progress?.approvedIds.length ?? 0} approved · {retryIds.length} unresolved in this batch.
            </p>
          ) : null}
        </div>
        <ul className="divide-y divide-amber-100">
          {pending.map((buyIn, index) => {
            const player = snapshot.players.find((item) => item.id === buyIn.player_id);
            const lender = snapshot.players.find(
              (item) => item.id === buyIn.fronted_by_player_id,
            );
            const editing = editingId === buyIn.id;
            const editFormId = `pending-edit-${buyIn.id}`;
            return (
              <li key={buyIn.id} className="px-[clamp(16px,4vw,20px)] py-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-[1_1_12rem]">
                    <p id={`approval-player-${buyIn.id}`} className="wrap-anywhere text-sm font-medium text-gray-950">
                      <bdi>{player?.name ?? "Player"}</bdi>
                    </p>
                    <p id={`approval-type-${buyIn.id}`} className="mt-0.5 text-xs text-gray-500">
                      {buyIn.type === "rebuy" ? "Rebuy" : "Buy-in"}
                    </p>
                    {retryIds.includes(buyIn.id) ? (
                      <p className="mt-1 text-xs font-medium text-amber-800">
                        {progress?.failedId === buyIn.id ? "Approval interrupted here" : "Still pending in this batch"}
                      </p>
                    ) : null}
                    {lender ? (
                      <p className="mt-1 wrap-anywhere text-xs font-medium text-amber-800">
                        Advance owed to <bdi>{lender.name}</bdi>
                      </p>
                    ) : null}
                  </div>
                  <p id={`approval-amount-${buyIn.id}`} className="min-w-0 max-w-full text-base font-semibold tabular-nums text-gray-950 wrap-anywhere">
                    {formatCurrency(buyIn.amount)}
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      size="sm"
                      variant={showBatchAction ? "secondary" : "primary"}
                      className="h-auto min-h-11 py-1"
                      data-approve-entry
                      onClick={(event) => { if (!actionsBusy) void approveOne(buyIn.id, index, event.currentTarget); }}
                      aria-disabled={actionsBusy}
                      aria-busy={approvingId === buyIn.id}
                      aria-describedby={`approval-player-${buyIn.id} approval-type-${buyIn.id} approval-amount-${buyIn.id}`}
                    >
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="w-11 px-0 sm:w-9 sm:px-0"
                      aria-label={`Edit ${player?.name ?? "player"} ${buyIn.type === "rebuy" ? "rebuy" : "buy-in"} of ${formatCurrency(buyIn.amount)}`}
                      title="Edit entry"
                      aria-expanded={editing}
                      aria-controls={editFormId}
                      onClick={() => {
                        setEditingId(editing ? null : buyIn.id);
                        setAmount(String(buyIn.amount));
                        setEditOperationKey(editing ? null : randomUUID());
                        setAmountError("");
                        setEditError("");
                      }}
                      disabled={actionsBusy}
                    >
                      <Pencil aria-hidden size={15} />
                    </Button>
                    <ConfirmButton
                      size="sm"
                      variant="ghost"
                      className="w-11 px-0 sm:w-9 sm:px-0"
                      confirmationTitle="Decline this request?"
                      confirmationDescription={(
                        <p>
                          Decline the {buyIn.type === "rebuy" ? "rebuy" : "buy-in"} request of{" "}
                          <strong className="whitespace-nowrap tabular-nums text-gray-950">{formatCurrency(buyIn.amount)}</strong>{" "}
                          for <bdi>{player?.name ?? "this player"}</bdi>.
                        </p>
                      )}
                      confirmLabel="Decline request"
                      aria-label={`Decline ${player?.name ?? "player"} ${buyIn.type === "rebuy" ? "rebuy" : "buy-in"} request of ${formatCurrency(buyIn.amount)}`}
                      title="Decline request"
                      disabled={actionsBusy}
                      onConfirm={() => onRemove(buyIn.id)}
                    >
                      <Trash2 aria-hidden size={15} />
                    </ConfirmButton>
                  </div>
                </div>
                {editing ? (
                  <form
                    id={editFormId}
                    className="mt-4 flex flex-wrap items-end gap-2 rounded-lg bg-gray-50 p-[12px] @max-[14rem]/approvals:-mx-[12px]"
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const error = validateCurrencyAmount(amount, { allowZero: false });
                      if (error) {
                        setAmountError(error);
                        const field = amountInput.current;
                        field?.focus({ preventScroll: true });
                        requestAnimationFrame(() => {
                          if (field === document.activeElement) field?.scrollIntoView({ block: "center", behavior: "instant" });
                        });
                        return;
                      }
                      const operationKey = editOperationKey ?? randomUUID();
                      setSavingId(buyIn.id);
                      setEditError("");
                      try {
                        await onEdit(buyIn.id, Number(amount), operationKey);
                        setEditingId(null);
                        setEditOperationKey(null);
                      } catch (error) {
                        setEditError(error instanceof Error ? error.message : "Could not save this correction. Retry to safely continue.");
                      } finally {
                        setSavingId(null);
                      }
                    }}
                  >
                    <div className="min-w-0 flex-[1_1_12rem]">
                      <Input
                        ref={amountInput}
                        label="Correct amount"
                        type="text"
                        inputMode="decimal"
                        onKeyDown={moveAmountCaret}
                        className="px-[12px] tabular-nums"
                        value={amount}
                        error={amountError}
                        onChange={(event) => {
                          const next = event.target.value;
                          if (next !== amount) setEditOperationKey(randomUUID());
                          setAmount(next);
                          setAmountError("");
                        }}
                        disabled={actionsBusy}
                      />
                    </div>
                    {editError ? <p role="alert" className="basis-full wrap-anywhere text-sm text-red-700">{editError}</p> : null}
                    <Button type="submit" variant="secondary" className="h-auto min-h-11 max-w-full py-2" loading={savingId === buyIn.id} disabled={actionsBusy}>
                      Save and approve
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setEditingId(null);
                        setAmount("");
                        setEditOperationKey(null);
                        setAmountError("");
                        setEditError("");
                      }}
                      disabled={actionsBusy}
                    >
                      Cancel
                    </Button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
