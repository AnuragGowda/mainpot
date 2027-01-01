import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameSnapshot } from "./types";

const mockIdentity = vi.hoisted(() => ({
  sessionId: "host-session" as string | null,
  userId: null as string | null,
  resolved: true,
}));

const mockApp = vi.hoisted(() => ({ android: false }));
vi.mock("@/lib/android-app", () => ({ useInAndroidApp: () => mockApp.android }));

const mockSettled = vi.hoisted(() => new Set<string>());

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
  ToastSlot: () => null,
}));

vi.mock("@/lib/use-player-identity", () => ({
  usePlayerIdentity: () => mockIdentity,
}));

vi.mock("@/lib/use-settlement-payment-status", () => ({
  canReadPaymentStatuses: () => true,
  useSettlementPaymentStatus: () => ({
    phase: "known",
    settledKeys: mockSettled,
    canMutate: true,
    retry: vi.fn(),
  }),
}));

vi.mock("@/lib/data", async () => {
  const actual = await vi.importActual<typeof import("./data")>("./data");
  return {
    ...actual,
    usingLocalStorage: () => true,
  };
});

import { buildGameLog } from "./game-log";
import RequestDeck from "../components/GameRoom/RequestDeck";
import FinishedScreen from "../components/Settlement/FinishedScreen";
import { RatingThanks } from "../components/Settlement/GameRating";
import SettlementScreen from "../components/Settlement/SettlementScreen";

function buildSnapshot(status: "active" | "settling" | "ended"): GameSnapshot {
  return {
    game: {
      id: "game-1",
      code: "ABC234",
      name: "Friday Home Game",
      host_user_id: null,
      host_session_id: "host-session",
      host_name: "Casey",
      buy_in_amount: 20,
      status,
      host_is_anonymous: true,
      expires_at: "2026-12-31T23:59:59.000Z",
      created_at: "2026-12-28T20:00:00.000Z",
      ended_at: status === "ended" ? new Date(Date.now() - 3_600_000).toISOString() : null,
      settlement_mode: "min",
      settlement_bank_player_id: null,
      acquisition_source: null,
      discrepancy_allocation: null,
    },
    players: [
      {
        id: "p-host",
        game_id: "game-1",
        session_id: "host-session",
        user_id: null,
        name: "Casey",
        is_host: true,
        joined_at: "2026-12-28T20:00:00.000Z",
        left_at: null,
      },
      {
        id: "p-guest",
        game_id: "game-1",
        session_id: "guest-session",
        user_id: null,
        name: "Jordan",
        is_host: false,
        joined_at: "2026-12-28T20:05:00.000Z",
        left_at: null,
      },
    ],
    buyIns: [
      {
        id: "b-1",
        game_id: "game-1",
        player_id: "p-host",
        amount: 20,
        type: "buy_in",
        fronted_by_player_id: null,
        verified: true,
        created_at: "2026-12-28T20:00:00.000Z",
      },
      {
        id: "b-2",
        game_id: "game-1",
        player_id: "p-guest",
        amount: 20,
        type: "buy_in",
        fronted_by_player_id: null,
        verified: true,
        created_at: "2026-12-28T20:05:00.000Z",
      },
      {
        id: "b-3",
        game_id: "game-1",
        player_id: "p-guest",
        amount: 20,
        type: "rebuy",
        fronted_by_player_id: null,
        verified: true,
        created_at: "2026-12-28T21:00:00.000Z",
      },
    ],
    cashOuts: status === "active"
      ? []
      : [
          { id: "c-1", game_id: "game-1", player_id: "p-host", amount: 30, created_at: "2026-12-28T22:50:00.000Z" },
          { id: "c-2", game_id: "game-1", player_id: "p-guest", amount: 30, created_at: "2026-12-28T22:50:00.000Z" },
        ],
    earlyCashOuts: status === "active"
      ? [
          {
            id: "eco-1",
            game_id: "game-1",
            player_id: "p-guest",
            bank_player_id: null,
            cash_out_amount: 65,
            verified_buy_in_amount: null,
            funding_adjustment: null,
            net_amount: null,
            status: "requested",
            requested_at: "2026-12-28T21:30:00.000Z",
            locked_at: null,
            cancelled_at: null,
            updated_at: "2026-12-28T21:30:00.000Z",
          },
        ]
      : [],
    events: [],
  };
}

