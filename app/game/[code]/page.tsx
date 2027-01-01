"use client";

import { claimHostManagedSeat, clearSeatClaimFragment, seatClaimFromFragment } from "@/lib/seat-claim";

import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import Button from "@/components/ui/Button";
import ScrollList from "@/components/ScrollList";
import ConfirmButton from "@/components/GameRoom/ConfirmButton";
import PageHeader from "@/components/PageHeader";
import AceRoom from "@/components/AceRoom";
import { SyncNotice } from "@/components/SyncNotice";
import PlainScreen from "@/components/PlainScreen";
import { backToOrigin } from "@/lib/came-from";
import publicStyles from "@/components/public-paper.module.css";
import AceWait from "@/components/AceWait";
import DesktopTop from "@/components/GameRoom/DesktopTop";
import { useToast } from "@/components/ui/Toast";
import PlayerList from "@/components/GameRoom/PlayerList";
import RequestDeck, { isLeaving, requestKey, type RoomRequest } from "@/components/GameRoom/RequestDeck";
import LeftPayment from "@/components/GameRoom/LeftPayment";
import NobodyYet from "@/components/GameRoom/NobodyYet";
import GameLogPanel from "@/components/GameRoom/GameLog";
import InviteSheet from "@/components/GameRoom/InviteSheet";
import RebuySheet from "@/components/GameRoom/RebuySheet";
import JoinPrompt from "@/components/GameRoom/JoinPrompt";
import WaitingForHost from "@/components/GameRoom/WaitingForHost";
import { CashOutSheet, PlayerSheet } from "@/components/GameRoom/HostPlayerControls";
import LeaveSheet from "@/components/GameRoom/LeaveSheet";
import { useUndo } from "@/components/GameRoom/use-undo";
import RoomSectionBoundary from "@/components/GameRoom/RoomSectionBoundary";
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
import { chipsInPlay, playerVerifiedInvested } from "@/lib/game";
import { useWideScreen } from "@/lib/use-wide-screen";
import { usePlayerIdentity } from "@/lib/use-player-identity";
import { resolveCurrentPlayer } from "@/lib/player-identity";
import { useSettlementPaymentStatus } from "@/lib/use-settlement-payment-status";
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
    <main tabIndex={-1} id="main-content" className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-5">
      <PageHeader back="/" backLabel="Back" onBack={backToOrigin} />
      <div className="flex flex-1 items-center justify-center"><AceWait label="Loading game" /></div>
    </main>
  );
}

function NotFoundScreen() {
  return (
    <PlainScreen title="Game not found" pose="around" actions={<Link href="/join" className={publicStyles.primary}>Join a game</Link>}>
      <p>Check the code, or ask the host for a new link.</p>
    </PlainScreen>
  );
}

function ClosedRoomScreen({ game, onRetry }: { game: Game; onRetry: () => void }) {
  const localMode = usingLocalStorage();
  return (
    <PlainScreen title="This table is closed" pose="sleep" actions={<>
      {!localMode ? (
        <Link href={`/signin?next=${encodeURIComponent(`/game/${game.code}`)}`} className={publicStyles.primary}>Sign in</Link>
      ) : null}
      {/* The way back for a seated guest whose sign-in check failed on poor signal. */}
      <button type="button" className={localMode ? publicStyles.primary : publicStyles.secondary} onClick={onRetry}>Try again</button>
    </>}>
      <p>{game.name} has ended.{localMode ? null : " Sign in if you played with an account."}</p>
    </PlainScreen>
  );
}

function GameLoadErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <PlainScreen title="Couldn’t load this game" pose="worry" actions={<>
      <button type="button" className={publicStyles.primary} onClick={onRetry}>Try again</button>
      <button type="button" className={publicStyles.secondary} onClick={() => navigateToFreshAppPage("/create")}>Back to game setup</button>
    </>}>
      {message ? <p>{message}</p> : null}
      <p className="mt-2">Check your connection, then try again.</p>
    </PlainScreen>
  );
}

