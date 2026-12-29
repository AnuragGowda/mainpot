"use client";

import { validateCurrencyAmount } from "@/lib/currency-input";

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Game, Player } from "@/lib/types";
import Button from "@/components/ui/Button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/Select";
import { formatCurrency } from "@/lib/format";
import { randomUUID } from "@/lib/session";
import ConfirmButton from "./ConfirmButton";
import RoomAmountInput, { moveAmountCaret } from "./RoomAmountInput";

export interface BuyInActionsProps {
  game: Game;
  players: Player[];
  currentPlayerId: string;
  isHost: boolean;
  hasBuyIn: boolean;
  onBuyIn: (frontedByPlayerId: string | null, operationKey: string) => Promise<boolean>;
  onRebuy: (amount: number, frontedByPlayerId: string | null, operationKey: string) => Promise<boolean>;
  ledgerAction: "buy-in" | "rebuy" | null;
  onLeave: () => void;
  leaving: boolean;
  left: boolean;
  leaveAction?: ReactNode;
  quiet?: boolean;
}

interface AdvanceFieldsProps {
  players: Player[];
  currentPlayerId: string;
  entryLabel: string;
  enabled: boolean;
  frontedByPlayerId: string;
  onEnabledChange: (enabled: boolean) => void;
  onFrontedByPlayerIdChange: (playerId: string) => void;
  disabled: boolean;
}

