import { describe, expect, it } from "vitest";
import { settlementPaymentKey } from "./payments";
import {
  applyDiscrepancyAllocation,
  calculateBankSettlement,
  calculateMinTransfers,
  getEarlyCashOutReview,
  getEarlyCashOutTransfer,
  getFullNightNets,
  getPlayerPaymentTransfers,
  rollForwardEarlyCashOuts,
  type PlayerNet,
  type SettlementPaymentTransfer,
} from "./settlement";
import { buildSummaryText } from "./summary";
import type { EarlyCashOut, Game, GameSnapshot, Player } from "./types";

const now = "2026-12-23T02:00:00Z";
const game: Game = {
  id: "room", code: "ABC234", name: "Friday Poker", host_user_id: null,
  host_session_id: "casey", host_name: "Casey", buy_in_amount: 20,
  status: "ended", host_is_anonymous: true, expires_at: null, created_at: now, ended_at: now,
};
const fullNight: PlayerNet[] = ([
  ["Casey", 20], ["Jordan", 10], ["Taylor", 0], ["Robin", 0],
  ["Avery", 0], ["Blair", 0], ["Morgan", -10], ["Sam", -20],
] as const).map(([name, net]) => ({ playerId: name.toLowerCase(), name, net }));
const players: Player[] = fullNight.map(({ playerId, name }) => ({
  id: playerId, game_id: game.id, session_id: playerId, user_id: null, name,
  is_host: playerId === "casey", joined_at: now, left_at: playerId === "jordan" ? now : null,
}));
const jordanExit: EarlyCashOut = {
  id: "jordan-exit", game_id: game.id, player_id: "jordan", bank_player_id: "casey",
  cash_out_amount: 30, verified_buy_in_amount: 20, funding_adjustment: 0, net_amount: 10,
  status: "locked", requested_at: now, updated_at: now, locked_at: now, cancelled_at: null,
};

describe("a full night with an early cash-out", () => {
  it.each(["min", "bank"] as const)("keeps the eight results and all three %s payment lines", (mode) => {
    const remaining = rollForwardEarlyCashOuts(fullNight, [jordanExit]);
    expect(remaining).toContainEqual({ playerId: "casey", name: "Casey", net: 30 });
    expect(remaining.some(({ playerId }) => playerId === "jordan")).toBe(false);
    const transfers = mode === "min" ? calculateMinTransfers(remaining) : calculateBankSettlement(remaining, "casey");
    const early = getEarlyCashOutTransfer(jordanExit, players)!;
    const payments: SettlementPaymentTransfer[] = [
      { mode: "early_exit", transfer: early, earlyCashOut: jordanExit },
      ...transfers.map((transfer) => ({ mode, transfer })),
    ];
    const personal = getPlayerPaymentTransfers(payments, "casey");
    expect(personal.outgoing.map(({ transfer }) => transfer.amount)).toEqual([10]);
    expect(personal.incoming.reduce((sum, { transfer }) => sum + transfer.amount, 0)).toBe(30);
    expect(getPlayerPaymentTransfers(payments, "jordan").incoming).toHaveLength(1);

    const nets = getFullNightNets(fullNight, remaining, remaining);
    expect(nets).toEqual(fullNight);
    const summary = buildSummaryText({ game, transfers, earlyCashOutTransfers: [early], nets, mode, totalBoughtIn: 170 });
    expect(summary.match(/^.+ pays .+$/gm)).toHaveLength(3);
    expect(summary.match(/^Casey pays Jordan \$10\.00$/gm)).toHaveLength(1);
    expect(summary).toContain("Early cash-out payments:\nCasey pays Jordan $10.00");
    expect(summary).toContain("Final results:\nCasey: +$20.00\nJordan: +$10.00");
    expect(summary.split("Final results:\n")[1].split("\n")).toHaveLength(8);
  });

  it("applies the remaining plan's discrepancy without counting the exit as a net adjustment", () => {
    const over = fullNight.map((player) => player.playerId === "casey" ? { ...player, net: 25 } : player);
    const remaining = rollForwardEarlyCashOuts(over, [jordanExit]);
    const adjusted = applyDiscrepancyAllocation(remaining, -5, { method: "proportional", playerIds: ["casey"] });
    expect(getFullNightNets(over, remaining, adjusted)).toEqual(fullNight);
  });

  it("keeps completion keys separate for the same payer, recipient and amount across payment modes", () => {
    const transfer = getEarlyCashOutTransfer(jordanExit, players)!;
    expect(settlementPaymentKey("early_exit", transfer)).not.toEqual(settlementPaymentKey("min", transfer));
  });

  it("previews the carried payment when a former host also leaves", () => {
    const caseyExit: EarlyCashOut = {
      ...jordanExit, id: "casey-exit", player_id: "casey", bank_player_id: null, cash_out_amount: 40,
      net_amount: null, status: "requested", locked_at: null,
    };
    const snapshot: GameSnapshot = {
      game, players: players.map((player) => ({ ...player, is_host: player.id === "taylor" })),
      earlyCashOuts: [jordanExit, caseyExit], cashOuts: [], events: [],
      buyIns: [{
        id: "casey-buy-in", game_id: game.id, player_id: "casey", amount: 20,
        type: "buy_in", verified: true, fronted_by_player_id: null, created_at: now,
      }],
    };
    expect(getEarlyCashOutReview(snapshot, caseyExit)).toMatchObject({
      hostId: "taylor", buyInAmount: 20, priorCarry: 10, net: 30, pendingCount: 0,
    });
    const locked = { ...caseyExit, status: "locked" as const, bank_player_id: "taylor", net_amount: 30 };
    const remaining = rollForwardEarlyCashOuts(fullNight, [jordanExit, locked]);
    expect(remaining).toContainEqual({ playerId: "taylor", name: "Taylor", net: 30 });
    expect(getFullNightNets(fullNight, remaining, remaining)).toEqual(fullNight);
  });

  it("sends a cents-precision review for a player with multiple buy-ins", () => {
    const request: EarlyCashOut = { ...jordanExit, cash_out_amount: 1, status: "requested", net_amount: null };
    const snapshot: GameSnapshot = {
      game, players, earlyCashOuts: [request], cashOuts: [], events: [],
      buyIns: [0.1, 0.2].map((amount, index) => ({
        id: `entry-${index}`, game_id: game.id, player_id: "jordan", amount,
        type: "buy_in", verified: true, fronted_by_player_id: null, created_at: now,
      })),
    };
    expect(getEarlyCashOutReview(snapshot, request)).toMatchObject({ buyInAmount: 0.3, net: 0.7 });
  });
});
