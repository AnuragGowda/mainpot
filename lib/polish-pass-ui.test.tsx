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

import { AcquisitionPromptCard } from "../components/GameRoom/AcquisitionPrompt";
import { buildGameLog } from "./game-log";
import EarlyCashOuts from "../components/GameRoom/EarlyCashOuts";
import HeroGameDemo from "../components/HeroGameDemo";
import { evaluateHeroDemo, HERO_DEMO_INITIAL_CHIPS } from "./settlement-example";
import PlayerSettlementSummary from "../components/Settlement/PlayerSettlementSummary";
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
  it("renders AcquisitionPrompt options inline for 1-tap selection without a details disclosure", () => {
    const html = renderToStaticMarkup(
      <AcquisitionPromptCard saving={null} onSelect={vi.fn()} onDismiss={vi.fn()} />,
    );

    expect(html).not.toContain("<details");
    expect(html).toContain("How did you hear about Mainpot?");
    expect(html).toContain("Personal invite");
    expect(html).toContain("Poker group");
    expect(html).toContain("Search");
    expect(html).toContain("Other");
    expect(html).toContain("Dismiss acquisition question");
  });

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

  it("asks for a 1-5 rating only once the viewer's payments are done, and hides guest expiry on local tables", () => {
    const owing = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
    expect(owing).not.toContain("How easy was Mainpot tonight?");
    expect(owing).toContain("Play again");
    expect(owing).not.toContain("Guest room access ends");

    mockSettled.add("min:p-guest:p-host:10.00");
    try {
      const paid = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
      expect(paid).toContain("You’re all settled");
      expect(paid).toContain("How easy was Mainpot tonight?");
      expect(paid).toContain("1 is hard, 5 is easy");
      expect(paid).toContain('role="group" aria-label="Ease of use score"');
      expect(paid).toContain('aria-label="1 of 5: hard"');
      expect(paid).toContain('aria-label="5 of 5: easy"');
      expect(paid).not.toContain("<textarea");
      expect(paid.indexOf("How easy was Mainpot tonight?")).toBeLessThan(paid.indexOf("Play again"));
    } finally {
      mockSettled.clear();
    }

    const settlingHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("settling")} />);
    expect(settlingHtml).toContain("Count the chips");
    expect(settlingHtml).not.toContain("Guest room access ends");
  });

  it("leads the ended summary with You owe / You're owed / You're square and only keeps Your net result when it differs", () => {
    const known = { phase: "known" as const, settledKeys: new Set<string>(), canMutate: true, retry: vi.fn() };
    const oweTransfer = {
      mode: "min" as const,
      transfer: { from: "Sam", to: "Riley", amount: 24.5, fromPlayerId: "p-sam", toPlayerId: "p-riley" },
    };
    const owedTransfer = {
      mode: "min" as const,
      transfer: { from: "Casey", to: "Sam", amount: 31, fromPlayerId: "p-casey", toPlayerId: "p-sam" },
    };

    const oweHtml = renderToStaticMarkup(
      <PlayerSettlementSummary payments={[oweTransfer]} gameId="g1" currentPlayerId="p-sam" boughtIn={40} finalNet={-24.5} paymentStatus={known} />,
    );
    expect(oweHtml).toContain("You owe $24.50");
    expect(oweHtml).toContain("I paid <bdi>Riley</bdi>");
    expect(oweHtml).not.toContain("Your payments");
    expect(oweHtml).not.toContain("Your net result");

    const owedHtml = renderToStaticMarkup(
      <PlayerSettlementSummary payments={[owedTransfer]} gameId="g1" currentPlayerId="p-sam" boughtIn={40} finalNet={31} paymentStatus={known} />,
    );
    expect(owedHtml).toContain("You’re owed $31");
    expect(owedHtml).not.toContain("Your net result");

    const zeroHtml = renderToStaticMarkup(
      <PlayerSettlementSummary payments={[]} gameId="g1" currentPlayerId="p-sam" boughtIn={40} finalNet={0} paymentStatus={known} />,
    );
    expect(zeroHtml).toContain("You’re all settled");
    expect(zeroHtml).not.toContain("Your net result");

    const paidOweHtml = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[oweTransfer]}
        gameId="g1"
        currentPlayerId="p-sam"
        boughtIn={40}
        finalNet={-24.5}
        paymentStatus={{ ...known, settledKeys: new Set(["min:p-sam:p-riley:24.50"]) }}
      />,
    );
    expect(paidOweHtml).toContain("You’re all settled");
    expect(paidOweHtml).toContain("✓ ");
    expect(paidOweHtml).toContain("Your net result:");
    expect(paidOweHtml).toContain("-$24.50");

    const bothWaysHtml = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[oweTransfer, owedTransfer]}
        gameId="g1"
        currentPlayerId="p-sam"
        boughtIn={40}
        finalNet={6.5}
        paymentStatus={known}
      />,
    );
    expect(bothWaysHtml).toContain("You owe $24.50 · You’re owed $31");
    expect(bothWaysHtml).toContain("Your net result:");
    expect(bothWaysHtml).toContain("+$6.50");
  });

  it("demotes Settlement locked and only tells an unseated viewer once identity has resolved", () => {
    const previousSession = mockIdentity.sessionId;
    const previousResolved = mockIdentity.resolved;
    try {
      const seatedHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
      expect(seatedHtml).toContain("Settlement locked");
      expect(seatedHtml).not.toMatch(/<h[1-6][^>]*>Settlement locked<\/h[1-6]>/);

      mockIdentity.sessionId = "unseated-viewer";
      mockIdentity.resolved = false;
      const resolvingHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
      expect(resolvingHtml).not.toContain("You weren&#x27;t seated at this table");

      mockIdentity.resolved = true;
      const unseatedHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
      expect(unseatedHtml).toContain("Settlement locked");
      expect(unseatedHtml).toContain("You weren&#x27;t seated at this table");
      expect(unseatedHtml).not.toContain("You owe");
      expect(unseatedHtml).not.toContain("You’re owed");
      expect(unseatedHtml).not.toContain("You’re all settled");
    } finally {
      mockIdentity.sessionId = previousSession;
      mockIdentity.resolved = previousResolved;
    }
  });

  it("says what is left to count and links the game card as plain text", () => {
    const counting = (chips: number) => {
      const snapshot = buildSnapshot("settling");
      snapshot.cashOuts[0] = { ...snapshot.cashOuts[0], amount: chips };
      return renderToStaticMarkup(<SettlementScreen snapshot={snapshot} />);
    };
    expect(counting(25)).toContain("$5 left to count");
    expect(counting(25)).toContain("Resolve $5 difference");
    expect(counting(35)).toContain("$5 too much, check the counts");
    expect(counting(30)).toContain("All $60 counted");
    expect(counting(30)).toContain("See who pays");

    const endedHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
    expect(endedHtml).toContain(">Game card</button>");
    expect(endedHtml).not.toContain("No names. Amounts off until you turn them on.");
  });

  it("offers Copy amount only on payments the viewer owes", () => {
    const known = { phase: "known" as const, settledKeys: new Set<string>(), canMutate: true, retry: vi.fn() };
    const html = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[
          { mode: "min", transfer: { from: "Sam", to: "Riley", amount: 13.5, fromPlayerId: "p-sam", toPlayerId: "p-riley" } },
          { mode: "min", transfer: { from: "Casey", to: "Sam", amount: 31, fromPlayerId: "p-casey", toPlayerId: "p-sam" } },
        ]}
        gameId="g1"
        currentPlayerId="p-sam"
        boughtIn={40}
        paymentStatus={known}
      />,
    );
    expect(html.match(/>Copy amount</g)).toHaveLength(1);
    expect(html).toContain('aria-label="Copy amount: $13.50 to Riley"');
  });

  it("withholds Copy amount until the payment status is known, and once the payment is marked sent", () => {
    const payments = [
      { mode: "min" as const, transfer: { from: "Sam", to: "Riley", amount: 13.5, fromPlayerId: "p-sam", toPlayerId: "p-riley" } },
    ];
    const sent = new Set(["min:p-sam:p-riley:13.50"]);
    for (const status of [
      { phase: "loading" as const, settledKeys: new Set<string>(), canMutate: false },
      { phase: "unavailable" as const, settledKeys: new Set<string>(), canMutate: false },
      { phase: "unavailable" as const, settledKeys: sent, canMutate: false },
      { phase: "known" as const, settledKeys: sent, canMutate: true },
    ]) {
      const html = renderToStaticMarkup(
        <PlayerSettlementSummary payments={payments} gameId="g1" currentPlayerId="p-sam" boughtIn={40} paymentStatus={{ ...status, retry: vi.fn() }} />,
      );
      expect(html).toContain("$13.50");
      expect(html).not.toContain("Copy amount");
    }
  });

  it("asks only seated players to rate the game", () => {
    const previousSession = mockIdentity.sessionId;
    const previousResolved = mockIdentity.resolved;
    try {
      mockIdentity.sessionId = "unseated-viewer";
      mockIdentity.resolved = true;
      const html = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
      expect(html).not.toContain("How easy was Mainpot tonight?");
      expect(html).not.toContain("Ease of use score");
    } finally {
      mockIdentity.sessionId = previousSession;
      mockIdentity.resolved = previousResolved;
    }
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

  it("renders a single status landmark in Your payments while payment status is loading", () => {
    const loadingHtml = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[]}
        gameId="game-1"
        currentPlayerId="p-host"
        boughtIn={40}
        finalNet={0}
        paymentStatus={{ phase: "loading", settledKeys: new Set(), canMutate: false, retry: vi.fn() }}
      />,
    );
    expect(loadingHtml.match(/role="status"/g)).toHaveLength(1);
    expect(loadingHtml).toContain("Checking payment status");
    expect(loadingHtml).toContain("Your payments");

    const knownHtml = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[]}
        gameId="game-1"
        currentPlayerId="p-host"
        boughtIn={40}
        finalNet={0}
        paymentStatus={{ phase: "known", settledKeys: new Set(), canMutate: true, retry: vi.fn() }}
      />,
    );
    expect(knownHtml.match(/role="status"/g)).toHaveLength(1);
    expect(knownHtml).toContain("You’re all settled");
  });
});