function AdvanceFields({
  players,
  currentPlayerId,
  entryLabel,
  enabled,
  frontedByPlayerId,
  onEnabledChange,
  onFrontedByPlayerIdChange,
  disabled,
}: AdvanceFieldsProps) {
  const eligiblePlayers = players.filter(
    (player) => player.id !== currentPlayerId && !player.left_at,
  );

  if (!eligiblePlayers.length) return null;

  return (
    <details className="rounded-lg border border-gray-200 bg-gray-50/70 px-3 py-2.5">
      <summary className="cursor-pointer list-none text-sm font-medium text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950">
        Payment details <span className="font-normal text-gray-400">(optional)</span>
      </summary>
      <div className="mt-3 space-y-3 border-t border-gray-200 pt-3">
        <label className="flex items-start gap-2.5 text-sm leading-5 text-gray-700">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) => {
              onEnabledChange(event.target.checked);
              if (!event.target.checked) onFrontedByPlayerIdChange("");
            }}
            disabled={disabled}
            className="mt-0.5 h-4 w-4 rounded border-gray-300 text-gray-950 focus:ring-gray-950"
          />
          <span>Someone else paid and I still owe them</span>
        </label>
        {enabled ? (
          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700">
              Paid by
              <Select
                value={frontedByPlayerId || undefined}
                onValueChange={onFrontedByPlayerIdChange}
                disabled={disabled}
              >
                <SelectTrigger className="mt-1.5 h-auto min-h-11 min-w-0 py-2 [&>span]:min-w-0 [&>span]:wrap-anywhere" aria-label={`Who advanced your ${entryLabel}?`}>
                  <SelectValue placeholder="Choose a player" />
                </SelectTrigger>
                <SelectContent className="max-w-[var(--radix-select-content-available-width)]">
                  {eligiblePlayers.map((player) => (
                    <SelectItem key={player.id} value={player.id} className="wrap-anywhere [&>span]:min-w-0">
                      {player.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <p className="text-xs leading-5 text-gray-500">
              Use this only when that player is still owed. If you already paid them—or bought chips from their personal stack—leave this off.
            </p>
          </div>
        ) : null}
      </div>
    </details>
  );
}

export default function BuyInActions({
  game,
  players,
  currentPlayerId,
  isHost,
  hasBuyIn,
  onBuyIn,
  onRebuy,
  ledgerAction,
  onLeave,
  leaving,
  left,
  leaveAction,
  quiet = false,
}: BuyInActionsProps) {
  const [rebuyOpen, setRebuyOpen] = useState(false);
  const [rebuyAmount, setRebuyAmount] = useState(String(game.buy_in_amount));
  const [rebuyAmountAttempted, setRebuyAmountAttempted] = useState(false);
  const [buyInAdvance, setBuyInAdvance] = useState(false);
  const [buyInFrontedByPlayerId, setBuyInFrontedByPlayerId] = useState("");
  const [rebuyAdvance, setRebuyAdvance] = useState(false);
  const [rebuyFrontedByPlayerId, setRebuyFrontedByPlayerId] = useState("");
  const buyInOperationKey = useRef<string | null>(null);
  const rebuyOperationKey = useRef<string | null>(null);
  const rebuyAmountRef = useRef<HTMLInputElement>(null);
  const rebuyTriggerRef = useRef<HTMLButtonElement>(null);
  const restoreRebuyFocus = useRef(false);
  const rebuyAttention = useRef<AbortController | null>(null);
  const [retryFocus, setRetryFocus] = useState<HTMLButtonElement | null>(null);
  const submitting = ledgerAction !== null;
  const buyInAmount = formatCurrency(game.buy_in_amount);
  const rebuyAction = isHost ? "Add a rebuy" : "Request a rebuy";
  const submitRebuyLabel = isHost ? "Add rebuy" : "Request rebuy";
  const rebuyAmountError = validateCurrencyAmount(rebuyAmount, { allowZero: false });

  useEffect(() => {
    if (!rebuyOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) {
        event.preventDefault();
        closeRebuy();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [rebuyOpen, submitting]);

  useLayoutEffect(() => {
    if (rebuyOpen || submitting || !restoreRebuyFocus.current) return;
    restoreRebuyFocus.current = false;
    if (document.activeElement === document.body) rebuyTriggerRef.current?.focus();
  }, [rebuyOpen, submitting]);

  useLayoutEffect(() => {
    const attention = rebuyAttention.current;
    if (submitting || !retryFocus || !attention) return;
    rebuyAttention.current = null;
    if (!attention.signal.aborted && rebuyOpen && retryFocus.isConnected
      && document.activeElement === document.body && document.hasFocus()) {
      retryFocus.focus();
    }
    attention.abort();
  }, [rebuyOpen, retryFocus, submitting]);

  useEffect(() => () => rebuyAttention.current?.abort(), []);

  function openRebuy() {
    rebuyAttention.current?.abort();
    rebuyAttention.current = null;
    setRetryFocus(null);
    restoreRebuyFocus.current = false;
    setRebuyAmount(String(game.buy_in_amount));
    setRebuyAmountAttempted(false);
    setRebuyAdvance(false);
    setRebuyFrontedByPlayerId("");
    rebuyOperationKey.current = null;
    setRebuyOpen(true);
  }

  function closeRebuy(restoreFocus = true) {
    rebuyAttention.current?.abort();
    rebuyAttention.current = null;
    setRetryFocus(null);
    restoreRebuyFocus.current = restoreFocus;
    rebuyOperationKey.current = null;
    setRebuyOpen(false);
  }

  async function submitRebuy(event: MouseEvent<HTMLButtonElement>) {
    if (submitting || rebuyAttention.current) return;
    const parsed = Number(rebuyAmount);
    if (rebuyAmountError) {
      setRebuyAmountAttempted(true);
      const input = rebuyAmountRef.current;
      const field = input?.closest("label");
      if (input && field) {
        input.focus({ preventScroll: true });
        // Scroll on activation as well as after the browser's own keyboard scroll.
        const revealField = () => {
          if (document.activeElement === input) {
            field.scrollIntoView({ block: "center", behavior: "instant" });
          }
        };
        revealField();
        requestAnimationFrame(revealField);
      }
      return;
    }
    const operationKey = rebuyOperationKey.current ?? randomUUID();
    rebuyOperationKey.current = operationKey;
    if (rebuyAdvance && !rebuyFrontedByPlayerId) return;
    const submit = event.currentTarget;
    const startedFocused = document.activeElement === submit;
    const attention = new AbortController();
    rebuyAttention.current = attention;
    setRetryFocus(null);
    // Disabling Submit can drop focus to the body. Any subsequent navigation
    // supersedes the original interaction, even if the body stays focused.
    const stopFollowing = () => attention.abort();
    const options = { capture: true, passive: true, signal: attention.signal };
    for (const event of ["pointerdown", "click", "focusin", "wheel", "touchmove"]) {
      window.addEventListener(event, stopFollowing, options);
    }
    window.addEventListener("keydown", (keyEvent) => {
      // Repeated Enter on the disabled submit or its body fallback is still
      // the same submit intent. Space can scroll here, so leave it alone.
      if (startedFocused && keyEvent.key === "Enter"
        && (keyEvent.target === submit || keyEvent.target === document.body)
        && !keyEvent.altKey && !keyEvent.ctrlKey && !keyEvent.metaKey && !keyEvent.shiftKey
        && !keyEvent.isComposing && keyEvent.keyCode !== 229) return;
      stopFollowing();
    }, options);
    window.addEventListener("blur", stopFollowing, { signal: attention.signal });

    // A focus scroll before submission can deliver its scroll event afterward.
    const panel = submit.closest("#rebuy-panel");
    const panelTop = panel?.scrollTop;
    const { scrollX, scrollY } = window;
    window.addEventListener("scroll", (scrollEvent) => {
      if (scrollEvent.target === panel && panel?.scrollTop === panelTop) return;
      if ((scrollEvent.target === document || scrollEvent.target === window)
        && window.scrollX === scrollX && window.scrollY === scrollY) return;
      stopFollowing();
    }, options);

    let restoreRetry = false;
    try {
      const added = await onRebuy(
        parsed,
        rebuyAdvance ? rebuyFrontedByPlayerId : null,
        operationKey,
      );
      if (rebuyAttention.current !== attention) return;
      if (added) {
        closeRebuy(!attention.signal.aborted);
      } else if (startedFocused && !attention.signal.aborted) {
        restoreRetry = true;
        setRetryFocus(submit);
      }
    } finally {
      if (rebuyAttention.current === attention && !restoreRetry) {
        rebuyAttention.current = null;
        attention.abort();
      }
    }
  }

  async function submitBuyIn() {
    if (buyInAdvance && !buyInFrontedByPlayerId) return;
    const operationKey = buyInOperationKey.current ?? randomUUID();
    buyInOperationKey.current = operationKey;
    const added = await onBuyIn(
      buyInAdvance ? buyInFrontedByPlayerId : null,
      operationKey,
    );
    if (added) {
      buyInOperationKey.current = null;
      setBuyInAdvance(false);
      setBuyInFrontedByPlayerId("");
    }
  }

  if (left) {
    return null;
  }

  return (
    <div className="@container w-full">
      {rebuyOpen ? (
        <div
          id="rebuy-panel"
          role="dialog"
          aria-label={rebuyAction}
          className="fixed inset-x-0 bottom-0 z-40 grid max-h-[min(80dvh,32rem)] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto [overflow-anchor:none] rounded-t-2xl border border-(--ante-border) bg-(--ante-surface) p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-2xl shadow-gray-950/20 sm:static sm:mb-3 sm:max-h-none sm:overflow-visible sm:rounded-xl sm:p-3 sm:shadow-lg sm:shadow-gray-950/5"
        >
          <div>
            <p className="text-base font-semibold text-gray-950">{rebuyAction}</p>
            <p className="mt-1 text-sm leading-5 text-gray-500">
              {isHost ? "Record new chips received from the table’s bank." : "The host approves this request before it counts toward the pot."}
            </p>
          </div>
          <label className="min-w-0 flex-1">
            <span className="mb-1.5 block text-sm font-medium text-gray-700">Rebuy amount</span>
            <RoomAmountInput
              ref={rebuyAmountRef}
              type="number"
              min={0.01}
              step={0.01}
              inputMode="decimal"
              onKeyDown={moveAmountCaret}
              error={rebuyAmount || rebuyAmountAttempted ? rebuyAmountError ?? undefined : undefined}
              value={rebuyAmount}
              onChange={(event) => setRebuyAmount(event.target.value)}
              onStep={setRebuyAmount}
              aria-label="Rebuy amount"
              autoFocus
              disabled={submitting}
            />
          </label>
          <div className="min-w-0">
            <AdvanceFields
              players={players}
              currentPlayerId={currentPlayerId}
              entryLabel="rebuy"
              enabled={rebuyAdvance}
              frontedByPlayerId={rebuyFrontedByPlayerId}
              onEnabledChange={setRebuyAdvance}
              onFrontedByPlayerIdChange={setRebuyFrontedByPlayerId}
              disabled={submitting}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="md" className="h-auto min-h-11 max-w-full py-2" onClick={submitRebuy} aria-label={submitRebuyLabel} loading={ledgerAction === "rebuy"} disabled={submitting || (rebuyAdvance && !rebuyFrontedByPlayerId)}>
              {ledgerAction === "rebuy" ? "Sending…" : submitRebuyLabel}
            </Button>
            <Button variant="ghost" onClick={() => closeRebuy()} aria-label="Cancel rebuy" disabled={submitting}>Cancel</Button>
          </div>
        </div>
      ) : null}

      <div
        className={`flex flex-wrap gap-2 ${hasBuyIn && !isHost
          ? "@max-[10em]:grid @max-[10em]:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] @max-[10em]:[&>button]:h-auto! @max-[10em]:[&>button]:min-h-11 @max-[10em]:[&>button]:min-w-0 @max-[10em]:[&>button]:px-[12px] @max-[10em]:[&>button]:py-2"
          : ""}`}
      >
        {hasBuyIn ? (
          <Button
            ref={rebuyTriggerRef}
            variant={quiet ? "secondary" : "primary"}
            className={`h-auto min-h-11 max-w-full py-2 ${quiet ? "" : "flex-1"}`}
            onClick={() => (rebuyOpen ? closeRebuy() : openRebuy())}
            aria-expanded={rebuyOpen}
            aria-controls="rebuy-panel"
            disabled={submitting}
          >
            {rebuyOpen ? "Close rebuy" : rebuyAction}
          </Button>
        ) : (
          <ConfirmButton
            variant={quiet ? "secondary" : "primary"}
            confirmVariant="primary"
            className={`h-auto min-h-11 min-w-0 max-w-full flex-wrap py-2 @max-[11em]:px-[12px] ${quiet ? "" : "flex-1 @max-[11em]:flex-[1_1_max-content]"}`}
            confirmationTitleClassName="@max-[10em]/confirm-panel:-mx-[10px]"
            confirmationTitle={(
              <>
                {isHost ? "Add" : "Request"} your{" "}
                <span className="whitespace-nowrap">{buyInAmount}</span>{" "}
                buy-in?
              </>
            )}
            confirmationDescription={(
              <div className="space-y-3">
                <p>{isHost ? "This records your opening buy-in in the pot." : "The host approves this request before it counts toward the pot."}</p>
                <AdvanceFields
                  players={players}
                  currentPlayerId={currentPlayerId}
                  entryLabel="opening buy-in"
                  enabled={buyInAdvance}
                  frontedByPlayerId={buyInFrontedByPlayerId}
                  onEnabledChange={setBuyInAdvance}
                  onFrontedByPlayerIdChange={setBuyInFrontedByPlayerId}
                  disabled={submitting}
                />
              </div>
            )}
            confirmLabel={isHost ? "Add buy-in" : "Request buy-in"}
            confirmDisabled={buyInAdvance && !buyInFrontedByPlayerId}
            onConfirm={submitBuyIn}
            loading={ledgerAction === "buy-in"}
            disabled={submitting}
          >
            {ledgerAction === "buy-in" ? "Sending…" : <>{isHost ? "Buy in" : "Request buy-in"} <span className="min-w-0 wrap-anywhere tabular-nums">· {buyInAmount}</span></>}
          </ConfirmButton>
        )}
        {leaveAction ?? <ConfirmButton
          variant="ghost"
          className="flex-none text-red-800! hover:bg-red-50"
          confirmationTitle="Leave the table?"
          confirmationDescription="Your buy-ins stay in the ledger. You won’t be able to add more, and the host can enter your final cash-out when the game ends."
          confirmLabel="Leave table"
          onConfirm={onLeave}
          loading={leaving}
          aria-label="Leave the game"
        >
          Leave
        </ConfirmButton>}
      </div>
    </div>
  );
}
