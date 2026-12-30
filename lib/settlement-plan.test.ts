import { describe, expect, it } from "vitest";
import { allocationRecord, buildSettlementPlan, splitStands } from "./settlement-plan";
import type { GameSnapshot } from "./types";

/** Four players who each bought in for $20. */
function counted(chips: number[]) {
  const ids = ["maya", "sam", "alex", "jordan"];
  return {
    game: { id: "g", status: "settling" },
    players: ids.map((id, index) => ({ id, name: id, is_host: index === 0 })),
    buyIns: ids.map((id) => ({ id, player_id: id, amount: 20, verified: true })),
    cashOuts: ids.map((id, index) => ({ id, player_id: id, amount: chips[index] })),
    earlyCashOuts: [],
    events: [],
  } as unknown as GameSnapshot;
}

function split(snapshot: GameSnapshot) {
  const plan = buildSettlementPlan(snapshot, { allocation: { method: "proportional", roundingVersion: 2, playerIds: [] } });
  const changes = Object.fromEntries(plan.allocatedNets.map((player, index) =>
    [player.playerId, Math.round((player.net - plan.nets[index].net) * 100) / 100]));
  return { plan, changes };
}

describe("splitting a count difference", () => {
  it("splits whole-dollar games in whole dollars that add up exactly", () => {
    const { plan, changes } = split(counted([35, 25, 25, 0]));
    expect(changes).toEqual({ maya: -3, sam: -1, alex: -1, jordan: 0 });
    expect(plan.allocation).toMatchObject({ method: "custom", basis: "proportional" });
  });

  it("never takes more than someone won", () => {
    // Winners are up $1, $1 and $18; $19 too much is nearly all of it.
    const { changes, plan } = split(counted([21, 21, 38, 19]));
    expect(Object.values(changes).reduce((sum, change) => sum + change, 0)).toBe(-19);
    for (const player of plan.nets.filter((item) => item.net > 0)) expect(-changes[player.playerId]).toBeLessThanOrEqual(player.net);
  });

  it("keeps cents when any count has them", () => {
    const { plan, changes } = split(counted([35, 25, 25.5, 0]));
    expect(plan.allocation?.method).toBe("proportional");
    expect(Object.values(changes).reduce((sum, change) => sum + change, 0)).toBeCloseTo(-5.5, 2);
    expect(Object.values(changes).some((change) => !Number.isInteger(change))).toBe(true);
  });

  it.each([["cents", 41.5, 14.5], ["whole dollars", 41, 15]])(
    "asks again once the difference turns around, in %s", (_, maya, alex) => {
      // $5 missing, shared by the two who lost.
      const snapshot = counted([maya, 19, alex, 0]);
      // The screen offers the players who are down.
      const losers = buildSettlementPlan(snapshot).nets.filter((player) => player.net < 0).map((player) => player.playerId);
      snapshot.game.discrepancy_allocation = allocationRecord(buildSettlementPlan(snapshot,
        { allocation: { method: "proportional", roundingVersion: 2, playerIds: losers } }).allocation!, 5);
      expect(splitStands(snapshot)).toBe(true);
      // Now $5 too much, which would come out of winners who never saw the split.
      snapshot.cashOuts[0].amount = maya + 10;
      expect(splitStands(snapshot)).toBe(false);
    });

  it.each([["proportional"], ["selected"]] as const)("saves only the players who take a share of a small %s split", (method) => {
    // $1 too much, between three winners.
    const snapshot = counted([31, 30, 20, 0]);
    snapshot.cashOuts[1].amount = 25;
    snapshot.cashOuts[2].amount = 25;
    const record = allocationRecord(buildSettlementPlan(snapshot,
      { allocation: { method, roundingVersion: 2, playerIds: ["maya", "sam", "alex"] } }).allocation!, 1);
    // The database refuses a listed player without an amount.
    expect(record.player_ids).toEqual(record.player_allocations!.map((item) => item.player_id));
    snapshot.game.discrepancy_allocation = record;
    expect(splitStands(snapshot)).toBe(true);
  });

  it("keeps the same shares when worked out again from the saved players", () => {
    const ids = ["maya", "sam", "alex", "jordan"];
    for (let seed = 1; seed <= 400; seed++) {
      // Uneven counts around $20, with a few dollars too many or too few.
      const snapshot = counted(ids.map((_, i) => (seed * (7 + i * 6)) % 41));
      const eligible = buildSettlementPlan(snapshot).nets
        .filter((player) => (buildSettlementPlan(snapshot).difference > 0 ? player.net < 0 : player.net > 0))
        .map((player) => player.playerId);
      const plan = buildSettlementPlan(snapshot, { allocation: { method: "selected", roundingVersion: 2, playerIds: eligible } });
      if (plan.allocation?.method !== "custom") continue;
      snapshot.game.discrepancy_allocation = allocationRecord(plan.allocation, Math.abs(plan.difference));
      expect(splitStands(snapshot), `seed ${seed}`).toBe(true);
    }
  });

  it("asks again when another player joins the side sharing a split in cents", () => {
    // $5.50 too much, shared by the two who won.
    const snapshot = counted([35, 30.5, 20, 0]);
    snapshot.game.discrepancy_allocation = allocationRecord(split(snapshot).plan.allocation!, 5.5);
    snapshot.game.discrepancy_allocation.player_ids = ["maya", "sam"];
    expect(splitStands(snapshot)).toBe(true);
    // Alex is now up too, and the difference is unchanged.
    snapshot.cashOuts[0].amount = 30;
    snapshot.cashOuts[2].amount = 25;
    expect(splitStands(snapshot)).toBe(false);
  });

  it("asks again once a changed count no longer matches the saved shares", () => {
    const snapshot = counted([35, 25, 25, 0]);
    snapshot.game.discrepancy_allocation = allocationRecord(split(snapshot).plan.allocation!, 5);
    expect(splitStands(snapshot)).toBe(true);
    // The same $5 over, but some of Sam's chips are now Alex's.
    snapshot.cashOuts[1].amount = 20;
    snapshot.cashOuts[2].amount = 30;
    expect(splitStands(snapshot)).toBe(false);
  });
});