type RoomSheet = "invite" | "log" | "leave" | "buy-in" | "rebuy" | { manage: string } | { cashOut: string } | { fix: string } | { correct: EarlyCashOut } | { change: EarlyCashOut };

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
    <div className="mx-auto w-full max-w-xl shrink-0 px-5 py-1">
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
  /** Requests answered here that are not sent yet, so their cards stay gone. */
  const [held, setHeld] = useState<ReadonlySet<string>>(new Set());
  const yesRefused = useRef(false);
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
        const game = await withTimeout(openGame(code), "The game took too long to load.");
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
        const gameSnapshot = await withTimeout(getGameSnapshot(game.id), "The game took too long to load.");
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
              : "";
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
  const requests = isHost ? snapshot?.buyIns.filter((entry) => !entry.verified && !held.has(entry.id)) ?? [] : [];
  // After the buy-ins, which have to be answered before anyone can be counted out.
  const leavers = isHost ? snapshot?.earlyCashOuts.filter((item) => item.status === "requested" && !held.has(requestKey(item))) ?? [] : [];
  const leftPayments = useSettlementPaymentStatus(snapshot?.game.id ?? "",
    phase === "active" && Boolean(snapshot?.earlyCashOuts.some((item) => item.status === "locked")));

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
    // Offline before the tap, so nothing can have been sent.
    const offline = !navigator.onLine;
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
      toast(offline ? "No signal. Nothing was added." : err instanceof Error ? err.message : "Failed to add the buy-in.", "error");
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

  /** The host counts the chips and says yes in one step. */
  async function handleCashOut(player: Player, chips: number) {
    if (!snapshot) return;
    // A held answer is still waiting in the ledger until it is sent.
    await flushUndo();
    // Read afresh: this screen may not have their own request yet.
    const theirs = (await getGameSnapshot(snapshot.game.id)).earlyCashOuts
      .some((item) => item.player_id === player.id && item.status === "requested");
    await requestEarlyCashOut(snapshot.game.id, player.id, chips);
    const latest = await getGameSnapshot(snapshot.game.id);
    setSnapshot(latest);
    const request = latest.earlyCashOuts.find((item) => item.player_id === player.id && item.status === "requested");
    // Reviewed against what the host's sheet showed, not the fresh read.
    // Undo takes back the request made here, but not one the player sent.
    if (request) sayYesToLeaving(request, getEarlyCashOutReview(snapshot, request),
      theirs ? undefined : () => handleCancelEarlyCashOut(request).finally(() => showRequest(requestKey(request))));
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
    return current;
  }

  const holdRequest = (key: string) => setHeld((current) => new Set(current).add(key));
  const showRequest = (key: string) => setHeld((current) => new Set([...current].filter((item) => item !== key)));

  /** A confirmed leave cannot be taken back, so it is sent only once Undo has passed. */
  function sayYesToLeaving(request: EarlyCashOut, reviewed: ReturnType<typeof getEarlyCashOutReview>, takeBack?: () => Promise<void>) {
    const name = snapshot?.players.find((player) => player.id === request.player_id)?.name ?? "A player";
    const key = requestKey(request);
    holdRequest(key);
    offerUndo({
      message: `${name} left with ${formatMoney(request.cash_out_amount)}`,
      undo: takeBack ?? (() => showRequest(key)),
      // One call, so it gets out even as the app closes. The server refuses it if anything has changed.
      commit: async () => {
        try {
          await approveEarlyCashOut(request.id, {
            updatedAt: request.updated_at,
            cashOutAmount: request.cash_out_amount,
            bankPlayerId: reviewed.hostId!,
            verifiedBuyInAmount: reviewed.buyInAmount,
            net: reviewed.net,
          });
          await quietRefresh();
        } catch (err) {
          yesRefused.current = true;
          showRequest(key);
          toast(err instanceof Error ? err.message : "Could not approve the early cash-out.", "error");
          await quietRefresh();
        }
      },
    });
  }

  /** Throws to the sheet, which shows why beside the number. */
  async function handleCorrectEarlyCashOut(request: EarlyCashOut, amount: number) {
    const current = await readPendingEarlyCashOut(request);
    await requestEarlyCashOut(current.game_id, current.player_id, amount);
    await quietRefresh();
  }

  async function handleCancelEarlyCashOut(request: EarlyCashOut) {
    try {
      await cancelEarlyCashOut(request.id);
      await quietRefresh();
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not cancel the early cash-out.", "error");
    }
  }

  /** Sent at once, so the player is not left waiting on this phone. Undo makes it a request again. */
  async function handleApprove(request: RoomRequest) {
    if (isLeaving(request)) return sayYesToLeaving(request, getEarlyCashOutReview(snapshot!, request));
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
  function handleDecline(request: RoomRequest) {
    const name = snapshot?.players.find((player) => player.id === request.player_id)?.name ?? "A player";
    const key = requestKey(request);
    holdRequest(key);
    offerUndo({
      message: `Said no to ${name}`,
      undo: () => showRequest(key),
      commit: async () => {
        try {
          if (isLeaving(request)) await cancelEarlyCashOut(request.id);
          else await removeBuyIn(request.id);
          await quietRefresh();
        } catch (err) {
          showRequest(key);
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
      yesRefused.current = false;
      await flushUndo();
      if (yesRefused.current) return;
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

  if (loadError !== null) {
    return <GameLoadErrorScreen message={loadError} onRetry={retryRoom} />;
  }

  if (!snapshot) {
    return <LoadingScreen />;
  }

  // `guest` is known only once a session was seen, so a failed check on poor signal is not an ended one.
  if (!usingLocalStorage() && (syncStatus === "signed-out" || (resolved && !userId && guest !== undefined))) {
    return <SessionEnded code={snapshot.game.code} guest={guest === true} over={snapshot.game.status !== "active"} onRejoin={retryRoom} />;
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

  const notice = <SyncStatusNotice status={syncStatus} onRetry={handleRetrySync} />;

  if (snapshot.game.status !== "active") {
    return (
      <SyncNotice value={notice}>
        {/* Phones see the screen alone; a wide window puts the logo and You over it. */}
        <div className="contents lg:flex lg:h-[calc(100dvh-var(--safe-area-top))] lg:flex-col lg:[&>main]:min-h-0 lg:[&>main]:flex-1 lg:[&>main]:pt-4">
          {wide ? <DesktopTop userId={userId} /> : null}
          {snapshot.game.status === "ended"
            ? <FinishedScreen key={snapshot.game.id} snapshot={snapshot} />
            : <SettlementScreen snapshot={snapshot} onRefresh={refreshGameSnapshot} />}
        </div>
      </SyncNotice>
    );
  }

  const { game, players, buyIns } = snapshot;
  const localMode = usingLocalStorage();
  const myRequests = isHost ? [] : buyIns.filter((entry) => entry.player_id === currentPlayer.id && !entry.verified);
  const hasBuyIn = buyIns.some((entry) => entry.player_id === currentPlayer.id);
  const canPlay = !leftGame && !hasRequestedCashOut;
  const myLeft = currentEarlyCashOut?.status === "locked" ? currentEarlyCashOut : null;
  const correcting = typeof sheet === "object" && sheet && "correct" in sheet ? sheet.correct : undefined;
  const changing = typeof sheet === "object" && sheet && "change" in sheet ? sheet.change : undefined;
  const fixing = typeof sheet === "object" && sheet && "fix" in sheet ? sheet.fix : undefined;
  const pickedId = typeof sheet === "object" && sheet
    ? "manage" in sheet ? sheet.manage : "cashOut" in sheet ? sheet.cashOut : correcting?.player_id
    : undefined;
  const picked = players.find((player) => player.id === pickedId);
  const log = (inline: boolean, playerId?: string) => (
    <RoomSectionBoundary key={`log-${game.id}`} gameId={game.id} name="Activity" onRetry={refreshGameSnapshot}>
      <GameLogPanel inline={inline} playerId={playerId} snapshot={snapshot} declinedEventIds={declinedEventIds} open={playerId ? true : sheet === "log"} onOpen={() => setSheet("log")}
        isHost={isHost} onEdit={handleEdit} onRemove={handleRemoveBuyIn} onRestored={quietRefresh} onClose={closeSheet} />
    </RoomSectionBoundary>
  );
  const deck = requests.length || leavers.length ? (
    <RequestDeck snapshot={snapshot} requests={[...requests, ...leavers]} onApprove={handleApprove} onDecline={handleDecline} onEdit={handleEdit}
      onEditLeaving={(request) => setSheet({ correct: request })} />
  ) : null;
  const endGameClass = "h-[54px] w-full border border-(--ante-field-border) bg-white!";
  // Nobody else yet, so inviting is the one thing to do.
  const alone = players.length === 1;
  const nobodyYet = isHost && alone && !deck;
  // The amount comes first for a screen reader, and its label is drawn over it.
  const figure = "flex flex-col-reverse items-start text-gray-600";
  const figureLabel = "text-sm first-letter:uppercase lg:text-base";
  const bigMoney = "text-[min(2.125rem,11vw)] leading-[1.15] font-semibold tracking-tight text-gray-950 tabular-nums lg:text-6xl lg:leading-tight";

  // A small table leaves a tall phone mostly empty. It sits under the rows, so none moves.
  const roomy = !wide && !nobodyYet && players.length <= 4;
  // On a wide window these go under the button, so what arrives late does not move it.
  const extras = (
    <>
      {myRequests.length ? (
        <p role="status" className="mt-2 rounded-xl bg-(--ante-soft) px-4 py-3 font-medium">
          Waiting for {game.host_name} to approve {formatMoney(myRequests.reduce((sum, entry) => sum + entry.amount, 0))}
        </p>
      ) : null}

      {leftGame || alone ? null : <GameNotifications isHost={isHost} />}
      <PwaInstallCard gameCode={game.code}
        blocked={buyIns.some((entry) => !entry.verified) || snapshot.earlyCashOuts.some((item) => item.status === "requested")} />
    </>
  );

  if (waitingForHost) {
    return (
      <>
        {/* Over the empty foot of the screen, so the middle of it does not move. */}
        <div className="fixed inset-x-0 bottom-[env(safe-area-inset-bottom)]">{notice}</div>
        <WaitingForHost hostName={game.host_name} amount={game.buy_in_amount} pending={myRequests.length > 0}
          onCancel={() => handleCancelRequest(myRequests)} onAskAgain={handleAskAgain} onNotNow={stopAsking} />
      </>
    );
  }

  return (
    <main id="main-content" tabIndex={-1} className="mx-auto flex h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col focus:outline-none lg:max-w-[1120px]">
      {wide ? <DesktopTop userId={userId} /> : null}
      <div className="flex min-h-0 flex-1 gap-10 lg:gap-16 lg:pt-4">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Capped, so a long name at large text cannot push the list and buttons off screen. */}
          <header className="max-h-[34dvh] shrink-0 overflow-y-auto px-[20px] pt-2 pb-2.5">
            <div className="flex min-h-11 flex-wrap items-center justify-end gap-x-3">
              {/* Where the arrow sits on the result page. */}
              <Link href="/" aria-label="Back" onClick={backToOrigin} className="-mr-1 -ml-3 inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-gray-600">
                <ChevronLeft aria-hidden className="size-6" />
              </Link>
              <h1 id="active-table-heading" tabIndex={-1} className="line-clamp-2 min-w-0 flex-[1_1_5em] font-semibold wrap-anywhere text-gray-600">{game.name}</h1>
              {isHost ? (
                nobodyYet ? null : (
                  <Button variant="secondary" aria-haspopup="dialog" onClick={() => setSheet("invite")}>
                    {localMode ? "On this device" : "Invite"}
                  </Button>
                )
              ) : canPlay ? (
                <Button variant="secondary" className="text-red-700!" aria-haspopup="dialog" onClick={() => setSheet("leave")}>Leave</Button>
              ) : null}
            </div>
            <p className={`mt-2.5 ${figure}`}>
              <strong className={bigMoney}>{formatMoney(isHost ? chipsInPlay(snapshot) : playerVerifiedInvested(snapshot, currentPlayer.id))}</strong>{" "}
              <span className={figureLabel}>{isHost ? "in play" : "you put in"}</span>
            </p>
            {isHost ? null : <p className="wrap-anywhere text-gray-600">{game.host_name} is hosting, {formatMoney(chipsInPlay(snapshot))} in play</p>}
            {localMode && isHost ? <p className="text-sm text-gray-600 lg:text-base">Saved on this device. Live sync is off.</p> : null}
          </header>

          <ScrollList data-room-scroll className={`relative min-h-0 flex-1 px-[20px] lg:pb-4 ${wide ? "" : "[container-type:size] [--under:3rem]"} ${nobodyYet || roomy ? "flex flex-col" : ""} ${nobodyYet ? "" : "lg:flex-[0_1_auto]"}`}>
            {shortcutMissing && (
              <p role="status" className="mb-3 text-sm text-gray-700">
                This browser couldn’t save a shortcut. Bookmark this page to reopen the table here.
              </p>
            )}
            <div ref={pendingRequestStatus} role="status" />

            <PlayerList
              snapshot={snapshot}
              currentPlayerId={currentPlayer.id}
              isHost={isHost}
              adding={adding}
              onAdd={handleQuickAdd}
              onManage={(player) => setSheet({ manage: player.id })}
              onCashOut={(player) => setSheet({ cashOut: player.id })}
              onSaved={handleHostPlayerSaved}
              paymentStatus={leftPayments}
            />

            {/* Follows the last row, and stays at an edge of the list once that row is out of view, where the list has room for it and a row. */}
            {wide ? null : (
              <div className="top-0 bottom-0 z-10 mt-3 bg-(--ante-canvas) [@container(min-height:8.5rem)]:sticky">{log(false)}</div>
            )}

            {nobodyYet ? (
              <NobodyYet action={localMode ? "Add player" : "Invite friends"} onAction={() => setSheet("invite")} />
            ) : null}

            {wide ? null : <div className="not-empty:pb-4">{extras}</div>}
            {roomy ? <AceRoom /> : null}
          </ScrollList>

          {/* On a wide window the button follows the list, so the notice goes under it and does not move it. */}
          <div className="lg:order-last">{notice}</div>
          <div className="max-h-[60dvh] shrink-0 overflow-y-auto overscroll-contain px-[20px] pt-1 pb-[calc(0.875rem+env(safe-area-inset-bottom))] lg:flex lg:flex-col-reverse">
            <div role="status">
              {undoable ? (
                <div className="mb-2 flex min-h-[50px] lg:mt-2 items-center justify-between gap-3 rounded-xl bg-gray-950 pr-1.5 pl-4 text-white">
                  <span className="min-w-0 wrap-anywhere">{undoable.message}</span>
                  <button type="button" onClick={() => void undo()} className="min-h-11 shrink-0 rounded-lg px-3 font-bold focus-visible:outline-2 focus-visible:outline-white">Undo</button>
                </div>
              ) : null}
            </div>
            {wide ? null : deck}
            {leftGame ? (
              <div className="flex flex-wrap items-center justify-between gap-x-3 rounded-xl bg-(--ante-soft) px-4 py-2 wrap-anywhere">
                <p className="py-2 font-medium">{myLeft ? `You left with ${formatMoney(myLeft.cash_out_amount)}` : `You left. ${game.host_name} can add you back.`}</p>
                {myLeft ? <LeftPayment earlyCashOut={myLeft} players={players} currentPlayerId={currentPlayer.id} isHost={false} status={leftPayments} /> : null}
              </div>
            ) : hasRequestedCashOut && !isHost ? (
              // One box, so the wide window's reversed footer keeps the line over its button.
              <div>
                <p id="early-cash-out-waiting" role="status" tabIndex={-1} className="rounded-xl bg-(--ante-soft) px-4 py-3 font-medium wrap-anywhere focus-visible:outline-2">
                  Waiting for {game.host_name} to check your chips.
                </p>
                <Button variant="secondary" fullWidth className="mt-2 h-[54px]!" aria-haspopup="dialog" onClick={() => setSheet({ change: currentEarlyCashOut! })}>
                  Change or cancel
                </Button>
              </div>
            ) : isHost ? (
              requests.length ? (
                <Button variant="secondary" className={`mt-2 ${endGameClass}`} onClick={() => toast(answerFirst(requests.length), "error")}>End game</Button>
              ) : (
                <ConfirmButton
                  variant="secondary"
                  className={`mt-2 ${endGameClass}`}
                  confirmVariant="primary"
                  confirmationTitle="End the game?"
                  confirmationDescription="No more buy-ins. Time to count chips."
                  confirmLabel="Count chips"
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
          {wide ? <div className="shrink-0 px-[20px]">{extras}</div> : null}
        </div>
        {wide ? (
          <aside className="min-h-0 min-w-0 flex-1 overflow-y-auto px-5 pt-1 pb-6">
            {deck ? <div className="mb-6">{deck}</div> : null}
            {log(true)}
          </aside>
        ) : null}
      </div>

      {fixing ? log(false, fixing) : null}
      {sheet === "invite" ? (
        <InviteSheet game={game} isHost={isHost} isLocalMode={localMode} adding={isHost && !leftGame ? { snapshot, onSaved: handleHostPlayerSaved } : undefined} onClose={closeSheet} />
      ) : null}
      {picked && isHost && typeof sheet === "object" && sheet ? (
        "cashOut" in sheet ? (
          <CashOutSheet key={picked.id} snapshot={{ ...snapshot, buyIns: buyIns.filter((entry) => !held.has(entry.id)) }} player={picked} onCashOut={handleCashOut} onClose={closeSheet} />
        ) : correcting ? (
          <CashOutSheet key={correcting.id} snapshot={snapshot} player={picked} request={correcting}
            onCashOut={(_, chips) => handleCorrectEarlyCashOut(correcting, chips)} onClose={closeSheet} />
        ) : (
          <PlayerSheet key={picked.id} snapshot={snapshot} player={picked} currentPlayerId={currentPlayer.id} paymentStatus={leftPayments}
            onCashOut={() => setSheet({ cashOut: picked.id })} onFix={() => setSheet({ fix: picked.id })} onMakeHost={handleMakeHost}
            onSaved={handleHostPlayerSaved} onRemovePlayer={handleRemovePlayer} onMarkRepaid={handleMarkAdvanceRepaid} onClose={closeSheet} />
        )
      ) : null}
      {(sheet === "leave" || changing) && !isHost && !leftGame ? (
        <LeaveSheet snapshot={snapshot} playerId={currentPlayer.id} request={changing} leaving={leaving}
          onRequest={changing
            ? (chips) => handleCorrectEarlyCashOut(changing, chips).then(() => true, (err: Error) => { toast(err.message, "error"); return false; })
            : handleRequestEarlyCashOut}
          onStay={handleCancelEarlyCashOut} onLeave={handleLeave} onClose={closeSheet} />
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
