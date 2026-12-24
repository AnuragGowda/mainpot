"use client";

import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  Plus,
  Users,
  X,
} from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import { formatCurrency, formatSignedNet, round2 } from "@/lib/format";
import {
  applyDiscrepancyAllocation,
  calculateMinTransfers,
  getPlayerNetChanges,
  type DiscrepancyAllocationMethod,
} from "@/lib/settlement";

import { MAX_CURRENCY_AMOUNT, validateCurrencyAmount } from "@/lib/currency-input";
import { settlementExample } from "@/lib/settlement-example";
import { lobbyNameKey } from "@/lib/name-validation";

type CalculatorPlayer = {
  id: number;
  name: string;
  moneyIn: string;
  stacksOut: string;
};

const initialPlayers: CalculatorPlayer[] = settlementExample.map(({ id, name, moneyIn, cashOut }) => ({
  id,
  name,
  moneyIn: String(moneyIn),
  stacksOut: cashOut.toFixed(2),
}));

const inputClass =
  "h-11 w-full rounded-lg border border-[var(--ante-field-border)] bg-white px-2 text-sm sm:px-3 text-gray-950 outline-none transition placeholder:text-[var(--ante-field-hint)] focus:border-gray-950 focus:ring-2 focus:ring-gray-950/10";

export default function SettlementCalculator() {
  const [players, setPlayers] = useState(initialPlayers);
  const [usingExample, setUsingExample] = useState(true);
  const nextPlayerId = useRef(Math.max(...initialPlayers.map(({ id }) => id)) + 1);
  const pendingFocus = useRef<number | null>(null);
  const adjustmentDisclosure = useRef<HTMLDetailsElement>(null);

  useLayoutEffect(() => {
    if (pendingFocus.current !== null) {
      document.getElementById(`player-${pendingFocus.current}`)?.focus();
      pendingFocus.current = null;
    }
  }, [players]);
  const [allocationMethod, setAllocationMethod] =
    useState<DiscrepancyAllocationMethod | null>(null);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<string[]>([]);
  const [customAmounts, setCustomAmounts] = useState<Record<string, string>>({});

  const inputErrors = players.map((player) => ({
    moneyIn: validateCurrencyAmount(player.moneyIn, { allowBlank: true }),
    stacksOut: validateCurrencyAmount(player.stacksOut, { allowBlank: true }),
  }));
  const invalidInputs = inputErrors.some((errors) => errors.moneyIn || errors.stacksOut);
  const incompleteAmounts = players.some(
    (player) => !player.moneyIn.trim() || !player.stacksOut.trim()
  );

  const result = useMemo(() => {
    const rows = players.map((player, index) => ({
      ...player,
      name: lobbyNameKey(player.name) ? player.name.trim() : `Player ${index + 1}`,
      moneyIn: validateCurrencyAmount(player.moneyIn, { allowBlank: true }) ? 0 : Number(player.moneyIn),
      stacksOut: validateCurrencyAmount(player.stacksOut, { allowBlank: true }) ? 0 : Number(player.stacksOut),
    }));
    const totalIn = round2(
      rows.reduce((total, player) => total + player.moneyIn, 0)
    );
    const totalOut = round2(
      rows.reduce((total, player) => total + player.stacksOut, 0)
    );
    const difference = round2(totalIn - totalOut);
    const balanced = Math.abs(difference) < 0.005;
    const baseNets = rows.map((player) => ({
      playerId: String(player.id),
      name: player.name,
      net: round2(player.stacksOut - player.moneyIn),
    }));
    const firstSeat = new Map<string, number>();
    const duplicateNameIds = new Set<number>();
    for (const row of rows) {
      const key = lobbyNameKey(row.name);
      const first = firstSeat.get(key);
      if (first === undefined) firstSeat.set(key, row.id);
      else duplicateNameIds.add(first).add(row.id);
    }
    const eligiblePlayers = baseNets.filter((player) =>
      difference > 0 ? player.net < -0.005 : player.net > 0.005
    );
    const selectedEligiblePlayers = eligiblePlayers.filter((player) =>
      selectedPlayerIds.includes(player.playerId)
    );
    const selectedCapacity = round2(
      selectedEligiblePlayers.reduce(
        (total, player) => total + Math.abs(player.net),
        0
      )
    );
    const customPlayerAllocations = eligiblePlayers
      .map((player) => ({
        playerId: player.playerId,
        amount: round2(Number(customAmounts[player.playerId] ?? 0)),
      }))
      .filter((item) => Number.isFinite(item.amount) && item.amount >= 0.005);
    const customAllocatedTotal = round2(
      customPlayerAllocations.reduce((total, item) => total + item.amount, 0)
    );
    const customHasInvalidAmount = eligiblePlayers.some((player) => {
      const raw = customAmounts[player.playerId] ?? "";
      if (raw.trim() === "") return false;
      const parsed = round2(Number(raw));
      return Boolean(validateCurrencyAmount(raw))
        || parsed < 0
        || parsed > Math.abs(player.net) + 0.005;
    });
    const customAllocationValid = customPlayerAllocations.length > 0
      && !customHasInvalidAmount
      && Math.abs(customAllocatedTotal - Math.abs(difference)) < 0.005;
    const allocationValid = balanced
      || allocationMethod === "proportional"
      || (allocationMethod === "selected" && selectedCapacity + 0.005 >= Math.abs(difference))
      || (allocationMethod === "custom" && customAllocationValid);
    const adjustedNets = !balanced && allocationValid && allocationMethod
        ? applyDiscrepancyAllocation(baseNets, difference, {
            method: allocationMethod,
            playerIds: allocationMethod === "custom"
              ? customPlayerAllocations.map((item) => item.playerId)
              : selectedPlayerIds,
            playerAllocations: allocationMethod === "custom"
              ? customPlayerAllocations
              : undefined,
          })
        : baseNets;
    const transfers = allocationValid && duplicateNameIds.size === 0
      ? calculateMinTransfers(adjustedNets)
      : [];

    return {
      totalIn,
      totalOut,
      difference,
      balanced,
      eligiblePlayers,
      selectedCapacity,
      customAllocatedTotal,
      customHasInvalidAmount,
      allocationValid,
      baseNets,
      adjustedNets,
      transfers,
      duplicateNameIds,
    };
  }, [allocationMethod, customAmounts, players, selectedPlayerIds]);

  const { duplicateNameIds } = result;
  const discrepancyAmount = Math.abs(result.difference);
  const affectedSide = result.difference < 0 ? "winners" : "losing players";
  const presetTitle =
    result.difference < 0
      ? "Adjust all winners proportionally"
      : "Adjust all losing players proportionally";
  const presetDescription =
    result.difference < 0
      ? "Larger wins absorb more of the difference."
      : "Larger losses receive more of the adjustment.";

  function resetAdjustment() {
    if (adjustmentDisclosure.current) adjustmentDisclosure.current.open = false;
    setAllocationMethod(null);
    setSelectedPlayerIds([]);
    setCustomAmounts({});
  }

  function updatePlayer(
    id: number,
    field: "name" | "moneyIn" | "stacksOut",
    value: string
  ) {
    setUsingExample(false);
    if (field !== "name") resetAdjustment();
    setPlayers((current) =>
      current.map((player) =>
        player.id === id ? { ...player, [field]: value } : player
      )
    );
  }

  function addPlayer() {
    setUsingExample(false);
    resetAdjustment();
    const id = nextPlayerId.current++;
    pendingFocus.current = id;
    setPlayers((current) => [...current, { id, name: "", moneyIn: "", stacksOut: "" }]);
  }

  function removePlayer(id: number) {
    setUsingExample(false);
    resetAdjustment();
    setPlayers((current) =>
      current.length > 2
        ? current.filter((player) => player.id !== id)
        : current
    );
  }

  function clearExample() {
    setPlayers([
      { id: 1, name: "", moneyIn: "", stacksOut: "" },
      { id: 2, name: "", moneyIn: "", stacksOut: "" },
    ]);
    setUsingExample(false);
    resetAdjustment();
    pendingFocus.current = 1;
  }

  function toggleSelectedPlayer(playerId: string) {
    setSelectedPlayerIds((current) =>
      current.includes(playerId)
        ? current.filter((id) => id !== playerId)
        : [...current, playerId]
    );
  }

  return (
    <section
      id="calculator"
      tabIndex={-1}
      aria-labelledby="calculator-heading"
      className="px-4 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gray-950 sm:px-6 sm:py-6"
    >
      <div className="mx-auto w-full max-w-6xl overflow-hidden rounded-xl border border-gray-300 bg-white">
        <header className="flex flex-wrap items-center justify-between gap-x-4 border-b border-gray-300 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <h2 id="calculator-heading" className="text-lg font-semibold tracking-tight">Settlement worksheet</h2>
            <p className="mt-1 text-sm text-gray-600">
              {usingExample ? "Example data · Edit any value to try it." : "Enter 0 for no buy-ins or no chips to cash out."} Nothing is saved.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 text-sm">
            {usingExample && <Button variant="ghost" className="-ml-3 px-3 underline decoration-gray-400 underline-offset-4" onClick={clearExample}>Clear example</Button>}
            <a href="#calculator-results" className="inline-flex min-h-11 items-center rounded-sm font-medium text-gray-700 underline decoration-gray-400 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950 lg:hidden">View payments ↓</a>
          </div>
        </header>
        <div className="grid lg:grid-cols-[minmax(0,1.18fr)_minmax(0,0.82fr)]">
          <div className="bg-white p-4 sm:p-6 lg:border-r lg:border-gray-300">
            <div className="mb-3 hidden md:grid-cols-[minmax(0,1fr)_minmax(0,8.5rem)_minmax(0,8.5rem)_2.75rem] gap-3 text-sm font-medium text-gray-700 md:grid">
              <span>Player</span>
              <span>Money in</span>
              <span>Final stack</span>
              <span className="sr-only">Remove player</span>
            </div>

            <div className="space-y-3">
              {players.map((player, index) => (
                <div
                  key={player.id}
                  className="grid grid-cols-[minmax(0,1fr)_2.75rem] gap-2 border-b border-gray-200 pb-3 md:grid-cols-[minmax(0,1fr)_minmax(0,8.5rem)_minmax(0,8.5rem)_2.75rem] md:items-start md:gap-3 md:border-0 md:p-0"
                >
                  <div className="min-w-0">
                    <label
                      className="sr-only"
                      htmlFor={`player-${player.id}`}
                    >
                      Player {index + 1}
                    </label>
                    <input
                      id={`player-${player.id}`}
                      aria-invalid={duplicateNameIds.has(player.id)}
                      aria-describedby={duplicateNameIds.has(player.id) ? `player-name-error-${player.id}` : undefined}
                      value={player.name}
                      onChange={(event) =>
                        updatePlayer(player.id, "name", event.target.value)
                      }
                      placeholder={`Player ${index + 1}`}
                      className={inputClass}
                    />
                    {duplicateNameIds.has(player.id) && <p id={`player-name-error-${player.id}`} className="mt-1 text-xs text-red-700">Name already in use. Try adding an initial.</p>}
                  </div>
                  <div className="col-span-2 row-start-2 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7.25rem),1fr))] items-start gap-2 md:contents">
                    <div className="min-w-0">
                      <label
                        className="mb-1.5 block text-sm font-medium text-gray-700 md:sr-only"
                        htmlFor={`money-in-${player.id}`}
                      >
                        Money in
                      </label>
                      <input
                        id={`money-in-${player.id}`}
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        type="text"
                        max={MAX_CURRENCY_AMOUNT}
                        aria-invalid={Boolean(inputErrors[index].moneyIn)}
                        aria-describedby={inputErrors[index].moneyIn ? `money-in-error-${player.id}` : undefined}
                        value={player.moneyIn}
                        onChange={(event) =>
                          updatePlayer(player.id, "moneyIn", event.target.value)
                        }
                        placeholder="0.00"
                        aria-label={`Money in for ${player.name || `player ${index + 1}`}`}
                        className={`${inputClass} tabular-nums`}
                      />
                      {inputErrors[index].moneyIn ? <p id={`money-in-error-${player.id}`} className="mt-1 text-xs text-red-700">{inputErrors[index].moneyIn}</p> : null}
                    </div>
                    <div className="min-w-0">
                      <label
                        className="mb-1.5 block text-sm font-medium text-gray-700 md:sr-only"
                        htmlFor={`stacks-out-${player.id}`}
                      >
                        Final stack
                      </label>
                      <input
                        id={`stacks-out-${player.id}`}
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        type="text"
                        max={MAX_CURRENCY_AMOUNT}
                        aria-invalid={Boolean(inputErrors[index].stacksOut)}
                        aria-describedby={inputErrors[index].stacksOut ? `stacks-out-error-${player.id}` : undefined}
                        value={player.stacksOut}
                        onChange={(event) =>
                          updatePlayer(player.id, "stacksOut", event.target.value)
                        }
                        placeholder="0.00"
                        aria-label={`Final stack for ${player.name || `player ${index + 1}`}`}
                        className={`${inputClass} tabular-nums`}
                      />
                      {inputErrors[index].stacksOut ? <p id={`stacks-out-error-${player.id}`} className="mt-1 text-xs text-red-700">{inputErrors[index].stacksOut}</p> : null}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => removePlayer(player.id)}
                    disabled={players.length <= 2}
                    aria-label={`Remove ${player.name || `player ${index + 1}`}`}
                    className="grid h-11 w-11 place-items-center rounded-lg text-gray-600 transition hover:bg-gray-100 hover:text-gray-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    <X aria-hidden className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
            <Button variant="secondary" className="mt-4" leftIcon={<Plus aria-hidden="true" className="size-4" />} onClick={addPlayer}>
              Add player
            </Button>
          </div>

          <aside id="calculator-results" tabIndex={-1} aria-label="Settlement results" className="min-w-0 border-t border-gray-300 bg-(--ante-canvas) p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gray-950 sm:p-6 lg:border-t-0">
            {invalidInputs || incompleteAmounts ? (
              <p role="status" className="text-sm leading-6 text-gray-700">
                {invalidInputs
                  ? "Correct the highlighted amounts to calculate payments."
                  : "Enter money in and a final stack for every player. Enter 0 when either amount is zero."}
              </p>
            ) : <>
            <dl className="flex flex-wrap gap-x-4 gap-y-3 border-b border-gray-300 pb-4">
              <div className="min-w-0 flex-auto">
                <dt className="text-sm font-medium text-gray-700">Total buy-ins</dt>
                <dd className="mt-1 text-xl font-semibold wrap-anywhere tabular-nums text-gray-950">{formatCurrency(result.totalIn)}</dd>
              </div>
              <div className="min-w-0 flex-auto">
                <dt className="text-sm font-medium text-gray-700">Final stacks</dt>
                <dd className="mt-1 text-xl font-semibold wrap-anywhere tabular-nums text-gray-950">{formatCurrency(result.totalOut)}</dd>
              </div>
            </dl>

            {duplicateNameIds.size > 0 ? (
              <div role="alert" className="pt-4 text-sm leading-6 text-gray-800">
                <p className="font-semibold">Payments on hold</p>
                <p>Give each highlighted player a different name so everyone knows who to pay.</p>
                <button type="button" className="min-h-11 font-medium underline underline-offset-4"
                  onClick={() => document.getElementById(`player-${players.find((player) => duplicateNameIds.has(player.id))?.id}`)?.focus()}>
                  Review names
                </button>
              </div>
            ) : result.balanced ? (
              <p role="status" className="flex items-center gap-2 border-b border-gray-300 py-4 font-semibold text-emerald-800">
                <Check aria-hidden="true" className="size-5 shrink-0" /> Totals match
              </p>
            ) : (
              <div className="border-b border-gray-300 py-4">
                <div role="status" className="flex items-start gap-2 text-gray-950">
                  <AlertTriangle aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-amber-700" />
                  <div className="min-w-0">
                    {!result.allocationValid && <p className="font-semibold">Payments on hold</p>}
                    <p className="wrap-anywhere">
                      {result.difference < 0 ? "Final stacks exceed total buy-ins" : "Total buy-ins exceed final stacks"} by {formatCurrency(discrepancyAmount)}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-sm leading-6 text-gray-700">Check for missing buy-ins or miscounted stacks first.</p>
                <a href="#calculator" className="inline-flex min-h-11 items-center rounded-sm text-sm font-semibold text-gray-900 underline decoration-gray-400 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950">Back to worksheet</a>

                <details ref={adjustmentDisclosure} className="group mt-1 border-t border-gray-300">
                  <summary className="app-touch-row flex cursor-pointer list-none items-center justify-between gap-2 rounded-sm text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-950 [&::-webkit-details-marker]:hidden">
                    Agreed adjustment
                    <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-gray-700 group-open:rotate-180" />
                  </summary>
                  <p className="mb-3 text-sm leading-6 text-gray-700">If the table agrees to split the difference, choose a method to preview payments.</p>
                  <fieldset className="min-w-0 space-y-2">
                    <legend className="sr-only">Discrepancy allocation</legend>
                    <label
                      className={`block cursor-pointer rounded-lg border p-3 transition ${
                        allocationMethod === "proportional"
                          ? "border-gray-950 bg-white"
                          : "border-gray-300 bg-transparent hover:bg-white/70"
                      }`}
                    >
                      <span className="flex gap-3">
                        <input
                          type="radio"
                          name="calculator-allocation"
                          checked={allocationMethod === "proportional"}
                          onChange={() => setAllocationMethod("proportional")}
                          className="mt-1 size-4 shrink-0"
                        />
                        <span>
                          <span className="block text-sm font-semibold text-gray-950">
                            {presetTitle}
                          </span>
                          <span className="mt-1 block text-sm leading-5 text-gray-600">
                            {presetDescription}
                          </span>
                        </span>
                      </span>
                    </label>
                    <label
                      className={`block cursor-pointer rounded-lg border p-3 transition ${
                        allocationMethod === "selected"
                          ? "border-gray-950 bg-white"
                          : "border-gray-300 bg-transparent hover:bg-white/70"
                      }`}
                    >
                      <span className="flex gap-3">
                        <input
                          type="radio"
                          name="calculator-allocation"
                          checked={allocationMethod === "selected"}
                          onChange={() => setAllocationMethod("selected")}
                          className="mt-1 size-4 shrink-0"
                        />
                        <span>
                          <span className="block text-sm font-semibold text-gray-950">
                            Choose specific players
                          </span>
                          <span className="mt-1 block text-sm leading-5 text-gray-600">
                            Adjust only the selected {affectedSide}. Multiple selections are weighted by result.
                          </span>
                        </span>
                      </span>
                    </label>
                    <label
                      className={`block cursor-pointer rounded-lg border p-3 transition ${
                        allocationMethod === "custom"
                          ? "border-gray-950 bg-white"
                          : "border-gray-300 bg-transparent hover:bg-white/70"
                      }`}
                    >
                      <span className="flex gap-3">
                        <input
                          type="radio"
                          name="calculator-allocation"
                          checked={allocationMethod === "custom"}
                          onChange={() => setAllocationMethod("custom")}
                          className="mt-1 size-4 shrink-0"
                        />
                        <span>
                          <span className="block text-sm font-semibold text-gray-950">
                            Enter exact amounts
                          </span>
                          <span className="mt-1 block text-sm leading-5 text-gray-600">
                            Advanced: specify each eligible player&apos;s exact adjustment.
                          </span>
                        </span>
                      </span>
                    </label>
                  </fieldset>

                  {allocationMethod === "selected" ? (
                    <fieldset className="mt-4">
                      <legend className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                        <Users aria-hidden className="h-3.5 w-3.5" />
                        Select {affectedSide}
                      </legend>
                      <div className="mt-2 divide-y divide-gray-200 rounded-xl border border-gray-300 bg-white px-3">
                        {result.eligiblePlayers.map((player) => (
                          <label
                            key={player.playerId}
                            className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 py-2 text-sm"
                          >
                            <span className="min-w-0 font-medium wrap-anywhere text-gray-800">
                              {player.name}
                            </span>
                            <span className="flex items-center gap-3">
                              <span className="text-xs tabular-nums text-gray-600">
                                {formatCurrency(Math.abs(player.net))} capacity
                              </span>
                              <input
                                type="checkbox"
                                checked={selectedPlayerIds.includes(
                                  player.playerId
                                )}
                                onChange={() =>
                                  toggleSelectedPlayer(player.playerId)
                                }
                                className="h-4 w-4"
                              />
                            </span>
                          </label>
                        ))}
                      </div>
                      {!result.allocationValid ? (
                        <p className="mt-2 text-sm leading-5 text-red-700">
                          Select enough result value to cover {formatCurrency(discrepancyAmount)}.
                          {" "}Selected: {formatCurrency(result.selectedCapacity)}.
                        </p>
                      ) : null}
                    </fieldset>
                  ) : null}

                  {allocationMethod === "custom" ? (
                    <fieldset className="mt-4">
                      <legend className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                        <Users aria-hidden className="h-3.5 w-3.5" />
                        Exact adjustments
                      </legend>
                      <p className="mt-2 text-sm leading-5 text-gray-600">
                        Assign {formatCurrency(discrepancyAmount)} without moving anyone past even.
                      </p>
                      <div className="mt-2 divide-y divide-gray-200 rounded-xl border border-gray-300 bg-white px-3">
                        {result.eligiblePlayers.map((player) => (
                          <label
                            key={player.playerId}
                            className="flex min-h-14 flex-wrap items-center justify-between gap-2 py-2 text-sm"
                          >
                            <span>
                              <span className="block font-medium wrap-anywhere text-gray-800">{player.name}</span>
                              <span className="block text-xs tabular-nums text-gray-600">
                                Up to {formatCurrency(Math.abs(player.net))}
                              </span>
                            </span>
                            <span className="relative w-full max-w-36">
                              <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-600">$</span>
                              <input
                                aria-label={`Exact discrepancy adjustment for ${player.name}`}
                                type="text"
                                inputMode="decimal"
                                min="0"
                                max={Math.abs(player.net)}
                                step="0.01"
                                placeholder="0.00"
                                value={customAmounts[player.playerId] ?? ""}
                                onChange={(event) => setCustomAmounts((current) => ({
                                  ...current,
                                  [player.playerId]: event.target.value,
                                }))}
                                className={`${inputClass} pl-7 text-right tabular-nums`}
                              />
                            </span>
                          </label>
                        ))}
                      </div>
                      <p className={`mt-2 text-sm leading-5 ${result.allocationValid ? "text-emerald-700" : "text-red-700"}`}>
                        Assigned {formatCurrency(result.customAllocatedTotal)} of {formatCurrency(discrepancyAmount)}
                        {result.customHasInvalidAmount ? ". Each amount must stay within that player’s result." : "."}
                      </p>
                    </fieldset>
                  ) : null}

                  {result.allocationValid ? (
                    <div className="mt-4 border-t border-gray-300 pt-3">
                      <p className="text-sm font-medium text-gray-700">
                        Result preview
                      </p>
                      <ul className="mt-2 space-y-2 text-sm">
                        {getPlayerNetChanges(result.baseNets, result.adjustedNets)
                          .filter((player) => Math.abs(player.adjustment) >= 0.005)
                          .map((player) => (
                            <li key={player.playerId} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                              <span className="min-w-0 font-medium wrap-anywhere text-gray-800">{player.name}</span>
                              <span className="wrap-anywhere tabular-nums text-gray-600">
                                {formatSignedNet(player.before)} <strong className="text-gray-950">{formatSignedNet(player.adjustment)}</strong> → {formatSignedNet(player.final)}
                              </span>
                            </li>
                          ))}
                      </ul>
                    </div>
                  ) : null}
                </details>
              </div>
            )}

            {result.allocationValid && duplicateNameIds.size === 0 && (
              <div className="pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <h3 className="font-semibold text-gray-950">{result.balanced ? "Payment list" : "Adjusted payment preview"}</h3>
                  <span className="text-sm font-medium text-gray-600">
                    {`${result.transfers.length} ${result.transfers.length === 1 ? "payment" : "payments"}`}
                  </span>
                </div>
                {!result.balanced && (
                  <p className="mt-1 text-sm text-gray-700">
                    Includes the proposed {formatCurrency(discrepancyAmount)} adjustment.
                  </p>
                )}
                {result.transfers.length ? (
                  <ol className="mt-2 divide-y divide-gray-200 border-y border-gray-300">
                    {result.transfers.map((transfer) => (
                      <li key={`${transfer.fromPlayerId}-${transfer.toPlayerId}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-3 text-sm">
                        <span className="min-w-0 flex-1 basis-32 wrap-anywhere">
                          <strong className="font-semibold text-gray-950">{transfer.from}</strong>
                          <ArrowRight aria-hidden="true" className="mx-2 inline size-4 text-gray-600" />
                          <span className="sr-only"> pays </span>
                          <strong className="font-semibold text-gray-950">{transfer.to}</strong>
                        </span>
                        <span className="ml-auto max-w-full font-semibold wrap-anywhere tabular-nums text-gray-950">
                          {formatCurrency(transfer.amount)}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="mt-3 text-sm text-gray-600">No payments needed. Everyone is square.</p>
                )}
              </div>
            )}
            </>}
          </aside>
        </div>
      </div>
    </section>
  );
}
