"use client";

import { claimHostManagedSeat, clearSeatClaimFragment, seatClaimFromFragment } from "@/lib/seat-claim";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import AcePeek from "@/components/AcePeek";
import BrandHomeLink from "@/components/BrandHomeLink";
import { useToast } from "@/components/ui/Toast";
import PlayerList from "@/components/GameRoom/PlayerList";
import RequestDeck from "@/components/GameRoom/RequestDeck";
import GameLogPanel from "@/components/GameRoom/GameLog";
import InviteSheet from "@/components/GameRoom/InviteSheet";
import RebuySheet from "@/components/GameRoom/RebuySheet";
import JoinPrompt from "@/components/GameRoom/JoinPrompt";
import WaitingForHost from "@/components/GameRoom/WaitingForHost";
import { AddPlayerSheet, CashOutSheet, PlayerSheet } from "@/components/GameRoom/HostPlayerControls";
import LeaveSheet from "@/components/GameRoom/LeaveSheet";
import { useUndo } from "@/components/GameRoom/use-undo";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import EarlyCashOuts from "@/components/GameRoom/EarlyCashOuts";
import GameNotifications from "@/components/GameRoom/GameNotifications";
import { useRoomRequestFeedback } from "@/components/GameRoom/use-room-request-feedback";
import PwaInstallCard from "@/components/PwaInstallCard";
import SettlementScreen from "@/components/Settlement/SettlementScreen";
import FinishedScreen from "@/components/Settlement/FinishedScreen";
import {
  addBuyIn,
  approveEarlyCashOut,
  cancelEarlyCashOut,
  endGame,
  openGame,
  getGameSnapshot,
  leaveGame,
  removeBuyIn,
  withdrawBuyIn,
  removePlayer,
  requestEarlyCashOut,
  markBuyInAdvanceRepaid,
  subscribeToGame,
  updateBuyIn,
  transferHost,
  type GameSyncStatus,
  usingLocalStorage,
  unverifyBuyIn,
  verifyBuyIn,
} from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { playerVerifiedInvested, verifiedPot } from "@/lib/game";
import { useWideScreen } from "@/lib/use-wide-screen";
import { usePlayerIdentity } from "@/lib/use-player-identity";
import { resolveCurrentPlayer } from "@/lib/player-identity";
import SessionEnded from "@/components/GameRoom/SessionEnded";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { gameOpenState } from "@/lib/game-open";
import { getSettlementPaymentStatuses } from "@/lib/payments";
import { isAskingToJoin, keepFinishedGame, randomUUID, setActiveGame, setAskingToJoin } from "@/lib/session";
import { withTimeout } from "@/lib/request-timeout";
import { getEarlyCashOutReview } from "@/lib/settlement";
import type { BuyIn, EarlyCashOut, Game, GameSnapshot, GameStatus, Player } from "@/lib/types";
import { classifyProductOpsFailure, trackProductOpsEvent } from "@/lib/product-ops";

const answerFirst = (count: number) => `Answer ${count === 1 ? "1 request" : `${count} requests`} first`;

function LoadingScreen() {
  return (
    <main tabIndex={-1} id="main-content"
      role="status"
      aria-label="Loading game"
      className="flex min-h-screen items-center justify-center"
    >
      <div className="h-10 w-10 animate-spin rounded-full border-2 border-gray-200 border-t-gray-950" />
      <span className="sr-only">Loading game…</span>
    </main>
  );
}

function NotFoundScreen() {
  return (
    <main tabIndex={-1} id="main-content" className="relative flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:px-6">
      <AcePeek spot="top" className="absolute top-0" />
      <Card padding="lg" className="w-full max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          Game not found
        </h1>
        <p className="mt-1.5 text-sm text-gray-500">
          Check the code or ask the host for the current link. This room may have expired.
        </p>
        <Link
          href="/join"
          className="mt-6 inline-flex h-11 items-center justify-center rounded-lg bg-gray-950 px-6 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2"
        >
          Find a game
        </Link>
      </Card>
    </main>
  );
}

function ClosedRoomScreen({ game, onRetry }: { game: Game; onRetry: () => void }) {
  const localMode = usingLocalStorage();
  return (
    <main tabIndex={-1} id="main-content" className="flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:px-6">
      <Card padding="lg" className="w-full max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">This table is closed</h1>
        <p className="mt-2 break-words text-sm leading-6 text-gray-600">
          {game.name} is {game.status === "ended" ? "finished" : "settling"}. Return in the browser you played in{localMode ? "." : " or sign in with the account you used at this table."}
        </p>
        <p className="mt-2 text-sm leading-6 text-gray-600">Ask {game.host_name} for the payment record if you still need the results.</p>
        <div className="mt-6 grid gap-3">
          {!localMode ? (
            <Link href={`/signin?next=${encodeURIComponent(`/game/${game.code}`)}`} className="inline-flex min-h-11 items-center justify-center rounded-lg bg-gray-950 px-4 font-medium text-white">
              Sign in to your seat
            </Link>
          ) : null}
          <Button fullWidth variant="secondary" onClick={onRetry}>Retry this room</Button>
        </div>
      </Card>
    </main>
  );
}

function GameLoadErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <main tabIndex={-1} id="main-content" className="relative flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:px-6">
      <AcePeek spot="top" className="absolute top-0" />
      <Card padding="lg" className="w-full max-w-md text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          Couldn’t load this game
        </h1>
        <p className="mt-2 text-sm leading-6 text-gray-600">{message}</p>
        <p className="mt-2 text-sm leading-6 text-gray-500">
          Check your connection, then retry in this browser to keep your seat.
        </p>
        <div className="mt-6 grid gap-3">
          <Button fullWidth onClick={onRetry}>
            Retry this room
          </Button>
          <Button fullWidth variant="secondary" onClick={() => navigateToFreshAppPage("/create")}>
            Back to game setup
          </Button>
        </div>
      </Card>
    </main>
  );
}

type RoomSheet = "invite" | "log" | "leave" | "add-player" | "buy-in" | "rebuy" | { manage: string } | { cashOut: string };

function SyncStatusNotice({
  status,
  onRetry,
}: {
  status: GameSyncStatus;
  onRetry: () => void;
}) {
  if (status === "connected") return null;

  const offline = status === "offline";
  const waiting = status === "connecting" || status === "reconnecting";
  const message = offline
    ? "You’re offline. Changes will appear after you reconnect."
    : status === "stale"
      ? "Live updates paused. The last visible totals may be out of date."
      : "Reconnecting to live updates…";

  return (
    <div className="mx-auto w-full max-w-xl px-3 pt-[calc(0.75rem+env(safe-area-inset-top))]">
      <div
        role="status"
        className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-sm shadow-lg backdrop-blur ${
          offline || status === "stale"
            ? "border-amber-300 bg-amber-50/95 text-amber-950"
            : "border-gray-300 bg-(--ante-surface) text-gray-700"
        }`}
      >
        <span>{message}</span>
        {!waiting ? (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-current px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-950 focus-visible:ring-offset-2"
          >
            Retry
          </button>
        ) : null}
      </div>
    </div>
  );
}

export default function GameRoomPage() {
  const { code } = useParams<{ code: string }>();
  // A new room owns fresh screen state, subscriptions, and panel boundaries.
  return <GameRoom key={code} code={code} />;
}

function GameRoom({ code }: { code: string }) {
  const { toast } = useToast();
  const wide = useWideScreen();

  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [shortcutMissing, setShortcutMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryRoom = () => setLoadAttempt((attempt) => attempt + 1);
  const [syncStatus, setSyncStatus] =
    useState<GameSyncStatus>("connecting");
  const { sessionId, userId, resolved, guest } = usePlayerIdentity();
  const [ending, setEnding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [sheet, setSheet] = useState<RoomSheet | null>(null);
  const closeSheet = () => setSheet(null);
  const ledgerActionInFlight = useRef(false);
  const [adding, setAdding] = useState<ReadonlySet<string>>(new Set());
  const quickAddKeys = useRef(new Map<string, { key: string; type: "buy_in" | "rebuy" }>());
  const [declining, setDeclining] = useState<ReadonlySet<string>>(new Set());
  const { current: undoable, offer: offerUndo, undo, flush: flushUndo } = useUndo();
  const previousHostStateRef = useRef<{
    gameId: string;
    playerId: string;
    isHost: boolean;
  } | null>(null);
  const previousGameStatusRef = useRef<{
    gameId: string;
    status: GameStatus;
  } | null>(null);
  const currentPlayerRef = useRef(false);
  const isHostRef = useRef(false);
  const focusRequestedCashOut = useRef(false);
  const pendingRequestStatus = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Local tables have no remote connection to lose or reconnect.
    if (usingLocalStorage()) return;
    const report = (next: GameSyncStatus) => setSyncStatus((status) => status === "signed-out" ? status : next);
    const handleOffline = () => report("offline");
    const handleOnline = () => report("reconnecting");
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    if (!sessionId || !code) {
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    async function load() {
      let journeyId: string | undefined;
      try {
        const game = await withTimeout(openGame(code), "The room lookup took too long.");
        if (cancelled) {
          return;
        }
        if (!game) {
          setNotFound(true);
          setLoading(false);
          return;
        }

        if (game.status !== "ended") setShortcutMissing(!setActiveGame(code));
        journeyId = game.id;

        // A closed room can still show an existing seat. Only active rooms
        // can assign a new one through an invitation.
        const seatToken = game.status === "active" ? seatClaimFromFragment() : null;
        if (seatToken) {
          await claimHostManagedSeat(game.id, seatToken);
          if (cancelled) return;
        }
        const gameSnapshot = await withTimeout(getGameSnapshot(game.id), "The table took too long to load.");
        if (seatToken && !cancelled) {
          clearSeatClaimFragment();
          toast("Your recorded seat is ready.", "success");
        }
        if (cancelled) {
          return;
        }
        setSnapshot(gameSnapshot);
        previousGameStatusRef.current = {
          gameId: gameSnapshot.game.id,
          status: gameSnapshot.game.status,
        };
        setLoading(false);
        // Home can find a finished game again only while it is still open.
        if (game.status === "ended") {
          void getSettlementPaymentStatuses(game.id).catch(() => []).then((statuses) => {
            const marked = new Set(statuses.filter((item) => item.settled).map((item) => item.key));
            if (gameOpenState(gameSnapshot, marked).open) keepFinishedGame(code);
          });
        }

        unsubscribe = subscribeToGame(
          game.id,
          (next) => {
            const previous = previousGameStatusRef.current;
            previousGameStatusRef.current = {
              gameId: next.game.id,
              status: next.game.status,
            };
            if (
              previous?.gameId === next.game.id
              && previous.status !== next.game.status
              && currentPlayerRef.current
              && !isHostRef.current
            ) {
              if (next.game.status === "settling") {
                toast(previous.status === "ended" ? "The host is fixing a count." : "Game ended — starting settlement.");
              } else if (next.game.status === "active") {
                toast("The host went back to the game.");
              } else if (next.game.status === "ended") {
                toast("Final settlement is ready to review.", "success");
              }
            }
            setSnapshot(next);
          },
          {
            onStatusChange: (status) => {
              if (!cancelled) setSyncStatus(status);
            },
          },
        );
        if (cancelled) {
          unsubscribe();
          unsubscribe = null;
        }
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
          const message =
            err instanceof Error
              ? err.message
              : "Failed to load the game. Please try again.";
          setLoadError(message);
          trackProductOpsEvent(
            "game.room_load_failed",
            {
              reason: classifyProductOpsFailure(err),
              storage_mode: usingLocalStorage() ? "local_storage" : "supabase",
            },
            journeyId,
          );
        }
      }
    }

    setLoading(true);
    setNotFound(false);
    setLoadError(null);
    setSnapshot(null);
    previousGameStatusRef.current = null;
    setSyncStatus("connecting");
    void load();

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [code, sessionId, loadAttempt, toast]);

  const currentPlayer = snapshot
    ? resolveCurrentPlayer(snapshot.players, sessionId, userId)
    : null;
  const isHost = currentPlayer?.is_host === true;
  // A sheet belongs to the table as it was; a new phase or host starts without one.
  const phase = snapshot?.game.status;
  useEffect(() => setSheet(null), [phase, isHost]);
  const playerId = currentPlayer?.id;
  const seated = snapshot?.buyIns.some((entry) => entry.player_id === playerId && entry.verified) ?? false;
  // Undo takes this event back, so the player returns to waiting.
  const everApproved = snapshot?.events.some((event) => event.subject_player_id === playerId
    && (event.event_type === "buy_in_verified" || event.metadata.verified_by_correction === true)) ?? false;
  const [stoppedAsking, setStoppedAsking] = useState(false);
  const askKey = useRef<string | null>(null);
  const waitingForHost = !!currentPlayer && !isHost && !currentPlayer.left_at && !seated && !everApproved
    && !stoppedAsking && isAskingToJoin(currentPlayer.id);
  useEffect(() => {
    // Chips that did not come from an approval end the asking for good.
    if (seated && !everApproved && playerId) setAskingToJoin(playerId, false);
  }, [seated, everApproved, playerId]);
  const declinedEventIds = useRoomRequestFeedback(snapshot, currentPlayer?.id, isHost || waitingForHost);
  const leftGame = currentPlayer?.left_at != null;
  const currentEarlyCashOut = currentPlayer
    ? snapshot?.earlyCashOuts.find(
        (item) => item.player_id === currentPlayer.id && item.status !== "cancelled"
      ) ?? null
    : null;
  const hasRequestedCashOut = currentEarlyCashOut?.status === "requested";
  const requests = isHost ? snapshot?.buyIns.filter((entry) => !entry.verified && !declining.has(entry.id)) ?? [] : [];

  useEffect(() => {
    // Waits for the sheet to close, which would otherwise take focus back.
    if (focusRequestedCashOut.current && hasRequestedCashOut && !sheet) {
      focusRequestedCashOut.current = false;
      document.getElementById("early-cash-out-waiting")?.focus();
    }
  }, [hasRequestedCashOut, sheet]);

  useEffect(() => {
    currentPlayerRef.current = Boolean(currentPlayer);
    isHostRef.current = isHost;
  }, [currentPlayer, isHost]);

  useEffect(() => {
    if (!snapshot || !currentPlayer) {
      previousHostStateRef.current = null;
      return;
    }

    const previous = previousHostStateRef.current;
    if (
      previous?.gameId === snapshot.game.id
      && previous.playerId === currentPlayer.id
      && !previous.isHost
      && isHost
    ) {
      toast(
        "You're the host now — you can manage the ledger and end the game.",
        "success",
      );
    }

    previousHostStateRef.current = {
      gameId: snapshot.game.id,
      playerId: currentPlayer.id,
      isHost,
    };
  }, [currentPlayer, isHost, snapshot, toast]);

  const handleJoined = useCallback(async (gameId: string) => {
    setSnapshot(await getGameSnapshot(gameId));
  }, []);

  const refreshGameSnapshot = useCallback(async () => {
    if (!snapshot) throw new Error("The game has not loaded yet.");
    setSyncStatus("connecting");
    try {
      setSnapshot(await getGameSnapshot(snapshot.game.id));
      setSyncStatus("connected");
    } catch (err) {
      setSyncStatus(navigator.onLine ? "stale" : "offline");
      throw err instanceof Error ? err : new Error("Could not refresh the game. Please retry.", { cause: err });
    }
  }, [snapshot]);

  const handleRetrySync = useCallback(async () => {
    try {
      await refreshGameSnapshot();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Could not refresh the game.",
        "error",
      );
    }
  }, [refreshGameSnapshot, toast]);

  async function handleRequest(
    type: "buy_in" | "rebuy",
    amount: number,
    frontedByPlayerId: string | null,
    operationKey: string,
  ): Promise<boolean> {
    if (ledgerActionInFlight.current || !snapshot || !currentPlayer) return false;
    ledgerActionInFlight.current = true;
    const label = type === "rebuy" ? "Rebuy" : "Buy-in";
    try {
      const entry = await addBuyIn(snapshot.game.id, currentPlayer.id, amount, type, frontedByPlayerId, operationKey);
      toast(
        entry.verified ? `${label} added` : `${label} requested. Waiting for the host.`,
        entry.verified ? "success" : "info",
        entry.verified ? undefined : pendingRequestStatus.current,
      );
      void quietRefresh();
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : `Failed to add ${label.toLowerCase()}.`, "error");
      return false;
    } finally {
      ledgerActionInFlight.current = false;
    }
  }

  /** Realtime is optional, so read the ledger back after a write. */
  async function quietRefresh() {
    if (!snapshot) return;
    try {
      setSnapshot(await getGameSnapshot(snapshot.game.id));
    } catch {
      setSyncStatus("stale");
    }
  }

  async function undoEntry(buyInId: string) {
    try {
      await removeBuyIn(buyInId);
      setSnapshot((current) => current ? { ...current, buyIns: current.buyIns.filter((entry) => entry.id !== buyInId) } : current);
      await quietRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not undo. Check the game log.", "error");
    }
  }

  async function handleQuickAdd(player: Player) {
    if (!snapshot || adding.has(player.id)) return;
    const { id: gameId, buy_in_amount: amount } = snapshot.game;
    // A held key retries the same add. Once its entry shows, that add was saved.
    const saved = (key: string, entries: BuyIn[]) => entries.find((entry) => entry.operation_key === key);
    let held = quickAddKeys.current.get(player.id);
    if (!held || saved(held.key, snapshot.buyIns)) {
      held = { key: randomUUID(), type: snapshot.buyIns.some((entry) => entry.player_id === player.id) ? "rebuy" : "buy_in" };
      quickAddKeys.current.set(player.id, held);
    }
    const { key, type } = held;
    setAdding((current) => new Set(current).add(player.id));
    try {
      const entry = await addBuyIn(gameId, player.id, amount, type, null, key).catch(async (error) => {
        const latest = await getGameSnapshot(gameId).catch(() => null);
        const landed = latest && saved(key, latest.buyIns);
        if (!landed) throw error;
        return landed;
      });
      quickAddKeys.current.delete(player.id);
      setSnapshot((current) => current && !current.buyIns.some((item) => item.id === entry.id)
        ? { ...current, buyIns: [...current.buyIns, entry] } : current);
      offerUndo({ message: `Added ${formatMoney(amount)} for ${player.name}`, undo: () => undoEntry(entry.id) });
      await quietRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Failed to add the buy-in.", "error");
    } finally {
      setAdding((current) => new Set([...current].filter((id) => id !== player.id)));
    }
  }

  /** Leaves the waiting screen for the table. */
  function stopAsking() {
    if (!playerId) return;
    setAskingToJoin(playerId, false);
    setStoppedAsking(true);
    requestAnimationFrame(() => document.getElementById("active-table-heading")?.focus());
  }

  async function handleCancelRequest(requests: BuyIn[]) {
    try {
      for (const request of requests) await withdrawBuyIn(request.id);
      stopAsking();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not cancel your request.", "error");
    }
    await quietRefresh();
  }

  async function handleAskAgain() {
    if (!snapshot || !currentPlayer) return;
    askKey.current ??= randomUUID();
    try {
      await addBuyIn(snapshot.game.id, currentPlayer.id, snapshot.game.buy_in_amount, "buy_in", null, askKey.current);
      askKey.current = null;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not send your request.", "error");
    }
    await quietRefresh();
  }

  async function handleLeave() {
    if (!currentPlayer) {
      return;
    }
    setLeaving(true);
    try {
      await leaveGame(currentPlayer.id);
      toast("You left the game");
      await quietRefresh();
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to leave the game.",
        "error",
      );
    } finally {
      setLeaving(false);
    }
  }

  async function handleRequestEarlyCashOut(amount: number): Promise<boolean> {
    if (!snapshot || !currentPlayer) return false;
    focusRequestedCashOut.current = true;
    try {
      await requestEarlyCashOut(snapshot.game.id, currentPlayer.id, amount);
      return true;
    } catch (err) {
      focusRequestedCashOut.current = false;
      toast(err instanceof Error ? err.message : "Could not request the early cash-out.", "error");
      return false;
    }
  }

  /** The host counts the chips and locks the payment in one step. */
  async function handleCashOut(player: Player, chips: number) {
    if (!snapshot) return;
    // A held answer is still waiting in the ledger until it is sent.
    await flushUndo();
    await requestEarlyCashOut(snapshot.game.id, player.id, chips);
    const latest = await getGameSnapshot(snapshot.game.id);
    setSnapshot(latest);
    const request = latest.earlyCashOuts.find((item) => item.player_id === player.id && item.status === "requested");
    // A failed lock leaves the request on the table to approve or correct.
    // Reviewed against what the host's sheet showed, not the fresh read.
    if (request) await lockEarlyCashOut(request, getEarlyCashOutReview(snapshot, request));
    await quietRefresh();
  }

  async function handleMakeHost(player: Player) {
    if (!snapshot) return;
    try {
      // Only this host can send a held answer.
      await flushUndo();
      await transferHost(snapshot.game.id, player.id);
      toast(`${player.name} is the host now`, "success");
      await quietRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not hand over the table.", "error");
    }
  }

  async function readPendingEarlyCashOut(request: EarlyCashOut) {
    const latest = await withTimeout(getGameSnapshot(request.game_id), "Could not refresh the cash-out request. Try again.");
    setSnapshot(latest);
    const current = latest.earlyCashOuts.find((item) => item.id === request.id);
    if (latest.game.status !== "active" || current?.status !== "requested"
      || current.updated_at !== request.updated_at || current.cash_out_amount !== request.cash_out_amount) {
      throw new Error("This request changed. Review the current cash-out before continuing.");
    }
    return { latest, current };
  }

  async function lockEarlyCashOut(request: EarlyCashOut, reviewed: ReturnType<typeof getEarlyCashOutReview>): Promise<void> {
    const { latest, current } = await readPendingEarlyCashOut(request);
    const review = getEarlyCashOutReview(latest, current);
    if (!reviewed.hostId || review.hostId !== reviewed.hostId || review.buyInAmount !== reviewed.buyInAmount
      || review.fundingAdjustment !== reviewed.fundingAdjustment || review.priorCarry !== reviewed.priorCarry
      || review.pendingCount > 0) {
      throw new Error("The buy-ins or host changed. Review the updated payment before locking.");
    }
    await approveEarlyCashOut(request.id, {
      updatedAt: request.updated_at,
      cashOutAmount: request.cash_out_amount,
      bankPlayerId: reviewed.hostId,
      verifiedBuyInAmount: reviewed.buyInAmount,
      net: reviewed.net,
    });
    toast("Early cash-out locked — payment is ready", "success");
  }

  async function handleApproveEarlyCashOut(request: EarlyCashOut, reviewed: ReturnType<typeof getEarlyCashOutReview>): Promise<void> {
    try {
      await lockEarlyCashOut(request, reviewed);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not approve the early cash-out.", "error");
    }
  }

  async function handleCorrectEarlyCashOut(request: EarlyCashOut, amount: number): Promise<boolean> {
    try {
      const { current } = await readPendingEarlyCashOut(request);
      await requestEarlyCashOut(current.game_id, current.player_id, amount);
      toast("Cash-out request updated for review", "success");
      return true;
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not correct the early cash-out.", "error");
      return false;
    }
  }

  async function handleCancelEarlyCashOut(earlyCashOutId: string): Promise<void> {
    try {
      await cancelEarlyCashOut(earlyCashOutId);
      toast(isHost ? "Early cash-out returned for correction" : "Early cash-out cancelled");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not cancel the early cash-out.", "error");
    }
  }

  /** Sent at once, so the player is not left waiting on this phone. Undo makes it a request again. */
  async function handleApprove(request: BuyIn) {
    const name = snapshot?.players.find((player) => player.id === request.player_id)?.name ?? "A player";
    const sent = verifyBuyIn(request.id);
    // The card leaves the deck without waiting for the reply.
    setSnapshot((current) => current ? {
      ...current,
      buyIns: current.buyIns.map((entry) => entry.id === request.id ? { ...entry, verified: true } : entry),
    } : current);
    offerUndo({
      message: `Added ${formatMoney(request.amount)} for ${name}`,
      undo: async () => {
        try {
          // An approval still on its way would otherwise land after the undo.
          await sent;
          await unverifyBuyIn(request.id);
        } catch (err) {
          toast(err instanceof Error ? err.message : "Could not undo. Check the game log.", "error");
        }
        await quietRefresh();
      },
    });
    try {
      await sent;
    } catch (err) {
      void flushUndo();
      toast(err instanceof Error ? err.message : "Failed to verify buy-in.", "error");
    }
    await quietRefresh();
  }

  /** Saying no deletes the request, so it is sent only once Undo has passed. */
  function handleDecline(request: BuyIn) {
    const name = snapshot?.players.find((player) => player.id === request.player_id)?.name ?? "A player";
    const restore = () => setDeclining((current) => new Set([...current].filter((id) => id !== request.id)));
    setDeclining((current) => new Set(current).add(request.id));
    offerUndo({
      message: `Said no to ${name}`,
      undo: restore,
      commit: async () => {
        try {
          await removeBuyIn(request.id);
          await quietRefresh();
        } catch (err) {
          restore();
          toast(err instanceof Error ? err.message : "Could not decline the request.", "error");
        }
      },
    });
  }

  /** Errors go back to the card or log line, which shows them beside the field. */
  async function handleEdit(buyInId: string, amount: number, operationKey: string) {
    await updateBuyIn(buyInId, amount, operationKey);
    // Keep the initiating host responsive while the room-wide subscription
    // reconciles the authoritative snapshot and audit entry.
    setSnapshot((current) =>
      current
        ? {
            ...current,
            buyIns: current.buyIns.map((buyIn) =>
              buyIn.id === buyInId ? { ...buyIn, amount, verified: true } : buyIn,
            ),
          }
        : current,
    );
    toast("Buy-in updated", "success");
  }

  async function handleRemoveBuyIn(buyInId: string) {
    await removeBuyIn(buyInId);
    setSnapshot((current) => current ? { ...current, buyIns: current.buyIns.filter((entry) => entry.id !== buyInId) } : current);
    await quietRefresh();
  }

  async function handleMarkAdvanceRepaid(buyInId: string) {
    try {
      await markBuyInAdvanceRepaid(buyInId);
      setSnapshot((current) =>
        current
          ? {
              ...current,
              buyIns: current.buyIns.map((buyIn) =>
                buyIn.id === buyInId
                  ? { ...buyIn, fronted_by_player_id: null }
                  : buyIn,
              ),
            }
          : current,
      );
      toast("Advance marked repaid", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to mark the advance repaid.",
        "error",
      );
    }
  }

  async function handleRemovePlayer(playerId: string) {
    try {
      await removePlayer(playerId);
      toast("Player removed");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to remove player.",
        "error",
      );
    }
  }

  async function handleHostPlayerSaved() {
    if (!snapshot) return;
    try {
      setSnapshot(await getGameSnapshot(snapshot.game.id));
      toast("Table updated", "success");
    } catch {
      toast("Entry saved. Reconnecting to refresh the table.");
      setSyncStatus("stale");
    }
  }

  async function handleEndGame() {
    if (!snapshot) {
      return;
    }
    setEnding(true);
    try {
      // A held answer still sits in the ledger until it is sent.
      await flushUndo();
      const waiting = (await getGameSnapshot(snapshot.game.id)).buyIns.filter((entry) => !entry.verified).length;
      if (waiting) {
        await quietRefresh();
        toast(answerFirst(waiting), "error");
        return;
      }
      await endGame(snapshot.game.id);
      toast("Game ended — settling now");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to end the game.",
        "error",
      );
    } finally {
      setEnding(false);
    }
  }

  if (loading) {
    return <LoadingScreen />;
  }

  if (notFound) {
    return <NotFoundScreen />;
  }

  if (loadError) {
    return <GameLoadErrorScreen message={loadError} onRetry={retryRoom} />;
  }

  if (!snapshot) {
    return <LoadingScreen />;
  }

  // `guest` is known only once a session was seen, so a failed check on poor signal is not an ended one.
  if (!usingLocalStorage() && (syncStatus === "signed-out" || (resolved && !userId && guest !== undefined))) {
    return <SessionEnded code={snapshot.game.code} guest={guest === true} onRejoin={retryRoom} />;
  }

  if (!currentPlayer) {
    if (snapshot.game.status !== "active") {
      return <ClosedRoomScreen game={snapshot.game} onRetry={retryRoom} />;
    }
    return (
      <JoinPrompt
        game={snapshot.game}
        playerCount={snapshot.players.length}
        onJoined={handleJoined}
      />
    );
  }

  if (snapshot.game.status !== "active") {
    return (
      <>
        <SyncStatusNotice status={syncStatus} onRetry={handleRetrySync} />
        {snapshot.game.status === "ended"
          ? <FinishedScreen key={snapshot.game.id} snapshot={snapshot} />
          : <SettlementScreen snapshot={snapshot} onRefresh={refreshGameSnapshot} />}
      </>
    );
  }

  const { game, players, buyIns } = snapshot;
  const localMode = usingLocalStorage();
  const myRequests = isHost ? [] : buyIns.filter((entry) => entry.player_id === currentPlayer.id && !entry.verified);
  const hasBuyIn = buyIns.some((entry) => entry.player_id === currentPlayer.id);
  const canPlay = !leftGame && !hasRequestedCashOut;
  const picked = typeof sheet === "object" && sheet
    ? players.find((player) => player.id === ("manage" in sheet ? sheet.manage : sheet.cashOut))
    : undefined;
  const addByName = isHost && !leftGame ? () => setSheet("add-player") : undefined;
  const log = (inline: boolean) => (
    <RoomSectionBoundary key={`log-${game.id}`} gameId={game.id} name="Activity" onRetry={refreshGameSnapshot}>
      <GameLogPanel inline={inline} snapshot={snapshot} declinedEventIds={declinedEventIds} open={sheet === "log"} onOpen={() => setSheet("log")}
        isHost={isHost} onEdit={handleEdit} onRemove={handleRemoveBuyIn} onRestored={quietRefresh} onClose={closeSheet} />
    </RoomSectionBoundary>
  );
  const deck = requests.length ? (
    <RequestDeck snapshot={snapshot} requests={requests} onApprove={handleApprove} onDecline={handleDecline} onEdit={handleEdit} />
  ) : null;
  const endGameClass = "h-[54px] w-full";

  if (waitingForHost) {
    return (
      <>
        <SyncStatusNotice status={syncStatus} onRetry={handleRetrySync} />
        <WaitingForHost hostName={game.host_name} amount={game.buy_in_amount} pending={myRequests.length > 0}
          onCancel={() => handleCancelRequest(myRequests)} onAskAgain={handleAskAgain} onNotNow={stopAsking} />
      </>
    );
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col focus:outline-none lg:max-w-4xl">
      {wide ? (
        <div className="flex shrink-0 items-center justify-between px-5 py-3">
          <BrandHomeLink />
          <Link href={userId ? "/dashboard" : "/signin"} className="inline-flex min-h-11 items-center rounded-lg px-3 -mr-3 font-semibold text-gray-600">
            {userId ? "You" : "Sign in"}
          </Link>
        </div>
      ) : null}
      <SyncStatusNotice status={syncStatus} onRetry={handleRetrySync} />
      <div className="flex min-h-0 flex-1 gap-10">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Capped, so a long name at large text cannot push the list and buttons off screen. */}
          <header className="max-h-[28dvh] shrink-0 overflow-y-auto px-[20px] pt-4 pb-2">
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <h1 id="active-table-heading" tabIndex={-1} className="app-display-title min-w-0 wrap-anywhere text-[1.75rem]">{game.name}</h1>
              {isHost ? (
                <Button variant="secondary" aria-haspopup="dialog" onClick={() => setSheet("invite")}>
                  {localMode ? "On this device" : "Invite"}
                </Button>
              ) : canPlay ? (
                <Button variant="secondary" className="text-red-700!" aria-haspopup="dialog" onClick={() => setSheet("leave")}>Leave</Button>
              ) : null}
            </div>
            <p className="wrap-anywhere text-gray-600">
              {isHost ? `${formatMoney(game.buy_in_amount)} buy-in` : `${game.host_name} is hosting`}, {formatMoney(verifiedPot(snapshot))} in play
            </p>
            {localMode ? <p className="text-sm text-gray-600">Saved on this device. Live sync is off.</p> : null}
          </header>

          <div data-room-scroll className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-[20px] pb-4">
            {shortcutMissing && (
              <p role="status" className="mb-3 text-sm text-gray-700">
                This browser couldn’t save a shortcut. Bookmark this page to reopen the table here.
              </p>
            )}
            <div ref={pendingRequestStatus} role="status" />

            <RoomSectionBoundary key={`early-${game.id}`} gameId={game.id} name="Early cash-outs" onRetry={refreshGameSnapshot}>
              <div className="mb-3 empty:hidden">
                <EarlyCashOuts
                  snapshot={snapshot}
                  currentPlayerId={currentPlayer.id}
                  isHost={isHost}
                  onApprove={handleApproveEarlyCashOut}
                  onCancel={handleCancelEarlyCashOut}
                  onCorrect={handleCorrectEarlyCashOut}
                  sectionHeadingId="early-review-heading"
                  paymentReviewSecondary={requests.length > 0}
                />
              </div>
            </RoomSectionBoundary>

            {isHost ? (
              wide ? null : log(false)
            ) : (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 rounded-2xl bg-(--ante-soft) px-4 py-3.5">
                  <span>You’re in for</span>
                  <strong className="text-[2.125rem] leading-tight font-semibold tracking-tight tabular-nums">{formatMoney(playerVerifiedInvested(snapshot, currentPlayer.id))}</strong>
                </div>
                <h2 className="mt-5 mb-2 font-semibold">At the table</h2>
              </>
            )}

            <PlayerList
              snapshot={snapshot}
              currentPlayerId={currentPlayer.id}
              isHost={isHost}
              adding={adding}
              onAdd={handleQuickAdd}
              onManage={(player) => setSheet({ manage: player.id })}
              onCashOut={(player) => setSheet({ cashOut: player.id })}
              onSaved={handleHostPlayerSaved}
            />

            {isHost && players.length === 1 ? (
              <div className="mt-4 flex items-end justify-center gap-2 border-b border-(--ante-border)">
                <AcePeek spot="bottom" />
                <p className="pb-4 text-gray-600">Invite the others to the table.</p>
              </div>
            ) : null}

            {isHost || wide ? null : log(false)}

            {myRequests.length ? (
              <p role="status" className="mt-2 rounded-xl bg-(--ante-soft) px-4 py-3 font-medium">
                Waiting for {game.host_name} to approve {formatMoney(myRequests.reduce((sum, entry) => sum + entry.amount, 0))}
              </p>
            ) : null}

            {leftGame ? null : <GameNotifications isHost={isHost} />}
            <PwaInstallCard gameCode={game.code}
              blocked={buyIns.some((entry) => !entry.verified) || snapshot.earlyCashOuts.some((item) => item.status === "requested")} />
          </div>

          <div className="max-h-[60dvh] shrink-0 overflow-y-auto overscroll-contain px-[20px] pt-1 pb-[calc(0.875rem+env(safe-area-inset-bottom))]">
            <div role="status">
              {undoable ? (
                <div className="mb-2 flex min-h-[50px] items-center justify-between gap-3 rounded-xl bg-gray-950 pr-1.5 pl-4 text-white">
                  <span className="min-w-0 wrap-anywhere">{undoable.message}</span>
                  <button type="button" onClick={() => void undo()} className="min-h-11 shrink-0 rounded-lg px-3 font-bold focus-visible:outline-2 focus-visible:outline-white">Undo</button>
                </div>
              ) : null}
            </div>
            {wide ? null : deck}
            {leftGame ? (
              <p className="rounded-xl bg-(--ante-soft) p-3 text-center text-sm text-gray-700 wrap-anywhere">
                {currentEarlyCashOut?.status === "locked"
                  ? "You cashed out early. Your payment record is above."
                  : `You left this game. Ask ${game.host_name} to return your existing seat to the table.`}
              </p>
            ) : isHost ? (
              requests.length ? (
                <Button variant="secondary" className={`mt-2 ${endGameClass}`} onClick={() => toast(answerFirst(requests.length), "error")}>End game</Button>
              ) : (
                <ConfirmButton
                  variant="secondary"
                  className={endGameClass}
                  confirmVariant="primary"
                  confirmationTitle="End the game?"
                  confirmationDescription="This stops new buy-ins and moves everyone to cash-out entry."
                  confirmLabel="Start cash-outs"
                  onConfirm={handleEndGame}
                  loading={ending}
                >
                  End game
                </ConfirmButton>
              )
            ) : canPlay ? (
              <Button fullWidth className="h-auto! min-h-[54px] py-2 wrap-anywhere" aria-haspopup="dialog" onClick={() => setSheet(hasBuyIn ? "rebuy" : "buy-in")}>
                {hasBuyIn ? "Rebuy" : `Buy in for ${formatMoney(game.buy_in_amount)}`}
              </Button>
            ) : null}
          </div>
        </div>
        {wide ? (
          <aside className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pt-1 pb-6">
            {deck ? <div className="mb-6">{deck}</div> : null}
            {log(true)}
          </aside>
        ) : null}
      </div>

      {sheet === "invite" ? (
        <InviteSheet game={game} isHost={isHost} isLocalMode={localMode} onAddByName={addByName} onClose={closeSheet} />
      ) : null}
      {sheet === "add-player" && isHost ? <AddPlayerSheet snapshot={snapshot} onSaved={handleHostPlayerSaved} onClose={closeSheet} /> : null}
      {picked && isHost && typeof sheet === "object" && sheet ? (
        "cashOut" in sheet ? (
          <CashOutSheet key={picked.id} snapshot={{ ...snapshot, buyIns: buyIns.filter((entry) => !declining.has(entry.id)) }} player={picked} onCashOut={handleCashOut} onClose={closeSheet} />
        ) : (
          <PlayerSheet key={picked.id} snapshot={snapshot} player={picked} currentPlayerId={currentPlayer.id}
            onCashOut={() => setSheet({ cashOut: picked.id })} onMakeHost={handleMakeHost}
            onSaved={handleHostPlayerSaved} onRemovePlayer={handleRemovePlayer} onMarkRepaid={handleMarkAdvanceRepaid} onClose={closeSheet} />
        )
      ) : null}
      {sheet === "leave" && !isHost ? (
        <LeaveSheet snapshot={snapshot} playerId={currentPlayer.id} leaving={leaving}
          onRequest={handleRequestEarlyCashOut} onLeave={handleLeave} onClose={closeSheet} />
      ) : null}
      {sheet === "buy-in" || sheet === "rebuy" ? (
        <RebuySheet kind={sheet} tableAmount={game.buy_in_amount} hostName={game.host_name}
          lenders={players.filter((player) => player.id !== currentPlayer.id && !player.left_at)}
          onSubmit={(amount, frontedBy, key) => handleRequest(sheet === "rebuy" ? "rebuy" : "buy_in", amount, frontedBy, key)}
          onClose={closeSheet} />
      ) : null}
    </main>
  );
}
