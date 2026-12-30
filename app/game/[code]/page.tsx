"use client";

import { claimHostManagedSeat, clearSeatClaimFragment, seatClaimFromFragment } from "@/lib/seat-claim";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import GameHeader from "@/components/GameRoom/GameHeader";
import PlayerList from "@/components/GameRoom/PlayerList";
import ActivityFeed from "@/components/GameRoom/ActivityFeed";
import BuyInActions from "@/components/GameRoom/BuyInActions";
import JoinPrompt from "@/components/GameRoom/JoinPrompt";
import HostLeaveButton from "@/components/GameRoom/HostLeaveButton";
import PendingApprovals, { type ApprovalProgress } from "@/components/GameRoom/PendingApprovals";
import OutstandingAdvances from "@/components/GameRoom/OutstandingAdvances";
import EarlyCashOutButton from "@/components/GameRoom/EarlyCashOutButton";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
import EarlyCashOuts from "@/components/GameRoom/EarlyCashOuts";
import AcquisitionPrompt from "@/components/GameRoom/AcquisitionPrompt";
import GameNotifications from "@/components/GameRoom/GameNotifications";
import { useRoomRequestFeedback } from "@/components/GameRoom/use-room-request-feedback";
import PwaInstallCard from "@/components/PwaInstallCard";
import SettlementScreen from "@/components/Settlement/SettlementScreen";
import {
  addBuyIn,
  approveEarlyCashOut,
  cancelEarlyCashOut,
  endGame,
  getGame,
  getGameSnapshot,
  leaveGame,
  removeBuyIn,
  removePlayer,
  requestEarlyCashOut,
  markBuyInAdvanceRepaid,
  subscribeToGame,
  updateBuyIn,
  transferHostAndLeave,
  type GameSyncStatus,
  usingLocalStorage,
  verifyBuyIn,
} from "@/lib/data";
import { usePlayerIdentity } from "@/lib/use-player-identity";
import { resolveCurrentPlayer } from "@/lib/player-identity";
import { pendingPot, verifiedPot } from "@/lib/game";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { clearActiveGame, setActiveGame } from "@/lib/session";
import { withTimeout } from "@/lib/request-timeout";
import { getEarlyCashOutReview } from "@/lib/settlement";
import type { EarlyCashOut, Game, GameSnapshot, GameStatus } from "@/lib/types";
import { classifyProductOpsFailure, trackProductOpsEvent } from "@/lib/product-ops";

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
    <main tabIndex={-1} id="main-content" className="flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:px-6">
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
    <main tabIndex={-1} id="main-content" className="flex min-h-screen flex-col items-center justify-center px-4 py-16 sm:px-6">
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

  const [snapshot, setSnapshot] = useState<GameSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [shortcutMissing, setShortcutMissing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const retryRoom = () => setLoadAttempt((attempt) => attempt + 1);
  const [syncStatus, setSyncStatus] =
    useState<GameSyncStatus>("connecting");
  const { sessionId, userId } = usePlayerIdentity();
  const [ending, setEnding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [ledgerAction, setLedgerAction] = useState<"buy-in" | "rebuy" | null>(
    null,
  );
  const ledgerActionInFlight = useRef(false);
  const addPlayerTrigger = useRef<HTMLButtonElement>(null);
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
    const handleOffline = () => setSyncStatus("offline");
    const handleOnline = () => setSyncStatus("reconnecting");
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
        const game = await withTimeout(getGame(code), "The room lookup took too long.");
        if (cancelled) {
          return;
        }
        if (!game) {
          setNotFound(true);
          setLoading(false);
          return;
        }

        if (game.status === "ended") clearActiveGame(code);
        else setShortcutMissing(!setActiveGame(code));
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
        if (gameSnapshot.game.status === "ended") clearActiveGame(gameSnapshot.game.code);
        setSnapshot(gameSnapshot);
        previousGameStatusRef.current = {
          gameId: gameSnapshot.game.id,
          status: gameSnapshot.game.status,
        };
        setLoading(false);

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
                toast("Game ended — starting settlement.");
              } else if (next.game.status === "active") {
                toast("The host went back to the game.");
              } else if (next.game.status === "ended") {
                toast("Final settlement is ready to review.", "success");
              }
            }
            if (next.game.status === "ended") clearActiveGame(next.game.code);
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
  const requestEvidence = useRoomRequestFeedback(snapshot, currentPlayer?.id, isHost);
  const leftGame = currentPlayer?.left_at != null;
  const currentEarlyCashOut = currentPlayer
    ? snapshot?.earlyCashOuts.find(
        (item) => item.player_id === currentPlayer.id && item.status !== "cancelled"
      ) ?? null
    : null;
  const hasRequestedCashOut = currentEarlyCashOut?.status === "requested";
  const pendingApprovalCount = isHost ? snapshot?.buyIns.filter((entry) => !entry.verified).length ?? 0 : 0;
  const earlyRequestCount = isHost ? snapshot?.earlyCashOuts.filter((entry) => entry.status === "requested").length ?? 0 : 0;
  const reviewing = pendingApprovalCount > 0 || earlyRequestCount > 0;

  useEffect(() => {
    if (focusRequestedCashOut.current && hasRequestedCashOut) {
      focusRequestedCashOut.current = false;
      document.getElementById("early-cash-out-waiting")?.focus();
    }
  }, [hasRequestedCashOut]);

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

  async function handleBuyIn(
    frontedByPlayerId: string | null,
    operationKey: string,
  ): Promise<boolean> {
    if (ledgerActionInFlight.current || !snapshot || !currentPlayer) {
      return false;
    }

    ledgerActionInFlight.current = true;
    setLedgerAction("buy-in");
    try {
      const entry = await addBuyIn(
        snapshot.game.id,
        currentPlayer.id,
        snapshot.game.buy_in_amount,
        "buy_in",
        frontedByPlayerId,
        operationKey,
      );
      toast(
        entry.verified
          ? (entry.fronted_by_player_id ? "Buy-in and outstanding advance added" : "Buy-in added")
          : "Buy-in requested. Waiting for the host.",
        entry.verified ? "success" : "info",
        entry.verified ? undefined : pendingRequestStatus.current,
      );
      return true;
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to add buy-in.",
        "error",
      );
      return false;
    } finally {
      ledgerActionInFlight.current = false;
      setLedgerAction(null);
    }
  }

  async function handleRebuy(
    amount: number,
    frontedByPlayerId: string | null,
    operationKey: string,
  ): Promise<boolean> {
    if (ledgerActionInFlight.current || !snapshot || !currentPlayer) {
      return false;
    }

    ledgerActionInFlight.current = true;
    setLedgerAction("rebuy");
    try {
      const entry = await addBuyIn(
        snapshot.game.id,
        currentPlayer.id,
        amount,
        "rebuy",
        frontedByPlayerId,
        operationKey,
      );
      toast(
        entry.verified
          ? (entry.fronted_by_player_id ? "Rebuy and outstanding advance added" : "Rebuy added")
          : "Rebuy requested. Waiting for the host.",
        entry.verified ? "success" : "info",
        entry.verified ? undefined : pendingRequestStatus.current,
      );
      return true;
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to add rebuy.",
        "error",
      );
      return false;
    } finally {
      ledgerActionInFlight.current = false;
      setLedgerAction(null);
    }
  }

  async function handleLeave(nextHostId?: string) {
    if (!currentPlayer) {
      return;
    }
    setLeaving(true);
    try {
      if (nextHostId && snapshot) {
        await transferHostAndLeave(snapshot.game.id, currentPlayer.id, nextHostId);
        toast("Host transferred — you left the game", "success");
      } else {
        await leaveGame(currentPlayer.id);
        toast("You left the game");
      }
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

  async function handleApproveEarlyCashOut(request: EarlyCashOut, reviewed: ReturnType<typeof getEarlyCashOutReview>): Promise<void> {
    try {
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

  async function handleVerify(buyInId: string) {
    const entry = snapshot?.buyIns.find(item => item.id === buyInId);
    try {
      await verifyBuyIn(buyInId);
      showVerifiedBuyIns(new Set([buyInId]));
      toast(entry?.type === "rebuy" ? "Rebuy approved" : "Buy-in approved", "success");
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to verify buy-in.",
        "error",
      );
    }
  }

  function showVerifiedBuyIns(approved: Set<string>) {
    setSnapshot((current) => current ? {
      ...current,
      buyIns: current.buyIns.map((entry) => approved.has(entry.id) ? { ...entry, verified: true } : entry),
    } : current);
  }

  async function handleVerifyAll(buyInIds: string[]): Promise<ApprovalProgress> {
    const approved = new Set<string>();
    let remainingIds = buyInIds;
    let failedId: string | null = null;
    if (!snapshot) return { approvedIds: [], remainingIds, failedId };

    async function reconcileApprovals(gameId: string) {
      const latest = await withTimeout(getGameSnapshot(gameId), "Could not check the current approvals.");
      setSnapshot(latest);
      const entries = new Map(latest.buyIns.map((item) => [item.id, item]));
      remainingIds = remainingIds.filter((id) => {
        if (entries.get(id)?.verified) approved.add(id);
        return entries.has(id) && !approved.has(id);
      });
    }

    try {
      await reconcileApprovals(snapshot.game.id);
      for (const buyInId of remainingIds) {
        failedId = buyInId;
        await verifyBuyIn(buyInId);
        approved.add(buyInId);
      }
      remainingIds = [];
    } catch {
      // A failed response can follow a committed approval. Check the ledger
      // before labeling the result or retrying any IDs from the interrupted batch.
      remainingIds = remainingIds.filter((id) => !approved.has(id));
      if (failedId) {
        try {
          await reconcileApprovals(snapshot.game.id);
        } catch {
          // The next attempt reads the ledger again before sending any writes.
        }
      }
    }
    showVerifiedBuyIns(approved);
    if (!remainingIds.length && approved.size) {
      toast(`${approved.size} ${approved.size === 1 ? "request" : "requests"} approved`, "success");
    }
    return { approvedIds: [...approved], remainingIds, failedId: failedId && remainingIds.includes(failedId) ? failedId : null };
  }

  async function handleEdit(buyInId: string, amount: number, operationKey: string) {
    try {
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
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to update buy-in.",
        "error",
      );
      throw err;
    }
  }

  async function handleRemoveBuyIn(buyInId: string) {
    const entry = snapshot?.buyIns.find(item => item.id === buyInId);
    const label = entry?.type === "rebuy" ? "Rebuy" : "Buy-in";
    try {
      await removeBuyIn(buyInId);
      toast(entry?.verified === false ? `${label} request declined` : `${label} removed`);
    } catch (err) {
      toast(
        err instanceof Error ? err.message : "Failed to remove buy-in.",
        "error",
      );
    }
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
    if (pendingApprovalCount > 0) {
      focusReviewQueue();
      return;
    }
    setEnding(true);
    try {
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

  function focusReviewQueue() {
    const heading = document.getElementById(pendingApprovalCount ? "approvals-heading" : "early-review-heading");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "start" });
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

  if (!currentPlayer) {
    if (snapshot.game.status !== "active") {
      return <ClosedRoomScreen game={snapshot.game} onRetry={retryRoom} />;
    }
    return (
      <JoinPrompt
        game={snapshot.game}
        onJoined={handleJoined}
      />
    );
  }

  if (snapshot.game.status !== "active") {
    return (
      <>
        <SyncStatusNotice status={syncStatus} onRetry={handleRetrySync} />
        <SettlementScreen snapshot={snapshot} onRefresh={refreshGameSnapshot} />
      </>
    );
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-3xl px-[16px] pb-32 focus:outline-none sm:px-6 md:pb-24">
      <SyncStatusNotice status={syncStatus} onRetry={handleRetrySync} />
      {shortcutMissing && (
        <p role="status" className="mt-3 text-sm text-gray-700">
          This browser couldn’t save a shortcut. Bookmark this page to reopen the table here.
        </p>
      )}
      <GameHeader
        game={snapshot.game}
        verifiedPot={verifiedPot(snapshot)}
        pendingPot={pendingPot(snapshot)}
        playerCount={snapshot.players.length}
        isLocalMode={usingLocalStorage()}
        isHost={isHost}
        onEndGame={handleEndGame}
        ending={ending}
        pendingApprovalCount={pendingApprovalCount}
        earlyRequestCount={earlyRequestCount}
        onReview={focusReviewQueue}
        onAddLocalPlayer={isHost && !leftGame ? () => addPlayerTrigger.current?.click() : undefined}
      />

      <div ref={pendingRequestStatus} role="status" />

      <div className="mt-7 space-y-8">
        <PendingApprovals
          snapshot={snapshot}
          isHost={isHost}
          onVerify={handleVerify}
          onVerifyAll={handleVerifyAll}
          onEdit={handleEdit}
          onRemove={handleRemoveBuyIn}
        />
        <RoomSectionBoundary key={`early-${snapshot.game.id}`} gameId={snapshot.game.id} name="Early cash-outs" onRetry={refreshGameSnapshot}>
          <EarlyCashOuts
            snapshot={snapshot}
            currentPlayerId={currentPlayer.id}
            isHost={isHost}
            onApprove={handleApproveEarlyCashOut}
            onCancel={handleCancelEarlyCashOut}
            onCorrect={handleCorrectEarlyCashOut}
            sectionHeadingId="early-review-heading"
            paymentReviewSecondary={pendingApprovalCount > 0}
          />
        </RoomSectionBoundary>
      </div>

      {!leftGame && !hasRequestedCashOut ? (
        <div
          data-focus-obstacle={reviewing ? undefined : "bottom"}
          className={reviewing
            ? "mt-5 rounded-xl border border-(--ante-border) bg-(--ante-surface) p-3"
            : "fixed inset-x-0 bottom-0 z-10 border-t border-(--ante-border) bg-(--ante-surface) py-[12px] pb-[calc(12px+env(safe-area-inset-bottom))] backdrop-blur"}
        >
          <div className={reviewing ? "flex w-full gap-2" : "mx-auto flex w-full max-w-3xl gap-2 px-[16px] sm:px-6"} role="group" aria-label="Your seat">
            <BuyInActions
              game={snapshot.game}
              players={snapshot.players}
              currentPlayerId={currentPlayer.id}
              isHost={isHost}
              hasBuyIn={snapshot.buyIns.some(
                (buyIn) => buyIn.player_id === currentPlayer.id,
              )}
              onBuyIn={handleBuyIn}
              onRebuy={handleRebuy}
              ledgerAction={ledgerAction}
              onLeave={handleLeave}
              leaving={leaving}
              left={false}
              quiet={reviewing}
              leaveAction={isHost ? (
                <HostLeaveButton
                  players={snapshot.players}
                  currentPlayerId={currentPlayer.id}
                  leaving={leaving}
                  onConfirm={handleLeave}
                />
              ) : snapshot.buyIns.some((buyIn) => buyIn.player_id === currentPlayer.id) ? (
                <EarlyCashOutButton
                  snapshot={snapshot}
                  currentPlayerId={currentPlayer.id}
                  leaving={leaving}
                  onRequest={handleRequestEarlyCashOut}
                  onLeaveWithoutCashOut={handleLeave}
                />
              ) : undefined}
            />
          </div>
        </div>
      ) : null}

      <div className="mt-7 space-y-8">
        <OutstandingAdvances
          snapshot={snapshot}
          isHost={isHost}
          onMarkRepaid={handleMarkAdvanceRepaid}
        />
        <PlayerList
          players={snapshot.players}
          snapshot={snapshot}
          currentPlayerId={currentPlayer.id}
          onHostPlayerSaved={handleHostPlayerSaved}
          addPlayerTrigger={addPlayerTrigger}
        />
        <RoomSectionBoundary key={`activity-${snapshot.game.id}`} gameId={snapshot.game.id} name="Activity" onRetry={refreshGameSnapshot}>
          <ActivityFeed
            snapshot={snapshot}
            isHost={isHost}
            requestEvidence={requestEvidence}
            onEdit={handleEdit}
            onRemoveBuyIn={handleRemoveBuyIn}
            onRemovePlayer={handleRemovePlayer}
          />
        </RoomSectionBoundary>
        <PwaInstallCard gameCode={snapshot.game.code} />
        {!leftGame ? <GameNotifications isHost={isHost} /> : null}
        {isHost ? <AcquisitionPrompt game={snapshot.game} /> : null}
      </div>

      {currentPlayer && leftGame ? (
        <div data-focus-obstacle="bottom" className="fixed inset-x-0 bottom-0 wrap-anywhere border-t border-(--ante-border) bg-(--ante-surface) p-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] text-center text-sm text-gray-500">
          {currentEarlyCashOut?.status === "locked"
            ? "You cashed out early. Your payment record is above."
            : `You left this game. Ask ${snapshot.game.host_name} to return your existing seat to the table.`}
        </div>
      ) : null}

    </main>
  );
}
