import type { BuyIn, EarlyCashOut, GameSnapshot, Player } from "./types";
import type { SettlementMode } from "./payments";

export interface Transfer {
  from: string;
  to: string;
  amount: number;
  fromPlayerId: string | null;
  toPlayerId: string | null;
}

export interface PlayerTransfers {
  outgoing: Transfer[];
  incoming: Transfer[];
}

/** A payment paired with the ledger mode that identifies its completion state. */
export interface SettlementPaymentTransfer {
  transfer: Transfer;
  mode: SettlementMode;
  /** Needed to update the immutable early-exit payment record. */
  earlyCashOut?: EarlyCashOut;
}

export interface PlayerPaymentTransfers {
  outgoing: SettlementPaymentTransfer[];
  incoming: SettlementPaymentTransfer[];
}

export interface PlayerSettlementHeadline {
  remainingOutgoing: number;
  remainingIncoming: number;
  status: "unknown" | "owe" | "owed" | "both" | "square";
  showNetResult: boolean;
}

/** Computes remaining totals and whether the full-night net adds new information. */
export function summarizePlayerSettlement(
  outgoing: SettlementPaymentTransfer[],
  incoming: SettlementPaymentTransfer[],
  isSettled: (payment: SettlementPaymentTransfer) => boolean,
  statusKnown: boolean,
  finalNet?: number,
): PlayerSettlementHeadline {
  const hasFinalNet = typeof finalNet === "number" && Number.isFinite(finalNet);
  if (!statusKnown) {
    return {
      remainingOutgoing: 0,
      remainingIncoming: 0,
      status: "unknown",
      showNetResult: hasFinalNet,
    };
  }

  const remainingOutgoing = round2(
    outgoing.reduce((sum, item) => (isSettled(item) ? sum : sum + item.transfer.amount), 0),
  );
  const remainingIncoming = round2(
    incoming.reduce((sum, item) => (isSettled(item) ? sum : sum + item.transfer.amount), 0),
  );

  let status: PlayerSettlementHeadline["status"] = "square";
  if (remainingOutgoing >= EPSILON && remainingIncoming >= EPSILON) {
    status = "both";
  } else if (remainingOutgoing >= EPSILON) {
    status = "owe";
  } else if (remainingIncoming >= EPSILON) {
    status = "owed";
  }

  const headlineMatchesNet =
    hasFinalNet &&
    status !== "both" &&
    Math.abs(round2(remainingIncoming - remainingOutgoing) - round2(finalNet)) < EPSILON;

  return {
    remainingOutgoing,
    remainingIncoming,
    status,
    showNetResult: hasFinalNet && !headlineMatchesNet,
  };
}

export interface PlayerNet {
  playerId: string;
  name: string;
  net: number;
}

export interface PlayerNetChange {
  playerId: string;
  name: string;
  before: number;
  adjustment: number;
  final: number;
}

export type DiscrepancyAllocationMethod = "proportional" | "selected" | "custom";

export interface PlayerDiscrepancyAllocation {
  playerId: string;
  amount: number;
}

export interface DiscrepancyAllocation {
  method: DiscrepancyAllocationMethod;
  /** Missing on new calculations means v2; persisted unversioned plans use v1. */
  roundingVersion?: 1 | 2;
  /** Player ids sharing the adjustment. Empty means every eligible player. */
  playerIds: string[];
  /** Exact positive amounts used by the advanced custom method. */
  playerAllocations?: PlayerDiscrepancyAllocation[];
}

/** The signed funding credit/debt that follows a player into settlement. */
export function getPlayerFundingAdjustment(
  buyIns: BuyIn[],
  playerId: string
): number {
  return round2(buyIns.reduce((total, buyIn) => {
    if (!buyIn.verified || !buyIn.fronted_by_player_id) return total;
    if (buyIn.fronted_by_player_id === playerId) return total + buyIn.amount;
    if (buyIn.player_id === playerId) return total - buyIn.amount;
    return total;
  }, 0));
}

function verifiedBuyInTotal(buyIns: BuyIn[], playerId: string): number {
  return buyIns
    .filter((buyIn) => buyIn.verified && buyIn.player_id === playerId)
    .reduce((total, buyIn) => total + buyIn.amount, 0);
}

/** Calculates the amount a departing player settles with the table host. */
export function calculateEarlyCashOutNet(
  buyIns: BuyIn[],
  playerId: string,
  cashOutAmount: number
): number {
  const invested = verifiedBuyInTotal(buyIns, playerId);
  return round2(cashOutAmount - invested + getPlayerFundingAdjustment(buyIns, playerId));
}

