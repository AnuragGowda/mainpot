"use client";

import { pastedSeatClaimPath } from "@/lib/seat-claim";
import Link from "next/link";
import Ace from "@/components/Ace";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import BrandHomeLink from "@/components/BrandHomeLink";
import Button from "@/components/ui/Button";
import { getCurrentUser } from "@/lib/auth-client";
import { formatMoney } from "@/lib/format";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { normalizeRoomCode, ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { getUserGames } from "@/lib/stats";
import type { GameHistory } from "@/lib/types";
import { useResumableGames, type ResumableGame } from "@/lib/use-resumable-games";

/** A game closes 48 hours after its count, so only newer ones can still be open. */
const MAY_STILL_BE_OPEN_MS = 3 * 24 * 60 * 60 * 1000;

function useAccount() {
  const [account, setAccount] = useState<{ signedIn: boolean; games: GameHistory[]; recent: string[] }>({ signedIn: false, games: [], recent: [] });
  useEffect(() => {
    let active = true;
    void getCurrentUser()
      .then(async (user) => {
        if (!user || user.is_anonymous) return;
        if (active) setAccount({ signedIn: true, games: [], recent: [] });
        const games = await getUserGames(user.id, 5);
        const recent = games.filter((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS).map((game) => game.gameCode);
        if (active) setAccount({ signedIn: true, games, recent });
      })
      // The dashboard reports history errors; the home screen just leaves it out.
      .catch(() => undefined);
    return () => { active = false; };
  }, []);
  return account;
}

function netLabel(net: number) {
  return `${net > 0 ? "+" : net < 0 ? "−" : ""}${formatMoney(Math.abs(net))}`;
}

function openDetail({ status, left }: ResumableGame) {
  return status === "ended" ? `Still open, ${left} ${left === 1 ? "payment" : "payments"} left` : "Still open";
}

function JoinByCode() {
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  // A pasted private seat link keeps its claim, not only its room code.
  const [claim, setClaim] = useState<string | null>(null);

  function join(event: FormEvent) {
    event.preventDefault();
    if (code.length !== ROOM_CODE_LENGTH) return setError(true);
    navigateToFreshAppPage((claim ?? `/game/${code}`) as `/${string}`);
  }

  return (
    <form onSubmit={join} noValidate>
      <label htmlFor="home-code" className="mb-2 block font-semibold">Join with a code</label>
      <div className="flex gap-2">
        <input id="home-code" value={code} placeholder="K7QF2M" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-invalid={error || undefined} aria-describedby={error ? "home-code-error" : undefined}
          onChange={(event) => {
            const path = pastedSeatClaimPath(event.target.value, window.location.origin);
            setClaim(path);
            setCode(normalizeRoomCode(path ?? event.target.value));
            setError(false);
          }}
          className="h-[52px] min-w-0 flex-1 rounded-[10px] border border-(--ante-field-border) bg-white px-3.5 text-base font-semibold tracking-widest uppercase" />
        <Button type="submit" variant="secondary" className="h-[52px]!">Join</Button>
      </div>
      {error ? <p id="home-code-error" role="alert" className="mt-1 text-sm text-red-700">Enter the six-character code.</p> : null}
    </form>
  );
}

/** First visits see the landing page. Anyone signed in or with a game to return to gets their games. */
export default function HomeSwitch({ children }: { children: ReactNode }) {
  const { signedIn, games: history, recent } = useAccount();
  const openGames = useResumableGames(recent);
  const open = new Set(openGames.map((game) => game.code));
  const finished = history.filter((game) => !open.has(game.gameCode));
  if (!signedIn && !openGames.length) return children;

  return (
    <div data-account-home className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-[20px]">
      <header className="flex min-h-[60px] items-center justify-between">
        <BrandHomeLink />
        <Link href={signedIn ? "/dashboard" : "/signin"} className="inline-flex min-h-11 items-center rounded-[10px] px-2 font-semibold text-gray-600">
          {signedIn ? "You" : "Sign in"}
        </Link>
      </header>
      <h1 className="sr-only">Your games</h1>
      {openGames.length ? (
        <div className="relative mt-2">
        {/* He peeks from behind a card; with no card there is no edge to stand behind. */}
        <div className="ace-peek right-[92px] bottom-full h-[62px] w-20"><Ace /></div>
        <section aria-label="Open games" className="space-y-2">
          {openGames.map((game) => (
            <div key={game.code} className="flex items-center justify-between gap-3 rounded-2xl bg-(--ante-soft) px-4 py-3.5 wrap-anywhere">
              <p className="min-w-0">
                <strong className="block text-lg font-semibold">{game.name}</strong>
                <span className="block text-sm text-gray-600">{openDetail(game)}</span>
              </p>
              <Button aria-label={`Open ${game.name}`} onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}>Open</Button>
            </div>
          ))}
        </section>
        </div>
      ) : null}
      {finished.length ? (
        <>
          <h2 className="mt-5 mb-2 font-semibold">Last games</h2>
          {finished.map((game) => (
            <Link key={game.gameId} href={`/game/${game.gameCode}`} className="flex min-h-[62px] items-center justify-between gap-3 border-t border-(--ante-border) py-2 wrap-anywhere">
              <span className="min-w-0">
                <strong className="block text-lg font-semibold">{game.gameName}</strong>
                <span className="block text-sm text-gray-600">
                  {game.date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}, {game.playerCount} {game.playerCount === 1 ? "player" : "players"}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{netLabel(game.netResult)}</span>
            </Link>
          ))}
        </>
      ) : null}
      <div data-focus-obstacle="bottom" className="sticky bottom-0 mt-auto space-y-3 bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <JoinByCode />
        <Link href="/create" className="app-primary-action flex min-h-[54px] items-center justify-center rounded-xl font-semibold">Host a game</Link>
      </div>
    </div>
  );
}
