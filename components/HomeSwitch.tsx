"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import Button from "@/components/ui/Button";
import { getCurrentUser } from "@/lib/auth-client";
import { formatMoney } from "@/lib/format";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { normalizeRoomCode, ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { getUserGames } from "@/lib/stats";
import type { GameHistory } from "@/lib/types";
import { useResumableGames } from "@/lib/use-resumable-games";
import styles from "./public-paper.module.css";

const row = "flex min-h-[60px] w-full items-center justify-between gap-3 border-t border-(--ante-border) py-2 text-left wrap-anywhere";

function useLastGames() {
  const [games, setGames] = useState<GameHistory[]>([]);
  useEffect(() => {
    let active = true;
    void getCurrentUser()
      .then((user) => (user && !user.is_anonymous ? getUserGames(user.id, 5) : []))
      .then((history) => { if (active) setGames(history); })
      // The dashboard reports history errors; the home screen just leaves it out.
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  return games;
}

function netLabel(net: number) {
  return `${net > 0 ? "+" : net < 0 ? "−" : ""}${formatMoney(Math.abs(net))}`;
}

function JoinByCode() {
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length !== ROOM_CODE_LENGTH) return setError(true);
    navigateToFreshAppPage(`/game/${code}`);
  }

  return (
    <form onSubmit={join} noValidate>
      <label htmlFor="home-code" className="mb-2 block font-semibold">Join with a code</label>
      <div className="flex gap-2">
        <input id="home-code" value={code} placeholder="K7QF2M" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-invalid={error || undefined} aria-describedby={error ? "home-code-error" : undefined}
          onChange={(event) => { setCode(normalizeRoomCode(event.target.value)); setError(false); }}
          className="h-[52px] min-w-0 flex-1 rounded-[10px] border border-(--ante-field-border) bg-white px-3.5 text-base font-semibold tracking-widest uppercase" />
        <Button type="submit" variant="secondary" className="h-[52px]!">Join</Button>
      </div>
      {error ? <p id="home-code-error" role="alert" className="mt-1 text-sm text-red-700">Enter the six-character code.</p> : null}
    </form>
  );
}

/** First visits see the landing page. Anyone with a game to return to gets their games and the two actions. */
export default function HomeSwitch({ children }: { children: ReactNode }) {
  const unfinished = useResumableGames();
  const history = useLastGames();
  const open = new Set(unfinished.map((game) => game.code));
  const finished = history.filter((game) => !open.has(game.gameCode));
  if (!unfinished.length && !finished.length) return children;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-65px)] w-full max-w-md flex-col px-5">
      <h1 className="mt-5 mb-2 font-semibold">Last games</h1>
      {unfinished.length > 0 && (
        <section aria-label="Resume a saved game">
          {unfinished.map((game) => {
            const action = game.status === "settling" ? "Finish cash-outs" : "Resume game";
            return (
              <button key={game.code} type="button" className={row} aria-label={`${action} ${game.name}`}
                onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}>
                <span className="min-w-0">
                  <strong className="block text-lg font-semibold">{game.name}</strong>
                  <span className="block text-sm text-gray-600">{action}</span>
                </span>
              </button>
            );
          })}
        </section>
      )}
      {finished.map((game) => (
        <Link key={game.gameId} href={`/game/${game.gameCode}`} className={row}>
          <span className="min-w-0">
            <strong className="block text-lg font-semibold">{game.gameName}</strong>
            <span className="block text-sm text-gray-600">
              {game.date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, {game.playerCount} {game.playerCount === 1 ? "player" : "players"}
            </span>
          </span>
          <span className="font-semibold tabular-nums">{netLabel(game.netResult)}</span>
        </Link>
      ))}
      <div data-focus-obstacle="bottom" className="sticky bottom-0 mt-auto space-y-3 bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <JoinByCode />
        <Link href="/create" className={`${styles.primary} w-full`}>Host a game</Link>
      </div>
    </div>
  );
}