describe("Polish pass UI contracts", () => {
  it("asks the host about a player leaving in one card: the chips, who pays, No and Yes", () => {
    const snapshot = buildSnapshot("active");
    const html = renderToStaticMarkup(
      <RequestDeck snapshot={snapshot} requests={snapshot.earlyCashOuts} onApprove={vi.fn()} onDecline={vi.fn()} onEdit={vi.fn()} onEditLeaving={vi.fn()} />,
    );

    expect(html).toContain("Jordan is leaving with");
    expect(html).toContain("You pay Jordan $25");
    expect(html).toContain(">No</button>");
    expect(html).toContain(">Yes</button>");
    expect(html).not.toContain(".00");
  });

  it("leads with the bigger amount for someone both owed and owing", () => {
    const snapshot = buildSnapshot("ended");
    const [host, guest] = snapshot.players;
    snapshot.players.push({ ...guest, id: "p-third", session_id: "third-session", name: "Alex" });
    const [buyIn] = snapshot.buyIns;
    snapshot.buyIns = [buyIn, { ...buyIn, id: "b-2", player_id: guest.id }, { ...buyIn, id: "b-3", player_id: "p-third", amount: 50 }];
    const [cashOut] = snapshot.cashOuts;
    snapshot.cashOuts = [{ ...cashOut, amount: 55 }, { ...cashOut, id: "c-2", player_id: guest.id, amount: 35 }, { ...cashOut, id: "c-3", player_id: "p-third", amount: 0 }];
    snapshot.earlyCashOuts = [{
      id: "eco-1", game_id: "game-1", player_id: guest.id, bank_player_id: host.id, cash_out_amount: 35,
      verified_buy_in_amount: 20, funding_adjustment: 0, net_amount: 15, status: "locked",
      requested_at: "2026-12-28T21:30:00.000Z", locked_at: "2026-12-28T21:31:00.000Z", cancelled_at: null, updated_at: "2026-12-28T21:31:00.000Z",
    }];
    const html = renderToStaticMarkup(<FinishedScreen snapshot={snapshot} />);

    expect(html).toContain("You get $50");
    expect(html).toContain("You also owe Jordan $15");
    // The button is the first row of the list: what comes in.
    expect(html).toContain("I got $50 from Alex");
  });

  const finished = () => renderToStaticMarkup(<FinishedScreen snapshot={buildSnapshot("ended")} />);

  it("opens a closed game on its result, ticked or not, with nothing to pay", () => {
    const snapshot = buildSnapshot("ended");
    snapshot.game.ended_at = new Date(Date.now() - 49 * 3_600_000).toISOString();
    const closed = renderToStaticMarkup(<FinishedScreen snapshot={snapshot} />);
    expect(closed).toContain("Up $10");
    expect(closed).toContain("Play again");
    expect(closed).not.toContain("I got $10 from Jordan");
    expect(closed).not.toContain("Checking payment status");
    expect(closed).not.toContain("payment done");
    expect(closed).not.toContain(">Payments</button>");
  });

  it("shows the end screen and its rating only once the viewer's own payments are marked", () => {
    const owing = finished();
    expect(owing).toContain("You’re getting $10");
    expect(owing).toContain("I got $10 from Jordan");
    // One payment of your own has its button, and no row repeating it.
    expect(owing).not.toContain('role="checkbox"');
    expect(owing).toContain("0 of 1 payment done");
    expect(owing).not.toContain("How easy was Mainpot tonight?");
    expect(owing).not.toContain("Play again");
    expect(owing).not.toContain("Guest room access ends");

    mockSettled.add("min:p-guest:p-host:10.00");
    try {
      const paid = finished();
      expect(paid).toContain("Up $10");
      // Nothing left to pay, so no payments section, only the way back to it.
      expect(paid).not.toContain('aria-label="All payments"');
      expect(paid).toContain(">Payments</button>");
      expect(paid).toContain("How easy was Mainpot tonight?");
      expect(paid).toContain('role="group" aria-label="Ease of use score"');
      expect(paid).toContain('aria-label="1 of 5: hard"');
      expect(paid).toContain('aria-label="5 of 5: easy"');
      expect(paid).not.toContain("<textarea");
      expect(paid).toContain("Share results");
      expect(paid.indexOf("How easy was Mainpot tonight?")).toBeLessThan(paid.indexOf("Play again"));
    } finally {
      mockSettled.clear();
    }
  });

  it("offers the coffee link only after a 5, and only when there is an address", () => {
    const thanks = (score: number, supportUrl: string | null) => renderToStaticMarkup(<RatingThanks score={score} supportUrl={supportUrl} />);
    expect(thanks(5, "https://example.test/coffee")).toContain('href="https://example.test/coffee" target="_blank"');
    expect(thanks(4, "https://example.test/coffee")).not.toContain("Buy me a coffee");
    expect(thanks(5, null)).not.toContain("Buy me a coffee");
    mockApp.android = true;
    try {
      expect(thanks(5, "https://example.test/coffee")).not.toContain("Buy me a coffee");
    } finally {
      mockApp.android = false;
    }
  });

  it("only tells an unseated viewer once identity has resolved, and never asks them to rate", () => {
    const previousSession = mockIdentity.sessionId;
    const previousResolved = mockIdentity.resolved;
    try {
      mockIdentity.sessionId = "unseated-viewer";
      mockIdentity.resolved = false;
      expect(finished()).not.toContain("You weren’t seated at this table");

      mockIdentity.resolved = true;
      const unseated = finished();
      expect(unseated).toContain("You weren’t seated at this table");
      expect(unseated).toContain("Jordan");
      expect(unseated).not.toContain("You owe");
      expect(unseated).not.toContain("Ease of use score");
    } finally {
      mockIdentity.sessionId = previousSession;
      mockIdentity.resolved = previousResolved;
    }
  });

  it("says what is left to count, and offers the fix that fits the difference", () => {
    const counting = (chips: number) => {
      const snapshot = buildSnapshot("settling");
      snapshot.cashOuts[0] = { ...snapshot.cashOuts[0], amount: chips };
      return renderToStaticMarkup(<SettlementScreen snapshot={snapshot} />);
    };
    expect(counting(25)).toContain("$5 missing");
    expect(counting(25)).toContain("Recount the stacks, or split it.");
    expect(counting(25)).toContain("Split the $5");
    expect(counting(35)).toContain("$5 too much");
    expect(counting(50)).toContain("Did someone forget a rebuy?");
    expect(counting(50)).toContain("Add a rebuy");
    expect(counting(10)).toContain("Check the log for an extra one.");
    expect(counting(30)).toContain("All $60 counted.");
    expect(counting(30)).toContain("See who pays");
    expect(counting(30)).toContain("Keep playing");
    expect(counting(30)).not.toContain("Guest room access ends");

    const missing = buildSnapshot("settling");
    missing.cashOuts.pop();
    expect(renderToStaticMarkup(<SettlementScreen snapshot={missing} />)).toMatch(/\$\d+ of \$60 counted, Jordan to go/);
  });


});
