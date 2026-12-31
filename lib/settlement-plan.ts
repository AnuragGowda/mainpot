import { round2 } from "./format";
import { getPlayerCashOut, playerInvested, totalPot } from "./game";
import {
  applyDiscrepancyAllocation,
  applyFundingAdjustments,
  calculateBankSettlement,
  calculateMinTransfers,
  getEarlyCashOutTransfer,
  getFullNightNets,
  rollForwardEarlyCashOuts,
  wholeDollarAllocation,
  type DiscrepancyAllocation,
  type PlayerNet,
  type SettlementPaymentTransfer,
} from "./settlement";
import type { DiscrepancyAllocationRecord, FinalSettlementMode, GameSnapshot } from "./types";

/** The allocation the host saved for a count that did not add up. */
export function savedAllocation(snapshot: GameSnapshot): DiscrepancyAllocation | null {
  const saved = snapshot.game.discrepancy_allocation;
  if (!saved) return null;
  return {
    method: saved.method,
    roundingVersion: saved.rounding_version ?? 1,
    playerIds: saved.player_ids,
    basis: saved.basis,
    playerAllocations: saved.player_allocations?.map((item) => ({ playerId: item.player_id, amount: item.amount })),
  };
}

/** Buy-ins minus counted chips: positive when chips are missing. */
export function countDifference(snapshot: GameSnapshot) {
  return round2(totalPot(snapshot) - snapshot.cashOuts.reduce((sum, cashOut) => sum + cashOut.amount, 0));
}

/** The split to preview and save: whole dollars when every buy-in and count is whole. */
function splitAllocation(snapshot: GameSnapshot, nets: PlayerNet[], difference: number, allocation: DiscrepancyAllocation) {
  const whole = [...snapshot.buyIns.filter((buyIn) => buyIn.verified), ...snapshot.cashOuts]
    .every((entry) => Number.isInteger(entry.amount));
  return (whole && wholeDollarAllocation(nets, difference, allocation)) || allocation;
}

export function allocationRecord(allocation: DiscrepancyAllocation, amount: number): DiscrepancyAllocationRecord {
  return {
    method: allocation.method,
    rounding_version: 2,
    player_ids: allocation.playerIds,
    amount,
    basis: allocation.basis,
    player_allocations: allocation.playerAllocations?.map((item) => ({ player_id: item.playerId, amount: item.amount })),
  };
}

/**
 * Whether the saved split still settles the counts. Exact amounts do not follow
 * a later count change, so a proportional one is worked out again and compared.
 */
export function splitStands(snapshot: GameSnapshot) {
  const { nets, allocatedNets, difference } = buildSettlementPlan(snapshot);
  const saved = snapshot.game.discrepancy_allocation;
  if (!saved || Math.abs(saved.amount - Math.abs(difference)) >= 0.005) return false;
  if (Math.abs(allocatedNets.reduce((sum, player) => sum + player.net, 0)) >= 0.005) return false;
  // A turned-around difference would be paid by players who never saw the split.
  const sharing = new Set(nets.filter((player) => (difference > 0 ? player.net < 0 : player.net > 0)).map((player) => player.playerId));
  if (!saved.player_ids.every((id) => sharing.has(id))) return false;
  // A proportional split covers the whole side, so someone joining it asks again.
  if (saved.method === "proportional" && saved.player_ids.length !== sharing.size) return false;
  if (!saved.basis) return true;
  const shares = (items: DiscrepancyAllocation["playerAllocations"] = []) =>
    items.map((item) => `${item.playerId}:${item.amount}`).sort().join();
  const fresh = splitAllocation(snapshot, nets, difference, { method: saved.basis, roundingVersion: 2, playerIds: saved.player_ids });
  return shares(fresh.playerAllocations) === shares(savedAllocation(snapshot)?.playerAllocations);
}

/**
 * Results and payments for a game being counted or finished. The overrides
 * preview a decision that is not saved yet.
 */
export function buildSettlementPlan(snapshot: GameSnapshot, overrides: {
  allocation?: DiscrepancyAllocation | null;
  mode?: FinalSettlementMode;
  bankPlayerId?: string;
} = {}) {
  const { game, players } = snapshot;
  const difference = countDifference(snapshot);
  const rawNets = players.map((player) => ({
    playerId: player.id,
    name: player.name,
    net: round2((getPlayerCashOut(snapshot, player.id)?.amount ?? 0) - playerInvested(snapshot, player.id)),
  }));
  // Loans change who pays whom, never a result.
  const nets = rollForwardEarlyCashOuts(applyFundingAdjustments(rawNets, snapshot.buyIns), snapshot.earlyCashOuts);
  const allocation = Math.abs(difference) < 0.005
    ? null
    : overrides.allocation === undefined ? savedAllocation(snapshot)
      : overrides.allocation && splitAllocation(snapshot, nets, difference, overrides.allocation);
  const allocatedNets = allocation ? applyDiscrepancyAllocation(nets, difference, allocation) : nets;

  // A game locked before plans were stored has the fewest-payments plan.
  const lockedMode: FinalSettlementMode = game.settlement_mode === "bank" && game.settlement_bank_player_id ? "bank" : "min";
  const mode = game.status === "ended" ? lockedMode : overrides.mode ?? "min";
  const bankPlayerId = game.status === "ended" ? game.settlement_bank_player_id ?? "" : overrides.bankPlayerId ?? "";
  const bankName = players.find((player) => player.id === bankPlayerId)?.name;
  const transfers = mode === "min"
    ? calculateMinTransfers(allocatedNets)
    : bankPlayerId
      ? calculateBankSettlement(allocatedNets, bankPlayerId).map((transfer) => ({
          ...transfer,
          from: transfer.fromPlayerId === bankPlayerId ? bankName ?? "Bank" : transfer.from,
          to: transfer.toPlayerId === bankPlayerId ? bankName ?? "Bank" : transfer.to,
        }))
      : [];

  const lockedEarlyCashOuts = snapshot.earlyCashOuts.filter((item) => item.status === "locked");
  const earlyPayments = lockedEarlyCashOuts.flatMap((earlyCashOut) => {
    const transfer = getEarlyCashOutTransfer(earlyCashOut, players);
    return transfer ? [{ mode: "early_exit" as const, transfer, earlyCashOut }] : [];
  });
  const payments: SettlementPaymentTransfer[] = [...earlyPayments, ...transfers.map((transfer) => ({ mode, transfer }))];

  return {
    difference,
    rawNets,
    nets,
    allocation,
    allocatedNets,
    fullNightNets: getFullNightNets(rawNets, nets, allocatedNets),
    mode,
    bankName,
    transfers,
    lockedEarlyCashOuts,
    earlyPayments,
    payments,
  };
}