/** Prior early payments roll forward when their former host also leaves. */
export function getEarlyCashOutCarry(earlyCashOuts: EarlyCashOut[], playerId: string): number {
  return round2(earlyCashOuts.reduce((carry, item) => item.status === "locked" && item.bank_player_id === playerId
    ? carry + (item.net_amount ?? 0) : carry, 0));
}

export function getEarlyCashOutReview(snapshot: GameSnapshot, request: EarlyCashOut) {
  const playerId = request.player_id;
  const buyInAmount = round2(verifiedBuyInTotal(snapshot.buyIns, playerId));
  const fundingAdjustment = getPlayerFundingAdjustment(snapshot.buyIns, playerId);
  const priorCarry = getEarlyCashOutCarry(snapshot.earlyCashOuts, playerId);
  return {
    hostId: snapshot.players.find((player) => player.is_host && !player.left_at)?.id,
    buyInAmount,
    fundingAdjustment,
    priorCarry,
    net: round2(request.cash_out_amount - buyInAmount + fundingAdjustment + priorCarry),
    pendingCount: snapshot.buyIns.filter((buyIn) => !buyIn.verified
      && (buyIn.player_id === playerId || buyIn.fronted_by_player_id === playerId)).length,
  };
}

/** Returns the one fixed host/player payment for a locked early cash-out. */
export function getEarlyCashOutTransfer(
  earlyCashOut: Pick<EarlyCashOut, "player_id" | "bank_player_id" | "status" | "net_amount">,
  players: Pick<Player, "id" | "name">[]
): Transfer | null {
  const net = earlyCashOut.net_amount;
  const bank = players.find((player) => player.id === earlyCashOut.bank_player_id);
  const player = players.find((item) => item.id === earlyCashOut.player_id);
  if (earlyCashOut.status !== "locked" || net == null || !bank || !player || Math.abs(net) <= EPSILON) {
    return null;
  }
  return net > 0
    ? {
        from: bank.name,
        to: player.name,
        amount: round2(net),
        fromPlayerId: bank.id,
        toPlayerId: player.id,
      }
    : {
        from: player.name,
        to: bank.name,
        amount: round2(Math.abs(net)),
        fromPlayerId: player.id,
        toPlayerId: bank.id,
      };
}

/**
 * Removes locked early leavers from the remaining plan and rolls each signed
 * result into the host who settled it. Chronological processing also supports
 * a banker who later cashes out against a successor.
 */
export function rollForwardEarlyCashOuts(
  nets: PlayerNet[],
  earlyCashOuts: Pick<EarlyCashOut, "player_id" | "bank_player_id" | "status" | "net_amount" | "locked_at">[]
): PlayerNet[] {
  const remaining = new Map(nets.map((player) => [player.playerId, { ...player }]));
  const locked = earlyCashOuts
    .filter((item) => item.status === "locked" && item.bank_player_id && item.net_amount != null)
    .sort((left, right) => (left.locked_at ?? "").localeCompare(right.locked_at ?? ""));

  for (const earlyCashOut of locked) {
    const bank = remaining.get(earlyCashOut.bank_player_id!);
    if (bank) bank.net = round2(bank.net + earlyCashOut.net_amount!);
    remaining.delete(earlyCashOut.player_id);
  }
  return Array.from(remaining.values());
}

/** Apply the remaining plan's discrepancy adjustments to each player's full-night result. */
export function getFullNightNets(
  fullNightNets: PlayerNet[], remainingNets: PlayerNet[], adjustedRemainingNets: PlayerNet[],
): PlayerNet[] {
  const adjustments = new Map(getPlayerNetChanges(remainingNets, adjustedRemainingNets)
    .map(({ playerId, adjustment }) => [playerId, adjustment]));
  return fullNightNets.map((player) => ({
    ...player,
    net: round2(player.net + (adjustments.get(player.playerId) ?? 0)),
  }));
}

export function discrepancyAllocationLabel(
  method: DiscrepancyAllocationMethod
): string {
  switch (method) {
    case "proportional":
      return "all affected players, proportional";
    case "selected":
      return "chosen players, proportional";
    case "custom":
      return "exact amounts";
  }
}

/** Returns only the payments that involve one player, with actions first. */
export function getPlayerTransfers(
  transfers: Transfer[],
  playerId: string
): PlayerTransfers {
  return {
    outgoing: transfers.filter((transfer) => transfer.fromPlayerId === playerId),
    incoming: transfers.filter((transfer) => transfer.toPlayerId === playerId),
  };
}

