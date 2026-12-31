"use client";

import { validateCurrencyAmount } from "@/lib/currency-input";

import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { Check } from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import { getPlayerCashOut, uncheckedCashOutPlayerIds } from "@/lib/game";
import { formatMoney, round2 } from "@/lib/format";
import { randomUUID } from "@/lib/session";
import type { CashOut, GameSnapshot, Player } from "@/lib/types";
import styles from "./Settlement.module.css";

export interface CashOutEntryHandle {
  /** Saves any draft and waits; false when a typed count did not save. */
  flush: () => Promise<boolean>;
}

export interface CashOutEntryProps {
  ref?: Ref<CashOutEntryHandle>;
  snapshot: GameSnapshot;
  currentPlayerId: string | null;
  isHost: boolean;
  onSaveCashOut: (playerId: string, amount: number, operationKey: string) => Promise<CashOut | null>;
}

interface CashOutRowProps {
  player: Player;
  snapshot: GameSnapshot;
  editable: boolean;
  isCurrentUser: boolean;
  earlyCashOutLocked: boolean;
  onSaveCashOut: CashOutEntryProps["onSaveCashOut"];
  register: (flush: CashOutEntryHandle["flush"]) => () => void;
}

type SaveStatus = "idle" | "saving" | "saved" | "error" | "changed";

const SAVE_DEBOUNCE_MS = 400;

/**
 * One player's cash-out input. Local state is seeded from the snapshot and
 * re-synced from a new saved value, but never while a local draft is focused,
 * saving, or has failed. This keeps a rapid blur from letting a deferred React
 * effect replace the draft with the stale snapshot it is about to save.
 */
