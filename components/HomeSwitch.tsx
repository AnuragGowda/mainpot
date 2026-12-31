"use client";

import { pastedSeatClaimPath } from "@/lib/seat-claim";
import Link from "next/link";
import AcePeek from "@/components/AcePeek";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import BrandHomeLink from "@/components/BrandHomeLink";
import Button from "@/components/ui/Button";
import { forgetAccount, keep, keepFor, recall } from "@/lib/account-memory";
import { getCurrentUser } from "@/lib/auth-client";
import { formatMoney } from "@/lib/format";
import { navigateToFreshAppPage } from "@/lib/navigation";
import { normalizeRoomCode, readRoomCodeEntry, ROOM_CODE_LENGTH } from "@/lib/roomcode";
import { getUserGames } from "@/lib/stats";
import { useScreenRoom } from "@/lib/use-screen-room";
import type { GameHistory } from "@/lib/types";
import { MAY_STILL_BE_OPEN_MS, useResumableGames, type ResumableGame } from "@/lib/use-resumable-games";

function recentCodes(games: GameHistory[]) {
  return games.filter((game) => Date.now() - game.date.getTime() < MAY_STILL_BE_OPEN_MS).map((game) => game.gameCode);
}

/** `account` starts from the server's answer, so nobody signed in is shown the landing page. */
function useAccount(account: boolean) {
  const [state, setState] = useState(() => {
    const games = recall<GameHistory[]>("home") ?? [];
    return { signedIn: account, games, recent: recentCodes(games) };
  });
  useEffect(() => {
    if (!account) return;
    let active = true;
    void getCurrentUser()
      .then(async (user) => {
        // The session has gone since the server saw it.
        if (!user || user.is_anonymous) {
          forgetAccount();
          if (active) setState({ signedIn: false, games: [], recent: [] });
          return;
        }
        keepFor(user.id);
        const games = await getUserGames(user.id, 5);
        keep("home", games);
        if (active) setState({ signedIn: true, games, recent: recentCodes(games) });
      })
      // The You page reports history errors; the home screen just leaves it out.
      .catch(() => undefined);
    return () => { active = false; };
  }, [account]);
  return state;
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
      <div className="flex items-end justify-between gap-2">
        <label htmlFor="home-code" className="mb-2 min-w-0 font-semibold">Join with a code</label>
        {/* His cut edge is the Join button's top edge. */}
        <AcePeek spot="bottom" className="ace-stays" />
      </div>
      <div className="flex gap-2">
        <input id="home-code" value={code} placeholder="K7QF2M" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          aria-invalid={error || undefined} aria-describedby={error ? "home-code-error" : undefined}
          onChange={(event) => {
            const path = pastedSeatClaimPath(event.target.value, window.location.origin);
            setClaim(path);
            // A shared message ends in its link, which is all that is read.
            const entry = /https?:\/\/\S+$/i.exec(event.target.value.trim())?.[0] ?? event.target.value;
            setCode(path ? normalizeRoomCode(path) : readRoomCodeEntry(entry) ?? "");
            setError(false);
          }}
          className="h-[52px] min-w-0 flex-1 rounded-[10px] border border-(--ante-field-border) bg-white px-3.5 text-base font-semibold tracking-widest uppercase" />
        <Button type="submit" variant="secondary" className="h-[52px]! min-w-[72px]">Join</Button>
      </div>
      {error ? <p id="home-code-error" role="alert" className="mt-1 text-sm text-red-700">Enter the six-character code.</p> : null}
    </form>
  );
}

/** First visits see the landing page. Anyone signed in or with a game to return to gets their games. */
export default function HomeSwitch({ account, children }: { account: boolean; children: ReactNode }) {
  const { signedIn, games: history, recent } = useAccount(account);
  const openGames = useResumableGames(recent);
  // The join block stays at the bottom only where the list still shows above it.
  const [joinBlock, pinJoin] = useScreenRoom(16, true);
  const open = new Set(openGames.map((game) => game.code));
  const finished = history.filter((game) => !open.has(game.gameCode));
  if (!signedIn && !openGames.length) return children;

  return (
    <div data-account-home className="mx-auto flex min-h-[calc(100dvh-var(--safe-area-top))] w-full max-w-md flex-col px-[20px]">
      <header className="flex min-h-[60px] flex-wrap items-center justify-between">
        <BrandHomeLink />
        <Link href={signedIn ? "/dashboard" : "/signin"} className="inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-[10px] px-2 font-semibold text-gray-600">
          {signedIn ? "You" : "Sign in"}
        </Link>
      </header>
      <h1 className="sr-only">Your games</h1>
      {openGames.length ? (
        <section aria-label="Open games" className="mt-2 space-y-2">
          {openGames.map((game) => (
            <div key={game.code} className="flex items-center justify-between gap-3 rounded-2xl bg-(--ante-soft) px-4 py-3.5 wrap-anywhere">
              <p className="min-w-0 flex-1">
                <strong className="block text-lg font-semibold">{game.name}</strong>
                <span className="block text-sm text-gray-600">{openDetail(game)}</span>
              </p>
              <Button className="shrink-0 whitespace-nowrap" aria-label={`Open ${game.name}`} onClick={() => navigateToFreshAppPage(`/game/${game.code}`)}>Open</Button>
            </div>
          ))}
        </section>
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
              <span className="shrink-0 font-semibold whitespace-nowrap tabular-nums">{netLabel(game.netResult)}</span>
            </Link>
          ))}
        </>
      ) : null}
      <div ref={joinBlock} data-focus-obstacle={pinJoin ? "bottom" : undefined} className={`${pinJoin ? "sticky bottom-0" : ""} mt-auto space-y-3 bg-white pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))]`}>
        <JoinByCode />
        <Link href="/create" className="app-primary-action flex min-h-[54px] items-center justify-center rounded-xl font-semibold">Host a game</Link>
      </div>
    </div>
  );
}
