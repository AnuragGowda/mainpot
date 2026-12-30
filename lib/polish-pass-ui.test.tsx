import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameSnapshot } from "./types";

const mockIdentity = vi.hoisted(() => ({
  sessionId: "host-session" as string | null,
  userId: null as string | null,
  resolved: true,
}));

const mockSettled = vi.hoisted(() => new Set<string>());

vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ toast: vi.fn(), clearSuccess: vi.fn() }),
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
import EarlyCashOuts from "../components/GameRoom/EarlyCashOuts";
import HeroGameDemo from "../components/HeroGameDemo";
import { evaluateHeroDemo, HERO_DEMO_INITIAL_CHIPS } from "./settlement-example";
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
      ended_at: status === "ended" ? "2026-12-28T23:00:00.000Z" : null,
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
  it("shows verified buy-ins upfront alongside final chips on EarlyCashOuts review cards", () => {
    const html = renderToStaticMarkup(
      <EarlyCashOuts
        snapshot={buildSnapshot("active")}
        currentPlayerId="p-host"
        isHost
        onApprove={vi.fn()}
        onCancel={vi.fn()}
        sectionHeadingId="early-review-heading"
      />,
    );

    expect(html).toContain("Buy-ins");
    expect(html).toContain("$40.00");
    expect(html).toContain("Final chips");
    expect(html).toContain("$65.00");
    expect(html).not.toContain("Payment calculation");
  });

  const finished = () => renderToStaticMarkup(<FinishedScreen snapshot={buildSnapshot("ended")} />);

  it("shows the end screen and its rating only once the viewer's own payments are marked", () => {
    const owing = finished();
    expect(owing).toContain("You’re getting $10");
    expect(owing).toContain("I got $10 from Jordan");
    expect(owing).toContain('role="checkbox" aria-checked="false"');
    expect(owing).toContain("0 of 1 payments done");
    expect(owing).not.toContain("How easy was Mainpot tonight?");
    expect(owing).not.toContain("Play again");
    expect(owing).not.toContain("Guest room access ends");

    mockSettled.add("min:p-guest:p-host:10.00");
    try {
      const paid = finished();
      expect(paid).toContain("Up $10");
      expect(paid).toContain("All 1 payment done");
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
    expect(renderToStaticMarkup(<SettlementScreen snapshot={missing} />)).toMatch(/\$\d+ of \$60 counted, Jordan is left/);
  });

  it("uses short single-line activity wording with clear edits and cash-advance debt status", () => {
    const snapshot = buildSnapshot("active");
    snapshot.events = [
      {
        id: "ev-buy",
        game_id: "game-1",
        event_type: "buy_in_added",
        actor_player_id: "p-host",
        subject_player_id: "p-guest",
        amount: 20,
        metadata: { player_name: "Jordan", buy_in_id: "b-2", buy_in_type: "buy_in" },
        created_at: "2026-12-28T20:05:00.000Z",
      },
      {
        id: "ev-rebuy",
        game_id: "game-1",
        event_type: "buy_in_added",
        actor_player_id: "p-host",
        subject_player_id: "p-guest",
        amount: 20,
        metadata: { player_name: "Jordan", buy_in_id: "b-3", buy_in_type: "rebuy", fronted_by_name: "Casey" },
        created_at: "2026-12-28T21:00:00.000Z",
      },
      {
        id: "ev-edit",
        game_id: "game-1",
        event_type: "buy_in_updated",
        actor_player_id: "p-host",
        subject_player_id: "p-guest",
        amount: 25,
        metadata: { player_name: "Jordan", buy_in_id: "b-3", buy_in_type: "rebuy", previous_amount: 20, verified_by_correction: true },
        created_at: "2026-12-28T21:05:00.000Z",
      },
    ];
    snapshot.buyIns[2] = { ...snapshot.buyIns[2], amount: 25, fronted_by_player_id: "p-host" };
    const lines = buildGameLog(snapshot).map((entry) => [entry.text, entry.note].filter(Boolean).join(", "));
    expect(lines).toContain("Jordan bought in for $20");
    expect(lines).toContain("Jordan rebought $25 · Casey paid, Casey changed it from $20");
  });

  it("opens the homepage demo on a balanced settlement and recalculates match, mismatch, and reset", () => {
    const html = renderToStaticMarkup(<HeroGameDemo />);
    expect(html).toContain("Example game");
    expect(html).toContain("Even");
    expect(html).toContain("Alex pays Morgan");
    expect(html).toContain("Sam pays Jordan");
    expect(html).toContain("Final chips for Sam");
    expect(html).not.toContain("Recount the chips");
    expect(html).not.toContain("Play demo");
    expect(html).not.toContain("View player ledger");
    expect(html).not.toContain(">Reset<");
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).not.toContain("aria-live=");

    const initial = evaluateHeroDemo(HERO_DEMO_INITIAL_CHIPS);
    expect(initial.balanced).toBe(true);
    expect(initial.changed).toBe(false);
    expect(initial.badgeText).toBe("Even");
    expect(initial.transfers).toEqual([
      { from: "Alex", to: "Morgan", amount: 20, fromPlayerId: "alex", toPlayerId: "morgan" },
      { from: "Sam", to: "Jordan", amount: 10, fromPlayerId: "sam", toPlayerId: "jordan" },
    ]);

    const short = evaluateHeroDemo({ ...HERO_DEMO_INITIAL_CHIPS, sam: "25" });
    expect(short.balanced).toBe(false);
    expect(short.changed).toBe(true);
    expect(short.badgeText).toBe("$5 short");
    expect(short.transfers).toEqual([]);

    const over = evaluateHeroDemo({ ...HERO_DEMO_INITIAL_CHIPS, sam: "35.50" });
    expect(over.balanced).toBe(false);
    expect(over.badgeText).toBe("$5.50 over");
    expect(over.transfers).toEqual([]);

    const threePayments = evaluateHeroDemo({ sam: "10", jordan: "60", alex: "35", morgan: "55" });
    expect(threePayments.balanced).toBe(true);
    expect(threePayments.changed).toBe(true);
    expect(threePayments.badgeText).toBe("Even");
    expect(threePayments.transfers).toEqual([
      { from: "Sam", to: "Jordan", amount: 20, fromPlayerId: "sam", toPlayerId: "jordan" },
      { from: "Sam", to: "Morgan", amount: 10, fromPlayerId: "sam", toPlayerId: "morgan" },
      { from: "Alex", to: "Morgan", amount: 5, fromPlayerId: "alex", toPlayerId: "morgan" },
    ]);

    const rebalanced = evaluateHeroDemo({ ...HERO_DEMO_INITIAL_CHIPS, sam: "25", jordan: "55" });
    expect(rebalanced.balanced).toBe(true);
    expect(rebalanced.changed).toBe(true);
    expect(rebalanced.badgeText).toBe("Even");
    expect(rebalanced.transfers).toEqual([
      { from: "Alex", to: "Morgan", amount: 20, fromPlayerId: "alex", toPlayerId: "morgan" },
      { from: "Sam", to: "Jordan", amount: 15, fromPlayerId: "sam", toPlayerId: "jordan" },
    ]);

    const reset = evaluateHeroDemo(HERO_DEMO_INITIAL_CHIPS);
    expect(reset.changed).toBe(false);
    expect(reset.balanced).toBe(true);
  });
});