function CashOutRow({
  player,
  snapshot,
  editable,
  isCurrentUser,
  earlyCashOutLocked,
  onSaveCashOut,
  register,
}: CashOutRowProps) {
  const currentCashOut = getPlayerCashOut(snapshot, player.id);
  const currentAmount = currentCashOut ? round2(currentCashOut.amount) : null;
  const propValue = currentCashOut ? String(currentCashOut.amount) : "";
  const [value, setValue] = useState(propValue);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const [changedAmount, setChangedAmount] = useState<number | null>(null);
  const [remoteUpdateNotice, setRemoteUpdateNotice] = useState(false);
  const focusedRef = useRef(false);
  const valueAtFocusRef = useRef("");
  const valueRef = useRef(propValue);
  const debounceRef = useRef<number | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveRequestRef = useRef(0);
  const pendingSaveCountRef = useRef(0);
  const failedDraftRef = useRef(false);
  const lastObservedPropValueRef = useRef(propValue);
  const mountedRef = useRef(true);
  const lastRequestedAmountRef = useRef<number | null>(currentAmount);
  const saveOperationRef = useRef<{ raw: string; key: string } | null>(null);

  const flushRef = useRef<CashOutEntryHandle["flush"]>(async () => true);
  useEffect(() => register(() => flushRef.current()), [register]);

  function setLocalValue(nextValue: string) {
    valueRef.current = nextValue;
    setValue(nextValue);
  }

  useEffect(() => {
    const receivedNewSnapshotValue = lastObservedPropValueRef.current !== propValue;
    lastObservedPropValueRef.current = propValue;
    if (!receivedNewSnapshotValue) return;
    setChangedAmount(null);

    // React runs effects after paint. A fast fill + blur can flip focusedRef
    // before the effect scheduled by the local value change runs, so only a
    // genuine new snapshot may reconcile the field.
    if (pendingSaveCountRef.current > 0 || failedDraftRef.current) {
      return;
    }

    // A focused field that has not been edited locally is safe to reconcile.
    // Keeping it in sync avoids showing a row amount that disagrees with the
    // realtime totals while the user is simply reading the field.
    if (focusedRef.current) {
      if (valueRef.current === valueAtFocusRef.current && valueRef.current !== propValue) {
        setLocalValue(propValue);
        valueAtFocusRef.current = propValue;
        lastRequestedAmountRef.current = currentAmount;
        setSaveStatus("idle");
        setRemoteUpdateNotice(true);
      }
      return;
    }

    setLocalValue(propValue);
    lastRequestedAmountRef.current = currentAmount;
  }, [currentAmount, propValue]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  /** Saves `raw` when it parses to a finite, non-negative amount. */
  function commit(raw: string) {
    if (raw.trim() === "") {
      return;
    }
    const parsed = Number(raw);
    if (validateCurrencyAmount(raw)) {
      return;
    }
    if (
      lastRequestedAmountRef.current !== null &&
      Math.abs(parsed - lastRequestedAmountRef.current) <= 0.004
    ) {
      return;
    }

    lastRequestedAmountRef.current = parsed;
    const operation = saveOperationRef.current?.raw === raw
      ? saveOperationRef.current
      : { raw, key: randomUUID() };
    saveOperationRef.current = operation;
    const requestId = ++saveRequestRef.current;
    pendingSaveCountRef.current += 1;
    setSaveStatus("saving");

    // Preserve the order in which a player edits an amount. Without this queue,
    // a slower earlier request can finish after a newer edit and overwrite it.
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        let saved: CashOut | null = null;
        try {
          saved = await onSaveCashOut(player.id, parsed, operation.key);
        } catch {
          saved = null;
        } finally {
          pendingSaveCountRef.current -= 1;
        }
        if (!mountedRef.current || requestId !== saveRequestRef.current) return;
        const differentAmount = saved && saved.amount !== parsed ? saved.amount : null;
        if (!saved || differentAmount !== null) lastRequestedAmountRef.current = null;
        if (valueRef.current !== raw) return;

        failedDraftRef.current = !saved || differentAmount !== null;
        if (differentAmount !== null) saveOperationRef.current = null;
        setChangedAmount(differentAmount);
        setSaveStatus(differentAmount !== null ? "changed" : saved ? "saved" : "error");
      });
  }

  function handleChange(raw: string) {
    setLocalValue(raw);
    failedDraftRef.current = false;
    setChangedAmount(null);
    setRemoteUpdateNotice(false);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    setSaveStatus("idle");
    debounceRef.current = window.setTimeout(() => void commit(raw), SAVE_DEBOUNCE_MS);
  }

  function handleFocus() {
    focusedRef.current = true;
    valueAtFocusRef.current = valueRef.current;
    setRemoteUpdateNotice(false);
  }

  function handleBlur() {
    focusedRef.current = false;
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const draft = valueRef.current;
    if (draft !== valueAtFocusRef.current || saveStatus === "error") {
      void commit(draft);
    }
  }

  useEffect(() => {
    flushRef.current = async () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
        commit(valueRef.current);
      }
      await saveQueueRef.current;
      return !failedDraftRef.current;
    };
  });

  /** Re-saves an unchanged count so it is recorded as checked. */
  function confirmCount() {
    saveOperationRef.current = null;
    lastRequestedAmountRef.current = null;
    commit(valueRef.current);
  }

  const unchecked = uncheckedCashOutPlayerIds(snapshot).has(player.id);
  const hint = !editable && !earlyCashOutLocked && player.left_at ? "Host will enter" : null;
  const invalid = value ? validateCurrencyAmount(value) : null;
  const matchesRecorded = currentAmount !== null && value !== "" && Number(value) === currentAmount;
  const recordedAmount = changedAmount ?? currentAmount;
  const recorded = recordedAmount === null ? "none" : formatMoney(recordedAmount);
  const needsRetry = saveStatus === "error" || saveStatus === "changed";
  let saveLabel = value || currentAmount !== null ? "Not saved" : "";
  if (matchesRecorded || saveStatus === "saved") saveLabel = "Saved";
  const needsCheck = unchecked && matchesRecorded && saveStatus === "idle";
  if (needsCheck) saveLabel = "Check this count";
  if (saveStatus === "saving") saveLabel = "Saving…";
  if (saveStatus === "error") saveLabel = "Could not save";
  if (saveStatus === "changed") saveLabel = "Recorded amount changed";
  if (remoteUpdateNotice) saveLabel = "Updated by another player";
  if (invalid) saveLabel = "Not saved";
  // A tick says saved; the words are only for screen readers.
  const quiet = !hint && (saveLabel === "Saved" || saveLabel === "Saving…" || !saveLabel);

  return (
    <RowShell player={player} isCurrentUser={isCurrentUser} status={earlyCashOutLocked ? "Cashed out early" : player.left_at ? "Left early" : null}>
      <span className="w-[22px] shrink-0 text-(--ante-accent)">
        {saveLabel === "Saved" ? <Check aria-hidden size={22} strokeWidth={2.4} /> : null}
      </span>
      {/* The mock-up's width, growing only for very large amounts. */}
      <div className="max-w-full min-w-0 text-lg font-semibold lg:text-xl" style={{ width: `max(6.5rem, ${value.length + 4}ch)` }}>
        <Input
          // A text field avoids native number-input steppers while preserving
          // a decimal keypad on mobile for a player's own entry.
          type={isCurrentUser && !player.is_host ? "text" : "number"}
          className={`${styles.moneyInput} text-right text-lg font-semibold lg:text-xl`}
          min={0}
          step={0.01}
          inputMode="decimal"
          autoComplete="off"
          pattern="[0-9]*[.]?[0-9]*"
          prefix="$"
          error={invalid ?? undefined}
          value={value}
          disabled={!editable}
          aria-label={`Cash-out amount for ${player.name}`}
          onChange={(event) => handleChange(event.target.value)}
          onFocus={handleFocus}
          onBlur={handleBlur}
        />
      </div>
      <p className={quiet ? "sr-only" : `basis-full text-right text-sm ${needsRetry ? "text-red-700" : "text-gray-600"}`} aria-live="polite">
        {hint ?? saveLabel}
      </p>
      {editable && (saveLabel === "Not saved" || needsRetry) ? (
        <p className="basis-full text-right text-sm text-gray-600">Recorded amount: {recorded}</p>
      ) : null}
      {editable && needsCheck ? (
        <Button variant="secondary" className="ms-auto" aria-label={`Confirm cash-out for ${player.name}`} onClick={confirmCount}>
          Confirm
        </Button>
      ) : null}
      {editable && needsRetry ? (
        <Button variant="secondary" className="ms-auto"
          aria-label={saveStatus === "changed" ? `Save this amount for ${player.name}` : `Retry cash-out save for ${player.name}`}
          onClick={() => commit(valueRef.current)}>
          {saveStatus === "changed" ? "Save this amount" : "Retry save"}
        </Button>
      ) : null}
    </RowShell>
  );
}