/**
 * Returns a player's obligations across the final plan and locked early exits.
 * Keeping the mode with each transfer prevents an early-exit acknowledgement
 * from being confused with the final settlement payment that happens to have
 * the same parties and amount.
 */
export function getPlayerPaymentTransfers(
  payments: SettlementPaymentTransfer[],
  playerId: string
): PlayerPaymentTransfers {
  return {
    outgoing: payments.filter(({ transfer }) => transfer.fromPlayerId === playerId),
    incoming: payments.filter(({ transfer }) => transfer.toPlayerId === playerId),
  };
}

export function isPlayerInTransfer(
  transfer: Transfer,
  playerId: string | null
): boolean {
  return Boolean(
    playerId
      && (transfer.fromPlayerId === playerId || transfer.toPlayerId === playerId)
  );
}

/**
 * Applies who-paid-for-whom adjustments without changing chip accounting.
 * The beneficiary still owns the buy-in and its chips; only the final debt is
 * shifted from the beneficiary to the player who fronted the cash.
 */
export function applyFundingAdjustments(
  players: PlayerNet[],
  buyIns: Pick<BuyIn, "player_id" | "fronted_by_player_id" | "amount">[]
): PlayerNet[] {
  const adjustments = new Map<string, number>();

  for (const buyIn of buyIns) {
    const lenderId = buyIn.fronted_by_player_id;
    if (!lenderId || lenderId === buyIn.player_id) continue;
    adjustments.set(
      buyIn.player_id,
      (adjustments.get(buyIn.player_id) ?? 0) - buyIn.amount
    );
    adjustments.set(
      lenderId,
      (adjustments.get(lenderId) ?? 0) + buyIn.amount
    );
  }

  return players.map((player) => ({
    ...player,
    net: round2(player.net + (adjustments.get(player.playerId) ?? 0)),
  }));
}

/**
 * Brings an otherwise unbalanced set of nets back to zero after the table has
 * explicitly agreed how to treat a cash discrepancy. A positive discrepancy
 * (less cash out than bought in) reduces losses; a negative discrepancy
 * reduces winnings. This keeps the adjustment on the side that otherwise
 * over-claims the available cash.
 */
export function applyDiscrepancyAllocation(
  players: PlayerNet[],
  discrepancy: number,
  allocation: DiscrepancyAllocation
): PlayerNet[] {
  const amount = round2(Math.abs(discrepancy));
  if (!Number.isFinite(amount) || amount < EPSILON) return players;

  const eligible = players.filter((player) =>
    discrepancy > 0 ? player.net < -EPSILON : player.net > EPSILON
  );

  if (allocation.method === "custom") {
    const eligibleById = new Map(
      eligible.map((player) => [player.playerId, player])
    );
    const customAdjustments = new Map<string, number>();
    let allocatedTotal = 0;

    for (const item of allocation.playerAllocations ?? []) {
      const player = eligibleById.get(item.playerId);
      const itemAmount = round2(item.amount);
      if (
        !player
        || customAdjustments.has(item.playerId)
        || !Number.isFinite(itemAmount)
        || itemAmount < EPSILON
        || itemAmount > Math.abs(player.net) + EPSILON
      ) {
        return players;
      }
      customAdjustments.set(
        item.playerId,
        discrepancy > 0 ? itemAmount : -itemAmount
      );
      allocatedTotal = round2(allocatedTotal + itemAmount);
    }

    if (
      customAdjustments.size === 0
      || Math.abs(allocatedTotal - amount) >= EPSILON
    ) {
      return players;
    }

    return players.map((player) => ({
      ...player,
      net: round2(player.net + (customAdjustments.get(player.playerId) ?? 0)),
    }));
  }

  const selected = allocation.method === "selected"
    ? eligible.filter((player) => allocation.playerIds.includes(player.playerId))
    : eligible;
  const adjustments = new Map<string, number>();
  if (allocation.roundingVersion === 1) {
    // Finalized games must retain the exact amounts and payment keys agreed
    // under the original algorithm, even when its remainder was negative.
    const capacity = selected.reduce((sum, player) => sum + Math.abs(player.net), 0);
    if (selected.length === 0 || capacity + EPSILON < amount) return players;
    let remaining = amount;
    selected.forEach((player, index) => {
      const share = index === selected.length - 1
        ? remaining
        : round2(amount * Math.abs(player.net) / capacity);
      adjustments.set(player.playerId, discrepancy > 0 ? share : -share);
      remaining = round2(remaining - share);
    });
  } else {
    const amountCents = Math.round(amount * 100);
    const capacities = selected.map((player) => Math.round(Math.abs(player.net) * 100));
    const capacityCents = capacities.reduce((sum, cents) => sum + cents, 0);
    if (selected.length === 0 || !Number.isSafeInteger(amountCents)
      || capacities.some((cents) => !Number.isSafeInteger(cents) || cents <= 0)
      || !Number.isSafeInteger(capacityCents) || capacityCents < amountCents) return players;

    // Largest remainder in integer cents: floor each quota, then give each
    // spare cent to the largest remainder. Stable input order breaks ties
    // (room readers order players by joined_at, id, matching PostgreSQL).
    // BigInt keeps products exact across the ledger's numeric(10,2) range.
    const total = BigInt(capacityCents);
    const shares = selected.map((player, index) => {
      const numerator = BigInt(amountCents) * BigInt(capacities[index]);
      return { player, index, cents: Number(numerator / total), remainder: numerator % total };
    });
    let remaining = amountCents - shares.reduce((sum, share) => sum + share.cents, 0);
    const ranked = [...shares].sort((left, right) => left.remainder === right.remainder
      ? left.index - right.index : left.remainder > right.remainder ? -1 : 1);
    for (const share of ranked) {
      if (remaining === 0) break;
      share.cents += 1;
      remaining -= 1;
    }
    for (const share of shares) {
      adjustments.set(share.player.playerId, (discrepancy > 0 ? share.cents : -share.cents) / 100);
    }
  }

  return players.map((player) => ({
    ...player,
    net: round2(player.net + (adjustments.get(player.playerId) ?? 0)),
  }));
}

