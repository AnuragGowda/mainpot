import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { GameSnapshot } from "./types";

const mockIdentity = vi.hoisted(() => ({
  sessionId: "host-session" as string | null,
  userId: null as string | null,
  resolved: true,
}));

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
    settledKeys: new Set<string>(),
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
import ActivityFeed from "../components/GameRoom/ActivityFeed";
import EarlyCashOuts from "../components/GameRoom/EarlyCashOuts";
import HeroGameDemo from "../components/HeroGameDemo";
import { evaluateHeroDemo, HERO_DEMO_INITIAL_CHIPS } from "./settlement-example";
import PlayerSettlementSummary from "../components/Settlement/PlayerSettlementSummary";
import ReconciliationBar from "../components/Settlement/ReconciliationBar";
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

  it("renders post-game 1-5 feedback as a quiet compact row last on the page, saves from a score button without a comment form, uses display title, and hides guest expiry on local tables", () => {
    const endedHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);

    expect(endedHtml).toContain("How easy was Mainpot to use?");
    expect(endedHtml).toContain("1 difficult · 5 easy");
    expect(endedHtml).not.toContain("How did game night go?");
    expect(endedHtml).not.toContain("one tap");
    expect(endedHtml).not.toContain("border-dashed");
    expect(endedHtml.indexOf("Start another table")).toBeLessThan(endedHtml.indexOf("How easy was Mainpot to use?"));
    expect(endedHtml).toContain('role="group" aria-label="Ease of use score"');
    expect(endedHtml).toContain('aria-label="1 of 5: difficult"');
    expect(endedHtml).toContain('aria-label="5 of 5: easy"');
    expect(endedHtml).not.toContain("feedback-confusing");
    expect(endedHtml).not.toContain("Send feedback");
    expect(endedHtml).not.toContain("<textarea");
    expect(endedHtml).not.toContain("Guest room access ends");
    expect(endedHtml).toContain("app-display-title");

    const settlingHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("settling")} />);
    expect(settlingHtml).toContain("app-display-title");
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
      <PlayerSettlementSummary payments={[oweTransfer]} gameId="g1" currentPlayerId="p-sam" finalNet={-24.5} paymentStatus={known} />,
    );
    expect(oweHtml).toContain("You owe $24.50");
    expect(oweHtml).not.toContain("Your payments");
    expect(oweHtml).not.toContain("Your net result");

    const owedHtml = renderToStaticMarkup(
      <PlayerSettlementSummary payments={[owedTransfer]} gameId="g1" currentPlayerId="p-sam" finalNet={31} paymentStatus={known} />,
    );
    expect(owedHtml).toContain("You&#x27;re owed $31.00");
    expect(owedHtml).not.toContain("Your net result");

    const zeroHtml = renderToStaticMarkup(
      <PlayerSettlementSummary payments={[]} gameId="g1" currentPlayerId="p-sam" finalNet={0} paymentStatus={known} />,
    );
    expect(zeroHtml).toContain("You&#x27;re square");
    expect(zeroHtml).not.toContain("Your net result");

    const paidOweHtml = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[oweTransfer]}
        gameId="g1"
        currentPlayerId="p-sam"
        finalNet={-24.5}
        paymentStatus={{ ...known, settledKeys: new Set(["min:p-sam:p-riley:24.50"]) }}
      />,
    );
    expect(paidOweHtml).toContain("You&#x27;re square");
    expect(paidOweHtml).toContain("Your net result:");
    expect(paidOweHtml).toContain("-$24.50");

    const bothWaysHtml = renderToStaticMarkup(
      <PlayerSettlementSummary
        payments={[oweTransfer, owedTransfer]}
        gameId="g1"
        currentPlayerId="p-sam"
        finalNet={6.5}
        paymentStatus={known}
      />,
    );
    expect(bothWaysHtml).toContain("You owe $24.50 · You&#x27;re owed $31.00");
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
      expect(unseatedHtml).not.toContain("You&#x27;re owed");
      expect(unseatedHtml).not.toContain("You&#x27;re square");
    } finally {
      mockIdentity.sessionId = previousSession;
      mockIdentity.resolved = previousResolved;
    }
  });

  it("marks short and over cash-out differences in plain words and renders a readable game card on ended screens", () => {
    const shortHtml = renderToStaticMarkup(
      <ReconciliationBar totalBoughtIn={200} totalCashedOut={195} difference={5} balanced={false} cashOutCount={4} playerCount={4} />,
    );
    expect(shortHtml.replace(/<[^>]+>/g, "")).toContain("$5.00 short in cash-outs");
    expect(shortHtml).not.toContain("<svg");

    const overHtml = renderToStaticMarkup(
      <ReconciliationBar totalBoughtIn={200} totalCashedOut={205} difference={-5} balanced={false} cashOutCount={4} playerCount={4} />,
    );
    expect(overHtml.replace(/<[^>]+>/g, "")).toContain("$5.00 over in cash-outs");
    expect(overHtml).not.toContain("<svg");

    const endedHtml = renderToStaticMarkup(<SettlementScreen snapshot={buildSnapshot("ended")} />);
    expect(endedHtml).not.toContain("w-[30px]");
    expect(endedHtml).toContain("w-[min(100%,88px)]");
    expect(endedHtml).toContain("No names. Amounts off until you turn them on.");
    expect(endedHtml).not.toContain("Amounts and names stay hidden");
  });

  it("states the cash-out gap once, without a Difference row, and still says when totals match", () => {
    const short = renderToStaticMarkup(
      <ReconciliationBar totalBoughtIn={200} totalCashedOut={195} difference={5} balanced={false} cashOutCount={4} playerCount={4} />,
    );
    expect(short).not.toContain("Difference</dt>");
    expect(short.replace(/<[^>]+>/g, "").match(/\$5\.00/g)).toHaveLength(1);

    const even = renderToStaticMarkup(
      <ReconciliationBar totalBoughtIn={200} totalCashedOut={200} difference={0} balanced cashOutCount={4} playerCount={4} />,
    );
    expect(even).toContain("Totals match");
    expect(even).not.toContain("Difference</dt>");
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
        <PlayerSettlementSummary payments={payments} gameId="g1" currentPlayerId="p-sam" paymentStatus={{ ...status, retry: vi.fn() }} />,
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
      expect(html).not.toContain("How easy was Mainpot to use?");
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
    const html = renderToStaticMarkup(
      <ActivityFeed
        snapshot={snapshot}
        isHost
        requestEvidence={{ requestedIds: new Set(), declinedEventIds: new Set() }}
        onEdit={vi.fn()}
        onRemoveBuyIn={vi.fn()}
        onRemovePlayer={vi.fn()}
      />,
    );
    expect(html).toContain("Jordan bought in");
    expect(html).toContain("Jordan rebought · Casey paid (still owed)");
    const text = html.replace(/<\/?span[^>]*>/g, "");
    expect(text).toContain("Casey edited Jordan’s rebuy from $20.00 to $25.00 and confirmed it");
    expect(html).toContain("$20.00");
    expect(html).not.toContain("recorded a buy-in for");
    expect(html).not.toContain("recorded a rebuy for");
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
        finalNet={0}
        paymentStatus={{ phase: "known", settledKeys: new Set(), canMutate: true, retry: vi.fn() }}
      />,
    );
    expect(knownHtml.match(/role="status"/g)).toHaveLength(1);
    expect(knownHtml).toContain("No payment needed.");
    expect(knownHtml).toContain("You&#x27;re square");
  });
});
