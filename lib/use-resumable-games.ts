"use client";

import { useEffect, useState } from "react";
import { keep, keepFor, recall } from "./account-memory";
import { getCurrentUser, getCurrentUserId } from "./auth-client";
import { withTimeout } from "./request-timeout";
import { getUnfinishedGames, getUserGames } from "./stats";
import { getGame, getGameSnapshot } from "./data";
import { gameOpenState } from "./game-open";
import { getSettlementPaymentStatuses } from "./payments";
import { ACTIVE_GAMES_CHANGED, clearActiveGame, getActiveGames, getSessionId } from "./session";
import type { GameStatus } from "./types";

export interface ResumableGame {
  id: string;
  code: string;
  /** This person is the host now, not one who handed it on. */
  hosted: boolean;
  /** Who is signed in could not be read, so `hosted` is a guess. */
  unsure?: boolean;
  name: string;
  status: GameStatus;
  createdAt: string;
  /** Unmarked payments of a finished game that is still open. */
  left: number;
}

/** A game closes 48 hours after its count, so only newer ones can still be open. */
export const MAY_STILL_BE_OPEN_MS = 3 * 24 * 60 * 60 * 1000;

/** Games finished with, for the You page. One still being paid is on Home instead. */
export async function getPastGames(userId: string) {
  const games = await getUserGames(userId, 1000);
  const open = await Promise.all(games.map((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS
    && readOpenGame(game.gameCode).then(Boolean).catch(() => false)));
  return games.filter((_, index) => !open[index]);
}

async function readOpenGame(code: string): Promise<ResumableGame | null> {
  const game = await withTimeout(getGame(code), "Could not refresh this saved table.", 10_000);
  if (!game) return null;
  // Not knowing who is signed in must not hide the game.
  const me = game.host_user_id
    ? await withTimeout(getCurrentUserId(), "Could not refresh this saved table.", 10_000).catch(() => null)
    : null;
  const hosted = game.host_user_id ? game.host_user_id === me : game.host_session_id === getSessionId();
  const table = { id: game.id, code: game.code, name: game.name, createdAt: game.created_at, hosted, unsure: Boolean(game.host_user_id) && !me };
  if (game.status !== "ended") return { ...table, status: game.status, left: 0 };
  const [snapshot, statuses] = await withTimeout(
    Promise.all([getGameSnapshot(game.id), getSettlementPaymentStatuses(game.id)]),
    "Could not refresh this saved table.", 10_000,
  );
  const state = gameOpenState(snapshot, new Set(statuses.filter((item) => item.settled).map((item) => item.key)));
  return state.open ? { ...table, status: "ended", left: state.left } : null;
}

/** The unfinished games of a signed-in account, which this device may never have saved. */
async function accountCodes() {
  const user = await getCurrentUser();
  if (!user || user.is_anonymous) return null;
  keepFor(user.id);
  const codes = (await getUnfinishedGames(user.id)).map((game) => game.code);
  keep("held", codes);
  return { userId: user.id, codes };
}

/** Reads the device's saved tables and `extra`, forgetting those that are over. */
async function readOpenGames(extra: readonly string[]) {
  const codes = [...new Set([...getActiveGames(), ...extra])];
  const results = await Promise.all(codes.map(async (code) => {
    try {
      const game = await readOpenGame(code);
      if (!game) clearActiveGame(code);
      return game;
    } catch {
      // An unavailable table must not prevent other tables being resumed.
      return null;
    }
  }));
  return results.filter((game): game is ResumableGame => game !== null);
}

const newestHosted = (games: ResumableGame[]) =>
  games.filter((game) => game.hosted).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

export const rememberedHostedGames = () => newestHosted(recall<ResumableGame[]>("open") ?? []);

/** The open games this person hosts, newest first, looked up afresh. */
export async function findHostedGames() {
  const account = await accountCodes().catch(() => null);
  // A finished game with payments left is not among the unfinished ones.
  const finished = account ? await getUserGames(account.userId, 5).catch(() => []) : [];
  const open = await readOpenGames([...account?.codes ?? [], ...finished
    .filter((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS).map((game) => game.gameCode)]);
  keep("open", open);
  return newestHosted(open);
}

/**
 * Games still open: being played, being counted, or recently finished with
 * unmarked payments. Looks at the tables saved on this device, the account's
 * unfinished ones and `recent`. `read` turns true once all of those have been looked at.
 */
export function useResumableGames(recent: readonly string[] = []) {
  const [games, setGames] = useState(() => recall<ResumableGame[]>("open") ?? []);
  const [held, setHeld] = useState(() => recall<string[]>("held") ?? []);
  useEffect(() => keep("open", games), [games, held]);
  const [asked, setAsked] = useState(false);
  const [readFor, setReadFor] = useState<string | null>(null);
  // An account's tables are open even on a phone that never saved them.
  useEffect(() => {
    let active = true;
    void accountCodes()
      .then((account) => {
        if (!active) return;
        if (account) setHeld(account.codes);
        setAsked(true);
      })
      // The saved tables still show.
      .catch(() => { if (active) setAsked(true); });
    return () => { active = false; };
  }, []);
  const extra = [...new Set([...held, ...recent])].join(",");
  useEffect(() => {
    let disposed = false;
    let revision = 0;
    async function refresh() {
      const currentRevision = ++revision;
      const open = await readOpenGames(extra ? extra.split(",") : []);
      if (disposed || currentRevision !== revision) return;
      // A weak signal must not turn your own game into someone else's.
      setGames((before) => open.map((game) => game.unsure ? { ...game, hosted: before.some((old) => old.id === game.id && old.hosted) } : game));
      setReadFor(extra);
    }
    const onReturn = () => { if (document.visibilityState === "visible") void refresh(); };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === "ante_active_game" || event.key === "ante_active_games") void refresh();
    };
    void refresh();
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("storage", onStorage);
    window.addEventListener(ACTIVE_GAMES_CHANGED, onReturn);
    const interval = window.setInterval(onReturn, 15_000);
    return () => {
      disposed = true;
      ++revision;
      window.clearInterval(interval);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(ACTIVE_GAMES_CHANGED, onReturn);
    };
  }, [extra]);
  return { games, read: asked && readFor === extra };
}
