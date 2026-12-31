"use client";

import { useEffect, useState } from "react";
import { keep, keepFor, recall } from "./account-memory";
import { getCurrentUser } from "./auth-client";
import { withTimeout } from "./request-timeout";
import { getUnfinishedGames, getUserGames } from "./stats";
import { getGame, getGameSnapshot } from "./data";
import { gameOpenState } from "./game-open";
import { getSettlementPaymentStatuses } from "./payments";
import { ACTIVE_GAMES_CHANGED, clearActiveGame, getActiveGames } from "./session";
import type { GameStatus } from "./types";

export interface ResumableGame {
  code: string;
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
  const table = { code: game.code, name: game.name, createdAt: game.created_at };
  if (game.status !== "ended") return { ...table, status: game.status, left: 0 };
  const [snapshot, statuses] = await withTimeout(
    Promise.all([getGameSnapshot(game.id), getSettlementPaymentStatuses(game.id)]),
    "Could not refresh this saved table.", 10_000,
  );
  const state = gameOpenState(snapshot, new Set(statuses.filter((item) => item.settled).map((item) => item.key)));
  return state.open ? { ...table, status: "ended", left: state.left } : null;
}

/**
 * Games still open: being played, being counted, or recently finished with
 * unmarked payments. Looks at the tables saved on this device, the account's
 * unfinished ones and `recent`.
 */
export function useResumableGames(recent: readonly string[] = []): ResumableGame[] {
  const [games, setGames] = useState(() => recall<ResumableGame[]>("open") ?? []);
  const [held, setHeld] = useState(() => recall<string[]>("held") ?? []);
  useEffect(() => keep("open", games), [games, held]);
  // An account's tables are open even on a phone that never saved them.
  useEffect(() => {
    let active = true;
    void getCurrentUser()
      .then(async (user) => {
        if (!user || user.is_anonymous) return;
        keepFor(user.id);
        const codes = (await getUnfinishedGames(user.id)).map((game) => game.code);
        keep("held", codes);
        if (active) setHeld(codes);
      })
      // The saved tables still show.
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  const extra = [...new Set([...held, ...recent])].join(",");
  useEffect(() => {
    let disposed = false;
    let revision = 0;
    async function refresh() {
      const currentRevision = ++revision;
      const codes = [...new Set([...getActiveGames(), ...(extra ? extra.split(",") : [])])];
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
      if (!disposed && currentRevision === revision) {
        setGames(results.filter((game): game is ResumableGame => game !== null));
      }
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
  return games;
}