function RowShell({ player, isCurrentUser, status, children }: {
  player: Player;
  isCurrentUser: boolean;
  status: string | null;
  children: ReactNode;
}) {
  return (
    <li data-player={player.id} className="flex min-h-[62px] flex-wrap items-center gap-x-3 gap-y-1 border-t border-(--ante-border) py-2 lg:min-h-[68px]">
      <div className="min-w-0 flex-1 basis-[6em] wrap-anywhere">
        <h3 className="text-lg font-semibold"><bdi>{player.name}</bdi>{isCurrentUser ? " (you)" : ""}</h3>
        {status ? <p className="text-sm text-gray-600">{status}</p> : null}
      </div>
      {children}
    </li>
  );
}

/** One row per player. Hosts can edit everyone's amount; players can edit their own. */
export default function CashOutEntry({
  ref,
  snapshot,
  currentPlayerId,
  isHost,
  onSaveCashOut,
}: CashOutEntryProps) {
  const rows = useRef(new Set<CashOutEntryHandle["flush"]>());
  const [register] = useState(() => (flush: CashOutEntryHandle["flush"]) => {
    rows.current.add(flush);
    return () => void rows.current.delete(flush);
  });
  useImperativeHandle(ref, () => ({
    flush: async () => (await Promise.all([...rows.current].map((flush) => flush()))).every(Boolean),
  }), []);
  // The amount this viewer can act on comes first.
  const orderedPlayers = [...snapshot.players].sort((first, second) =>
    Number(second.id === currentPlayerId) - Number(first.id === currentPlayerId));

  return (
    <>
    {isHost && uncheckedCashOutPlayerIds(snapshot).size > 0 ? (
      <p className="font-semibold">These counts are from before you went back. Check each one.</p>
    ) : null}
    <ul aria-label="Cash-outs">
      {orderedPlayers.map((player) => {
        const locked = snapshot.earlyCashOuts.some((item) => item.player_id === player.id && item.status === "locked");
        const self = player.id === currentPlayerId;
        if (!isHost && currentPlayerId && !self) {
          const cashOut = getPlayerCashOut(snapshot, player.id);
          return (
            <RowShell key={player.id} player={player} isCurrentUser={false} status={locked ? "Cashed out early" : player.left_at ? "Left early" : null}>
              <span className="text-lg font-semibold tabular-nums">{cashOut ? formatMoney(cashOut.amount) : "Not entered"}</span>
            </RowShell>
          );
        }
        return (
          <CashOutRow
            key={player.id}
            player={player}
            snapshot={snapshot}
            editable={!locked && snapshot.game.status === "settling" && (isHost || self)}
            isCurrentUser={self}
            earlyCashOutLocked={locked}
            onSaveCashOut={onSaveCashOut}
            register={register}
          />
        );
      })}
    </ul>
    </>
  );
}