/** Compares the recorded result with the final result after a discrepancy decision. */
export function getPlayerNetChanges(
  beforeNets: PlayerNet[],
  finalNets: PlayerNet[]
): PlayerNetChange[] {
  const beforeByPlayerId = new Map(
    beforeNets.map((player) => [player.playerId, player])
  );

  return finalNets.map((player) => {
    const before = beforeByPlayerId.get(player.playerId)?.net ?? player.net;
    return {
      playerId: player.playerId,
      name: player.name,
      before,
      adjustment: round2(player.net - before),
      final: player.net,
    };
  });
}

const EPSILON = 0.005;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Greedy minimum-transfers settlement:
 * 1. Separate creditors (net > EPSILON) and debtors (net < -EPSILON); ignore
 *    near-zero nets so balanced players never appear in a transfer.
 * 2. Sort both by absolute net descending.
 * 3. Pair the largest creditor with the largest debtor, transfer the smaller
 *    of the two amounts, and drop anyone who reaches ~0 (<= 0.005).
 * 4. Return transfers sorted by amount descending.
 */
export function calculateMinTransfers(players: PlayerNet[]): Transfer[] {
  const creditors = players
    .filter((p) => p.net > EPSILON)
    .map((p) => ({ ...p }))
    .sort((a, b) => b.net - a.net);

  const debtors = players
    .filter((p) => p.net < -EPSILON)
    .map((p) => ({ ...p }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));

  const transfers: Transfer[] = [];

  while (creditors.length > 0 && debtors.length > 0) {
    const creditor = creditors[0];
    const debtor = debtors[0];
    const transfer = Math.min(creditor.net, Math.abs(debtor.net));

    transfers.push({
      from: debtor.name,
      to: creditor.name,
      amount: round2(transfer),
      fromPlayerId: debtor.playerId,
      toPlayerId: creditor.playerId,
    });

    creditor.net -= transfer;
    debtor.net += transfer;

    if (Math.abs(creditor.net) <= EPSILON) {
      creditors.shift();
    }
    if (Math.abs(debtor.net) <= EPSILON) {
      debtors.shift();
    }
  }

  return transfers.sort((a, b) => b.amount - a.amount);
}

/**
 * Bank-style settlement: every player (except the bank) either pays the
 * bank (net < 0) or gets paid by the bank (net > 0). Players with
 * |net| <= 0.005 are ignored.
 */
export function calculateBankSettlement(
  players: PlayerNet[],
  bankPlayerId: string
): Transfer[] {
  const transfers: Transfer[] = [];

  for (const player of players) {
    if (player.playerId === bankPlayerId) {
      continue;
    }

    const net = player.net;
    if (Math.abs(net) <= EPSILON) {
      continue;
    }

    if (net < 0) {
      transfers.push({
        from: player.name,
        to: "Bank",
        amount: round2(Math.abs(net)),
        fromPlayerId: player.playerId,
        toPlayerId: bankPlayerId,
      });
    } else {
      transfers.push({
        from: "Bank",
        to: player.name,
        amount: round2(net),
        fromPlayerId: bankPlayerId,
        toPlayerId: player.playerId,
      });
    }
  }

  return transfers;
}
